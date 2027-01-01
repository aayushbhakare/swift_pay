document.addEventListener('DOMContentLoaded', () => {
    const urlParams = new URLSearchParams(window.location.search);
    const paymentId = urlParams.get('payment_id');

    const ui = {
        loading: document.getElementById('loading-state'),
        error: document.getElementById('error-state'),
        errorMessage: document.getElementById('error-message'),
        checkout: document.getElementById('checkout-state'),
        pending: document.getElementById('state-pending'),
        success: document.getElementById('success-state'),
        declined: document.getElementById('declined-state'),
        merchantName: document.getElementById('merchant-name'),
        amountDisplay: document.getElementById('amount-display'),
        subtotalDisplay: document.getElementById('subtotal-display'),
        feeDisplay: document.getElementById('fee-display'),
        totalDisplay: document.getElementById('total-display'),
        paymentIdDisplay: document.getElementById('payment-id-display'),
        successSummary: document.getElementById('success-summary'),
        successPaymentId: document.getElementById('success-payment-id'),
        declinedSummary: document.getElementById('declined-summary'),
        declinedPaymentId: document.getElementById('declined-payment-id'),
        btnAccept: document.getElementById('btn-accept'),
        btnDecline: document.getElementById('btn-decline'),
    };

    if (!paymentId) {
        showError('No payment ID provided in the URL.');
        return;
    }

    const shortRef = `pay_${paymentId.split('-')[0]}`;
    ui.paymentIdDisplay.textContent = shortRef;
    if (ui.successPaymentId) ui.successPaymentId.textContent = shortRef;
    if (ui.declinedPaymentId) ui.declinedPaymentId.textContent = shortRef;

    let formattedAmount = '';
    let merchantLabel = '';

    fetch(`${SwiftPayAPI.BASE_URL}/payments/checkout/${paymentId}/`)
        .then(res => {
            if (!res.ok) throw new Error('Payment not found or already processed.');
            return res.json();
        })
        .then(data => {
            if (data.status !== 'INITIATED') {
                throw new Error(`This payment cannot be processed (Status: ${data.status}).`);
            }

            const currency = data.currency || 'INR';
            const locale = currency === 'INR' ? 'en-IN' : 'en-US';
            const formatter = new Intl.NumberFormat(locale, {
                style: 'currency',
                currency,
            });

            formattedAmount = formatter.format(data.amount);
            merchantLabel = data.merchant_name;

            ui.merchantName.textContent = merchantLabel;
            ui.amountDisplay.textContent = formattedAmount;
            if (ui.subtotalDisplay) ui.subtotalDisplay.textContent = formattedAmount;
            if (ui.feeDisplay) ui.feeDisplay.textContent = formatter.format(0);
            if (ui.totalDisplay) ui.totalDisplay.textContent = formattedAmount;

            ui.loading.classList.add('hidden');
            ui.checkout.classList.remove('hidden');
        })
        .catch(err => {
            showError(err.message);
        });

    ui.btnAccept.addEventListener('click', () => processAction('capture', ui.btnAccept));
    ui.btnDecline.addEventListener('click', () => processAction('fail', ui.btnDecline));

    function processAction(action, btnElement) {
        ui.btnAccept.disabled = true;
        ui.btnDecline.disabled = true;
        const originalHtml = btnElement.innerHTML;
        btnElement.innerHTML = `<div class="animate-spin rounded-full h-5 w-5 border-2 border-current border-t-transparent mx-auto"></div>`;

        fetch(`${SwiftPayAPI.BASE_URL}/payments/checkout/${paymentId}/process/`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ action })
        })
        .then(res => {
            if (!res.ok) throw new Error('Failed to process payment');
            return res.json();
        })
        .then(() => {
            ui.pending.classList.add('hidden');
            if (action === 'capture') {
                if (ui.successSummary) {
                    ui.successSummary.textContent = `${formattedAmount} has been authorized for ${merchantLabel}.`;
                }
                ui.success.classList.remove('hidden');
                ui.success.classList.add('flex');
            } else {
                if (ui.declinedSummary) {
                    ui.declinedSummary.textContent = `Payment of ${formattedAmount} to ${merchantLabel} was declined.`;
                }
                ui.declined.classList.remove('hidden');
                ui.declined.classList.add('flex');
            }
        })
        .catch(err => {
            btnElement.innerHTML = originalHtml;
            ui.btnAccept.disabled = false;
            ui.btnDecline.disabled = false;
            alert(err.message);
        });
    }

    function showError(msg) {
        ui.loading.classList.add('hidden');
        ui.checkout.classList.add('hidden');
        ui.errorMessage.textContent = msg;
        ui.error.classList.remove('hidden');
    }
});
