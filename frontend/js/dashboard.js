class DashboardApp {
    constructor() {
        this.cacheDOM();
        this.checkAuth();
        Components.initPortalShell();
        this.bindEvents();

        this.loadBalance();
        this.loadWebhookSummary();
        this.loadPayments();
    }

    cacheDOM() {
        this.dom = {
            merchantNameEl: document.getElementById('merchant-name'),
            availableEl: document.getElementById('available-balance'),
            pendingEl: document.getElementById('pending-balance'),
            countEl: document.getElementById('payment-count'),
            tbody: document.getElementById('payments-tbody'),
            tableEmpty: document.getElementById('table-empty'),
            tableLoading: document.getElementById('table-loading'),
            resultsCount: document.getElementById('results-count'),
            prevPageBtn: document.getElementById('prev-page'),
            nextPageBtn: document.getElementById('next-page'),
            pageInfo: document.getElementById('page-info'),
            successRateEl: document.getElementById('success-rate'),
            webhookRateEl: document.getElementById('webhook-rate'),
            webhookStatusBadge: document.getElementById('webhook-status-badge'),
            webhookEndpointDisplay: document.getElementById('webhook-endpoint-display'),
            webhookSigningStatus: document.getElementById('webhook-signing-status'),
            webhookLastEvent: document.getElementById('webhook-last-event'),
            retryWebhookBtn: document.getElementById('retry-webhook-btn'),
            volumeChartEl: document.getElementById('volume-chart-container'),
            volumeLabelsEl: document.getElementById('volume-chart-labels'),
            exportBtn: document.getElementById('export-csv-btn'),
            exportModal: document.getElementById('export-modal'),
            closeExportModalBtn: document.getElementById('close-export-modal-btn'),
            exportStartDate: document.getElementById('export-start-date'),
            exportEndDate: document.getElementById('export-end-date'),
            confirmExportBtn: document.getElementById('confirm-export-btn'),
        };
    }

    checkAuth() {
        if (!SwiftPayAPI.getToken()) {
            window.location.href = 'login.html';
        }
    }

    bindEvents() {
        if (this.dom.exportBtn) {
            this.dom.exportBtn.addEventListener('click', () => {
                if (this.dom.exportModal) {
                    this.dom.exportModal.classList.remove('hidden');
                    this.dom.exportModal.classList.add('flex');
                }
            });
        }

        if (this.dom.closeExportModalBtn) {
            this.dom.closeExportModalBtn.addEventListener('click', () => {
                if (this.dom.exportModal) {
                    this.dom.exportModal.classList.add('hidden');
                    this.dom.exportModal.classList.remove('flex');
                }
            });
        }

        if (this.dom.confirmExportBtn) {
            this.dom.confirmExportBtn.addEventListener('click', () => this.exportCSV());
        }

        if (this.dom.prevPageBtn) {
            this.dom.prevPageBtn.addEventListener('click', () => {
                const state = DashboardState.get();
                if (state.currentPage > 1) {
                    DashboardState.setPage(state.currentPage - 1);
                    this.loadPayments();
                }
            });
        }

        if (this.dom.nextPageBtn) {
            this.dom.nextPageBtn.addEventListener('click', () => {
                const state = DashboardState.get();
                if (state.currentPage < state.numPages) {
                    DashboardState.setPage(state.currentPage + 1);
                    this.loadPayments();
                }
            });
        }

        if (this.dom.tbody) {
            this.dom.tbody.addEventListener('click', (e) => this.handleRowClick(e));
        }

        if (this.dom.retryWebhookBtn) {
            this.dom.retryWebhookBtn.addEventListener('click', () => this.retryLatestWebhook());
        }
    }

    handleRowClick(e) {
        const settleBtn = e.target.closest('button[data-settle-payment-id]');
        if (settleBtn) {
            e.stopPropagation();
            this.settlePayment(settleBtn.dataset.settlePaymentId, settleBtn);
            return;
        }

        const row = e.target.closest('tr[data-payment-id]');
        if (!row) return;

        const paymentId = row.dataset.paymentId;
        DashboardState.toggleRow(paymentId);
        this.renderPayments();
    }

    async settlePayment(paymentId, triggerBtn) {
        if (!paymentId) return;
        const buttons = this.dom.tbody
            ? Array.from(this.dom.tbody.querySelectorAll(`button[data-settle-payment-id="${paymentId}"]`))
            : [];
        buttons.forEach((btn) => { btn.disabled = true; });
        if (triggerBtn) triggerBtn.textContent = 'Settling...';

        try {
            const updated = await SwiftPayAPI.request(`/payments/${paymentId}/settle/`, {
                method: 'POST'
            });
            const state = DashboardState.get();
            state.payments = state.payments.map((p) => (p.id === paymentId ? updated : p));
            this.renderPayments();
            Components.showToast('Payment settled successfully', 'success');
            this.loadBalance();
            this.loadWebhookSummary();
        } catch (err) {
            Components.showToast(err.message || 'Failed to settle payment', 'error');
            buttons.forEach((btn) => { btn.disabled = false; });
            this.renderPayments();
        }
    }

    async loadPayments() {
        const state = DashboardState.get();
        if (this.dom.tbody) this.dom.tbody.innerHTML = '';
        if (this.dom.tableEmpty) this.dom.tableEmpty.classList.add('hidden');
        if (this.dom.tableLoading) this.dom.tableLoading.classList.remove('hidden');

        try {
            const params = { page: state.currentPage, ...state.filters };
            const qs = new URLSearchParams(Object.entries(params).filter(([_, v]) => v));
            const data = await SwiftPayAPI.request(`/payments/?${qs.toString()}`);
            DashboardState.setPayments(data);
            this.renderPayments();
        } catch (err) {
            console.error('Failed to load payments:', err);
            if (this.dom.tbody) this.dom.tbody.innerHTML = '';
            if (this.dom.tableEmpty) this.dom.tableEmpty.classList.remove('hidden');
        } finally {
            if (this.dom.tableLoading) this.dom.tableLoading.classList.add('hidden');
        }
    }

    async loadBalance() {
        try {
            const balance = await SwiftPayAPI.request('/merchants/balance/');
            DashboardState.setBalance(balance);
            this.renderBalance();
        } catch (err) {
            console.error('Failed to load balance:', err);
        }
    }

    async loadWebhookSummary() {
        try {
            const summary = await SwiftPayAPI.request('/merchants/webhooks/');
            const recent = summary.recent || [];
            const latest = recent[0];
            const endpoint = summary.configured_url || (latest ? latest.target_url : '');

            if (this.dom.webhookEndpointDisplay) {
                this.dom.webhookEndpointDisplay.textContent = endpoint || 'Not configured';
            }

            if (this.dom.webhookRateEl) {
                if (summary.delivery_rate !== null && summary.delivery_rate !== undefined) {
                    this.dom.webhookRateEl.textContent = `${summary.delivery_rate}% (${summary.delivered}/${summary.delivered + summary.failed})`;
                } else if (endpoint) {
                    this.dom.webhookRateEl.textContent = 'No Dispatches Yet';
                } else {
                    this.dom.webhookRateEl.textContent = 'No Endpoint Set';
                }
            }

            if (this.dom.webhookSigningStatus) {
                const signing = summary.signing || {};
                if (signing.configured) {
                    const wsNote = signing.has_outer_whitespace ? ' (trimmed)' : '';
                    this.dom.webhookSigningStatus.className = 'font-mono-sm text-mono-sm text-on-tertiary-fixed-variant truncate';
                    this.dom.webhookSigningStatus.textContent = `Active (${signing.source}, ${signing.length} chars${wsNote}, #${signing.fingerprint})`;
                } else {
                    this.dom.webhookSigningStatus.className = 'font-mono-sm text-mono-sm text-error font-semibold truncate';
                    this.dom.webhookSigningStatus.textContent = 'Missing SWIFTPAY_WEBHOOK_SECRET';
                }
            }

            const latestFailed = recent.find((item) => item.status === 'FAILED');
            this.latestFailedWebhookId = latestFailed ? latestFailed.id : null;
            if (this.dom.retryWebhookBtn) {
                this.dom.retryWebhookBtn.classList.toggle('hidden', !this.latestFailedWebhookId);
            }

            if (this.dom.webhookLastEvent) {
                if (!latest) {
                    this.dom.webhookLastEvent.textContent = '—';
                } else if (latest.last_error) {
                    this.dom.webhookLastEvent.textContent = `${latest.event_type} · ${latest.status} (${latest.last_error})`;
                    this.dom.webhookLastEvent.title = latest.last_error;
                } else {
                    this.dom.webhookLastEvent.textContent = `${latest.event_type} · ${latest.status}`;
                }
            }

            if (this.dom.webhookStatusBadge) {
                if (summary.failed > 0 && summary.delivered === 0) {
                    this.dom.webhookStatusBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-error-container text-on-error-container font-label-md text-label-md';
                    this.dom.webhookStatusBadge.textContent = 'Failed';
                } else if (summary.delivered > 0 && summary.failed === 0) {
                    this.dom.webhookStatusBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-md text-label-md';
                    this.dom.webhookStatusBadge.innerHTML = '<span class="w-2 h-2 rounded-full bg-on-tertiary-fixed-variant"></span>Healthy';
                } else if (summary.failed > 0 && summary.delivered > 0) {
                    this.dom.webhookStatusBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-secondary-fixed text-on-secondary-fixed font-label-md text-label-md';
                    this.dom.webhookStatusBadge.textContent = 'Partial';
                } else if (endpoint) {
                    this.dom.webhookStatusBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-md text-label-md';
                    this.dom.webhookStatusBadge.textContent = 'Configured';
                } else {
                    this.dom.webhookStatusBadge.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container-low border border-outline-variant text-on-surface-variant font-label-md text-label-md';
                    this.dom.webhookStatusBadge.textContent = 'Unconfigured';
                }
            }
        } catch (err) {
            console.error('Failed to load webhook summary:', err);
        }
    }

    async retryLatestWebhook() {
        if (!this.latestFailedWebhookId || !this.dom.retryWebhookBtn) return;
        const btn = this.dom.retryWebhookBtn;
        btn.disabled = true;
        try {
            const res = await SwiftPayAPI.request(`/merchants/webhooks/${this.latestFailedWebhookId}/retry/`, {
                method: 'POST'
            });
            if (res.delivered) {
                Components.showToast('Webhook delivered successfully', 'success');
            } else {
                const reason = (res.item && res.item.last_error) ? res.item.last_error : 'Webhook delivery failed';
                Components.showToast(reason, 'error');
            }
            await this.loadWebhookSummary();
        } catch (err) {
            Components.showToast(err.message || 'Retry failed', 'error');
        } finally {
            btn.disabled = false;
        }
    }

    renderBalance() {
        const state = DashboardState.get();
        if (!state.balance) return;

        const b = state.balance;
        if (this.dom.merchantNameEl) this.dom.merchantNameEl.textContent = b.merchant_name || 'Merchant';
        Components.setMerchantAvatar(b.merchant_name || 'SwiftPay');
        if (this.dom.availableEl) this.dom.availableEl.textContent = Components.formatCurrency(b.available_balance, b.currency);
        if (this.dom.pendingEl) this.dom.pendingEl.textContent = Components.formatCurrency(b.pending_balance, b.currency);
    }

    renderPayments() {
        const state = DashboardState.get();
        if (!this.dom.tbody) return;

        this.dom.tbody.innerHTML = '';

        if (state.payments.length === 0) {
            this.renderEmptyState();
            return;
        }

        this.updatePaginationUI(state);
        this.renderStats(state);

        state.payments.forEach(payment => {
            const row = Components.createPaymentRow(payment);
            this.dom.tbody.appendChild(row);

            if (state.expandedRows.has(payment.id)) {
                this.appendDetailRow(payment);
            }
        });
    }

    renderEmptyState() {
        if (this.dom.tableEmpty) this.dom.tableEmpty.classList.remove('hidden');
        if (this.dom.resultsCount) this.dom.resultsCount.textContent = '0 payments';
        if (this.dom.pageInfo) this.dom.pageInfo.textContent = 'Page 1 of 1';
        if (this.dom.prevPageBtn) this.dom.prevPageBtn.disabled = true;
        if (this.dom.nextPageBtn) this.dom.nextPageBtn.disabled = true;
        if (this.dom.countEl) this.dom.countEl.textContent = '0';
        if (this.dom.successRateEl) this.dom.successRateEl.textContent = '--';
        this.renderVolumeChart(this.buildEmptyDailyVolumes());
    }

    updatePaginationUI(state) {
        if (this.dom.tableEmpty) this.dom.tableEmpty.classList.add('hidden');
        if (this.dom.resultsCount) {
            const start = (state.currentPage - 1) * 10 + 1;
            const end = start + state.payments.length - 1;
            this.dom.resultsCount.textContent = state.totalCount > 0
                ? `Showing ${start}–${end} of ${state.totalCount}`
                : '0 payments';
        }
        if (this.dom.pageInfo) this.dom.pageInfo.textContent = `Page ${state.currentPage} of ${state.numPages}`;
        if (this.dom.prevPageBtn) this.dom.prevPageBtn.disabled = state.currentPage <= 1;
        if (this.dom.nextPageBtn) this.dom.nextPageBtn.disabled = state.currentPage >= state.numPages;
    }

    buildEmptyDailyVolumes() {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const dailyVolumes = {};
        for (let i = 6; i >= 0; i--) {
            const d = new Date(today);
            d.setDate(d.getDate() - i);
            dailyVolumes[d.toLocaleDateString('en-US', { weekday: 'short' })] = 0;
        }
        return dailyVolumes;
    }

    renderStats(state) {
        const dailyVolumes = this.buildEmptyDailyVolumes();
        let pageSuccessCount = 0;

        state.payments.forEach(p => {
            const pDate = new Date(p.created_at);
            if (p.status === 'SETTLED' || p.status === 'CAPTURED') {
                pageSuccessCount++;
            }
            const pDay = pDate.toLocaleDateString('en-US', { weekday: 'short' });
            if (dailyVolumes[pDay] !== undefined && p.status !== 'FAILED') {
                dailyVolumes[pDay] += parseFloat(p.amount);
            }
        });

        if (this.dom.countEl) this.dom.countEl.textContent = state.totalCount || 0;

        if (this.dom.successRateEl) {
            if (state.totalCount === 0 || state.payments.length === 0) {
                this.dom.successRateEl.textContent = '--';
            } else if (state.totalSuccessCount !== null) {
                const rate = ((state.totalSuccessCount / state.totalCount) * 100).toFixed(1);
                this.dom.successRateEl.textContent = `${rate}%`;
            } else {
                const rate = ((pageSuccessCount / state.payments.length) * 100).toFixed(1);
                this.dom.successRateEl.textContent = `${rate}%`;
            }
        }

        this.renderVolumeChart(dailyVolumes);
    }

    renderVolumeChart(dailyVolumes) {
        if (!this.dom.volumeChartEl || !this.dom.volumeLabelsEl) return;

        this.dom.volumeChartEl.innerHTML = '';
        this.dom.volumeLabelsEl.innerHTML = '';

        const currency = this.dom && DashboardState.get().balance?.currency ? DashboardState.get().balance.currency : 'INR';
        const maxVol = Math.max(...Object.values(dailyVolumes), 100);

        Object.entries(dailyVolumes).forEach(([day, vol], idx) => {
            const heightPct = vol > 0 ? Math.max((vol / maxVol) * 100, 8) : 4;
            const isToday = idx === 6;

            const barWrapper = document.createElement('div');
            barWrapper.className = 'group relative flex flex-col items-center h-full justify-end';

            const tooltip = document.createElement('div');
            tooltip.className = 'opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none absolute -top-9 bg-primary-container text-on-primary px-2.5 py-1 rounded-lg font-mono-sm text-mono-sm whitespace-nowrap shadow-md z-20';
            tooltip.textContent = Components.formatCurrency(vol, currency);

            const bar = document.createElement('div');
            bar.className = `w-full max-w-[40px] rounded-t-xl transition-all duration-200 cursor-pointer ${
                isToday
                    ? 'bg-secondary group-hover:bg-primary-container'
                    : 'bg-secondary-container/80 group-hover:bg-secondary'
            }`;
            bar.style.height = `${heightPct}%`;

            barWrapper.appendChild(tooltip);
            barWrapper.appendChild(bar);
            this.dom.volumeChartEl.appendChild(barWrapper);

            const labelSpan = document.createElement('span');
            labelSpan.className = isToday ? 'text-primary-container font-semibold' : '';
            labelSpan.textContent = day;
            this.dom.volumeLabelsEl.appendChild(labelSpan);
        });
    }

    appendDetailRow(payment) {
        if (!this.dom.tbody) return;
        const paymentRow = this.dom.tbody.querySelector(`tr[data-payment-id="${payment.id}"]`);
        const detailsNode = Components.createDetailContent(payment);
        if (paymentRow && paymentRow.nextSibling) {
            this.dom.tbody.insertBefore(detailsNode, paymentRow.nextSibling);
        } else {
            this.dom.tbody.appendChild(detailsNode);
        }
    }

    async exportCSV() {
        if (this.dom.confirmExportBtn) {
            this.dom.confirmExportBtn.textContent = 'Downloading...';
            this.dom.confirmExportBtn.disabled = true;
        }

        try {
            const startDate = this.dom.exportStartDate ? this.dom.exportStartDate.value : '';
            const endDate = this.dom.exportEndDate ? this.dom.exportEndDate.value : '';

            const params = { export: 'csv' };
            if (startDate) params.start_date = startDate;
            if (endDate) params.end_date = endDate;
            const qs = new URLSearchParams(params).toString();

            const blob = await SwiftPayAPI.request(`/payments/?${qs}`, { responseType: 'blob' });

            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `payments_export_${new Date().toISOString().split('T')[0]}.csv`;
            a.click();

            if (this.dom.exportModal) {
                this.dom.exportModal.classList.add('hidden');
                this.dom.exportModal.classList.remove('flex');
            }
            Components.showToast('Export successful!', 'success');
        } catch (err) {
            Components.showToast(err.message, 'error');
        } finally {
            if (this.dom.confirmExportBtn) {
                this.dom.confirmExportBtn.textContent = 'Download CSV';
                this.dom.confirmExportBtn.disabled = false;
            }
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    window.Dashboard = new DashboardApp();
});
