const Components = (() => {

    function formatCurrency(amount, currency = 'INR') {
        const num = parseFloat(amount);
        if (isNaN(num)) return '—';
        const locale = currency === 'INR' ? 'en-IN' : 'en-US';
        return new Intl.NumberFormat(locale, {
            style: 'currency',
            currency: currency,
        }).format(num);
    }

    function formatTime(iso) {
        if (!iso) return '—';
        const d = new Date(iso);
        const datePart = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        const timePart = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
        return `${datePart}, ${timePart}`;
    }

    function shortId(uuid) {
        if (!uuid) return '—';
        return 'pay_' + uuid.substring(0, 8);
    }

    function getStatusStyles(status) {
        const map = {
            'SETTLED': 'bg-tertiary-fixed text-on-tertiary-fixed',
            'CAPTURED': 'bg-secondary-fixed text-on-secondary-fixed',
            'AUTHORIZED': 'bg-secondary-fixed text-on-secondary-fixed',
            'FAILED': 'bg-error-container text-on-error-container',
            'INITIATED': 'bg-surface-container-low text-on-surface-variant border border-outline-variant',
        };
        return map[status] || 'bg-surface-container-low text-on-surface-variant border border-outline-variant';
    }

    function formatStatusLabel(status) {
        const map = {
            'SETTLED': 'Settled',
            'CAPTURED': 'Captured',
            'AUTHORIZED': 'Authorized',
            'FAILED': 'Failed',
            'INITIATED': 'Initiated',
        };
        return map[status] || status;
    }

    function createStatusBadge(status) {
        const span = document.createElement('span');
        span.className = `${getStatusStyles(status)} inline-flex items-center px-2.5 py-0.5 rounded-full font-label-md text-label-md`;
        span.textContent = formatStatusLabel(status);
        return span;
    }

    function createPaymentRow(payment) {
        const tr = document.createElement('tr');
        const isExpanded = DashboardState.isRowExpanded(payment.id);

        tr.className = isExpanded
            ? 'bg-surface-container-low/70 transition-colors cursor-pointer'
            : 'hover:bg-surface-container-low/40 transition-colors cursor-pointer';

        tr.dataset.paymentId = payment.id;

        tr.innerHTML = `
            <td class="px-4 py-3.5 font-mono-md text-mono-md text-primary-container">${shortId(payment.id)}</td>
            <td class="px-4 py-3.5 font-mono-md text-mono-md text-primary-container text-right tabular-nums">${formatCurrency(payment.amount, payment.currency)}</td>
            <td class="px-4 py-3.5"></td>
            <td class="px-4 py-3.5 font-body-sm text-body-sm text-on-surface-variant text-right whitespace-nowrap">${formatTime(payment.created_at)}</td>
        `;

        tr.children[2].appendChild(createStatusBadge(payment.status));
        if (payment.status === 'CAPTURED') {
            const btn = createSettleButton(payment.id, 'Settle', 'ml-2 px-2 py-0.5 rounded-lg border border-outline-variant text-primary-container hover:bg-surface-container-low font-label-md text-label-md transition-colors');
            tr.children[2].appendChild(btn);
        }
        return tr;
    }

    function createSettleButton(paymentId, label, className) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.settlePaymentId = paymentId;
        btn.className = className;
        btn.textContent = label;
        return btn;
    }

    const LIFECYCLE_STEPS = ['INITIATED', 'AUTHORIZED', 'CAPTURED', 'SETTLED'];

    function createTimeline(payment) {
        const container = document.createElement('div');
        container.className = 'flex items-center justify-between relative mb-6 mt-3 px-4';

        const isFailed = payment.status === 'FAILED';
        const currentIndex = LIFECYCLE_STEPS.indexOf(payment.status);
        const steps = isFailed ? [...LIFECYCLE_STEPS.slice(0, Math.max(currentIndex, 1)), 'FAILED'] : LIFECYCLE_STEPS;
        const iconMap = { INITIATED: '1', AUTHORIZED: '2', CAPTURED: '3', SETTLED: '4', FAILED: '!' };

        const stepsHtml = steps.map((step, i) => {
            let dotClass;
            let labelClass = 'text-on-surface-variant';
            if (step === 'FAILED') {
                dotClass = 'bg-error-container border-error text-on-error-container';
                labelClass = 'text-error font-semibold';
            } else if (isFailed && i < steps.length - 1) {
                dotClass = 'bg-secondary border-secondary text-on-secondary';
            } else {
                const stepIdx = LIFECYCLE_STEPS.indexOf(step);
                if (stepIdx < currentIndex) {
                    dotClass = 'bg-secondary border-secondary text-on-secondary';
                } else if (stepIdx === currentIndex) {
                    dotClass = 'bg-primary-container border-primary-container text-on-primary ring-4 ring-secondary-fixed';
                    labelClass = 'text-on-surface font-semibold';
                } else {
                    dotClass = 'bg-surface-container-lowest border-outline-variant text-on-surface-variant';
                }
            }

            const icon = (dotClass.includes('bg-secondary') && step !== 'FAILED' && LIFECYCLE_STEPS.indexOf(step) < currentIndex)
                ? '<span class="material-symbols-outlined text-[14px]">check</span>'
                : iconMap[step];

            return `
                <div class="timeline-step relative z-10 flex flex-col items-center gap-2 bg-surface-container-low/40 px-2 ${step === 'FAILED' ? 'step-failed' : ''}">
                    <div class="w-6 h-6 rounded-full border-2 flex items-center justify-center font-label-md text-[10px] ${dotClass}">
                        ${icon}
                    </div>
                    <span class="timeline-label font-label-md text-[11px] tracking-wider ${labelClass}">${formatStatusLabel(step)}</span>
                </div>
            `;
        }).join('');

        container.innerHTML = `
            <div class="absolute top-3 left-8 right-8 h-0.5 bg-outline-variant -translate-y-1/2 z-0"></div>
            ${stepsHtml}
        `;
        return container;
    }

    function createIdempotencyNotice(key) {
        if (!key) return null;
        const div = document.createElement('div');
        div.className = 'mt-4 p-3 bg-surface-container-lowest border border-outline-variant rounded-xl flex items-start gap-3 badge-idempotent';
        div.innerHTML = `
            <span class="material-symbols-outlined text-on-surface-variant text-[18px] mt-0.5">lock</span>
            <p class="font-body-sm text-body-sm text-on-surface-variant">
                <strong class="text-on-surface font-semibold">Idempotency Protected</strong> — This payment used key
                <code class="font-mono-sm bg-surface-container-low px-1.5 py-0.5 rounded text-on-surface">${shortId(key)}</code>.
                Duplicate requests were safely ignored.
            </p>
        `;
        return div;
    }

    function createDetailContent(payment) {
        const tr = document.createElement('tr');
        tr.className = 'bg-surface-container-low/40';

        const td = document.createElement('td');
        td.colSpan = 4;
        td.className = 'p-0';
        tr.appendChild(td);

        const div = document.createElement('div');
        div.className = 'p-space-lg border-l-2 border-secondary mx-4 my-3 bg-surface-container-low/40 rounded-r-xl space-y-4';
        td.appendChild(div);

        const header = document.createElement('div');
        header.className = 'flex flex-wrap items-center justify-between gap-2';
        const h4 = document.createElement('h4');
        h4.className = 'font-label-md text-label-md text-on-surface-variant uppercase tracking-wider';
        h4.textContent = 'Payment Journey';
        const fullId = document.createElement('span');
        fullId.className = 'font-mono-sm text-mono-sm text-on-surface-variant';
        fullId.textContent = `UUID: ${payment.id}`;
        header.appendChild(h4);
        header.appendChild(fullId);
        div.appendChild(header);

        div.appendChild(createTimeline(payment));
        if (payment.status === 'CAPTURED') {
            const actionBar = document.createElement('div');
            actionBar.className = 'flex justify-end pt-1';
            actionBar.appendChild(
                createSettleButton(
                    payment.id,
                    'Settle Payment',
                    'px-3.5 py-2 rounded-xl bg-primary-container hover:bg-primary text-on-primary font-label-md text-label-md transition-colors'
                )
            );
            div.appendChild(actionBar);
        }
        const notice = createIdempotencyNotice(payment.idempotency_key);
        if (notice) div.appendChild(notice);

        return tr;
    }

    function getInitials(name) {
        if (!name || typeof name !== 'string') return 'SP';
        const parts = name.trim().split(/\s+/).filter(Boolean);
        if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
        return (parts[0][0] + parts[1][0]).toUpperCase();
    }

    function setMerchantAvatar(name) {
        const el = document.getElementById('merchant-avatar');
        if (el) el.textContent = getInitials(name);
    }

    function initPortalShell() {
        const logoutBtn = document.getElementById('logout-btn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', (e) => {
                e.preventDefault();
                SwiftPayAPI.clearToken();
                window.location.href = 'landingpage.html';
            });
        }

        const mobileBtn = document.getElementById('portal-mobile-menu-btn');
        const mobileNav = document.getElementById('portal-mobile-menu');
        if (mobileBtn && mobileNav) {
            mobileBtn.addEventListener('click', () => {
                const expanded = mobileBtn.getAttribute('aria-expanded') === 'true';
                mobileBtn.setAttribute('aria-expanded', String(!expanded));
                mobileNav.classList.toggle('hidden');
            });
        }
    }

    function showToast(message, type = 'info') {
        let container = document.getElementById('toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toast-container';
            container.className = 'fixed bottom-5 right-5 flex flex-col gap-2 z-[9999] max-w-sm';
            document.body.appendChild(container);
        }

        const toast = document.createElement('div');
        const styles = {
            'success': 'bg-tertiary-fixed text-on-tertiary-fixed border-tertiary-fixed-dim',
            'error': 'bg-error-container text-on-error-container border-error/30',
            'info': 'bg-surface-container-lowest text-on-surface border-outline-variant'
        };
        const icons = {
            'success': 'check_circle',
            'error': 'error',
            'info': 'info'
        };
        const colorClass = styles[type] || styles.info;
        const iconName = icons[type] || icons.info;

        toast.className = `px-4 py-3 rounded-xl border shadow-lg flex items-center gap-2.5 transform translate-y-4 opacity-0 transition-all duration-200 ${colorClass}`;
        toast.innerHTML = `<span class="material-symbols-outlined text-[18px] shrink-0">${iconName}</span>`;

        const span = document.createElement('span');
        span.className = 'font-label-lg text-label-lg';
        span.textContent = message;
        toast.appendChild(span);

        container.appendChild(toast);

        requestAnimationFrame(() => {
            toast.classList.remove('translate-y-4', 'opacity-0');
        });

        setTimeout(() => {
            toast.classList.add('translate-y-4', 'opacity-0');
            setTimeout(() => toast.remove(), 220);
        }, 3200);
    }

    return {
        formatCurrency,
        formatTime,
        shortId,
        getStatusStyles,
        formatStatusLabel,
        createStatusBadge,
        createPaymentRow,
        createTimeline,
        createIdempotencyNotice,
        createDetailContent,
        setMerchantAvatar,
        initPortalShell,
        showToast,
        LIFECYCLE_STEPS,
    };
})();
