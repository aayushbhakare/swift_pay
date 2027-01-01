document.addEventListener('DOMContentLoaded', () => {
    if (!SwiftPayAPI.getToken()) {
        window.location.href = 'login.html';
        return;
    }

    Components.initPortalShell();

    const apiKeyInput = document.getElementById('api-key-display');
    const copyInlineKeyBtn = document.getElementById('copy-inline-key-btn');
    const generateKeyBtn = document.getElementById('generate-key-btn');
    const webhookInput = document.getElementById('webhook');
    const saveWebhookBtn = document.getElementById('save-webhook-btn');

    const accountEmail = document.getElementById('account-email');
    const accountMerchantId = document.getElementById('account-merchant-id');
    const accountPhoneBadge = document.getElementById('account-phone-badge');
    const accountProfileBadge = document.getElementById('account-profile-badge');

    const modal = document.getElementById('api-key-modal');
    const modalKeyId = document.getElementById('modal-key-id');
    const modalKeySecret = document.getElementById('modal-key-secret');
    const closeModalBtn = document.getElementById('close-modal-btn');
    const doneModalBtn = document.getElementById('done-modal-btn');
    const copyKeyIdBtn = document.getElementById('copy-key-id');
    const copyKeySecretBtn = document.getElementById('copy-key-secret');

    const copyCurlBtn = document.getElementById('copy-curl-btn');
    const copyCurlLabel = document.getElementById('copy-curl-label');
    const quickstartCurl = document.getElementById('quickstart-curl');

    async function loadAccount() {
        try {
            const data = await SwiftPayAPI.request('/merchants/profile/');
            Components.setMerchantAvatar(data.business_name || 'SwiftPay');

            if (apiKeyInput) apiKeyInput.value = data.key_id || '';
            if (webhookInput) webhookInput.value = data.webhook_url || '';
            if (accountEmail) accountEmail.textContent = data.email || '—';
            if (accountMerchantId) accountMerchantId.textContent = data.merchant_id || '—';

            if (accountPhoneBadge) {
                if (data.phone_verified) {
                    accountPhoneBadge.className = 'px-2.5 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-md text-label-md';
                    accountPhoneBadge.textContent = 'Verified';
                } else {
                    accountPhoneBadge.className = 'px-2.5 py-0.5 rounded-full bg-surface-container-low border border-outline-variant text-on-surface-variant font-label-md text-label-md';
                    accountPhoneBadge.textContent = 'Unverified';
                }
            }

            if (accountProfileBadge) {
                if (data.profile_complete) {
                    accountProfileBadge.className = 'px-2.5 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-md text-label-md';
                    accountProfileBadge.textContent = 'Complete';
                } else {
                    accountProfileBadge.className = 'px-2.5 py-0.5 rounded-full bg-error-container text-on-error-container font-label-md text-label-md';
                    accountProfileBadge.textContent = 'Incomplete';
                }
            }
        } catch (err) {
            console.error(err);
        }
    }

    if (saveWebhookBtn) {
        saveWebhookBtn.addEventListener('click', async () => {
            const url = webhookInput?.value.trim() || null;
            saveWebhookBtn.textContent = 'Saving...';
            saveWebhookBtn.disabled = true;

            try {
                await SwiftPayAPI.request('/merchants/profile/', {
                    method: 'PATCH',
                    body: JSON.stringify({ webhook_url: url })
                });
                Components.showToast('Webhook URL saved successfully', 'success');
            } catch (err) {
                Components.showToast(err.message, 'error');
            } finally {
                saveWebhookBtn.textContent = 'Save Webhook';
                saveWebhookBtn.disabled = false;
            }
        });
    }

    if (generateKeyBtn) {
        generateKeyBtn.addEventListener('click', async () => {
            generateKeyBtn.disabled = true;
            generateKeyBtn.innerHTML = '<span>Generating...</span>';

            try {
                const data = await SwiftPayAPI.request('/merchants/api-key/generate/', { method: 'POST' });
                if (apiKeyInput) apiKeyInput.value = data.key_id;
                if (modal && modalKeyId && modalKeySecret) {
                    modalKeyId.value = data.key_id;
                    modalKeySecret.value = data.key_secret;
                    modal.classList.remove('hidden');
                }
                Components.showToast('New API key generated', 'success');
            } catch (err) {
                Components.showToast(err.message, 'error');
            } finally {
                generateKeyBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size: 18px;">add</span><span>Generate API Key</span>';
                generateKeyBtn.disabled = false;
            }
        });
    }

    const closeModal = () => modal?.classList.add('hidden');
    closeModalBtn?.addEventListener('click', closeModal);
    doneModalBtn?.addEventListener('click', closeModal);

    async function copyInput(input, btn) {
        if (!input || !input.value) {
            Components.showToast('Nothing to copy yet', 'info');
            return;
        }
        try {
            await navigator.clipboard.writeText(input.value);
            const icon = btn?.querySelector('.material-symbols-outlined');
            if (icon) {
                icon.textContent = 'check';
                setTimeout(() => { icon.textContent = 'content_copy'; }, 1800);
            }
        } catch (err) {
            Components.showToast('Failed to copy to clipboard', 'error');
        }
    }

    copyInlineKeyBtn?.addEventListener('click', () => copyInput(apiKeyInput, copyInlineKeyBtn));
    copyKeyIdBtn?.addEventListener('click', () => copyInput(modalKeyId, copyKeyIdBtn));
    copyKeySecretBtn?.addEventListener('click', () => copyInput(modalKeySecret, copyKeySecretBtn));

    copyCurlBtn?.addEventListener('click', async () => {
        if (!quickstartCurl) return;
        try {
            await navigator.clipboard.writeText(quickstartCurl.innerText);
            if (copyCurlLabel) copyCurlLabel.textContent = 'Copied';
            setTimeout(() => {
                if (copyCurlLabel) copyCurlLabel.textContent = 'Copy cURL';
            }, 1800);
        } catch (err) {
            Components.showToast('Failed to copy snippet', 'error');
        }
    });

    loadAccount();
});
