document.addEventListener('DOMContentLoaded', () => {
    if (!SwiftPayAPI.getToken()) {
        window.location.href = 'login.html';
        return;
    }

    Components.initPortalShell();

    const profileForm = document.getElementById('profile-form');
    const fieldMap = {
        'business_name': document.getElementById('business-name'),
        'trading_name': document.getElementById('trading-name'),
        'entity_type': document.getElementById('business-type'),
        'pan': document.getElementById('pan'),
        'gst': document.getElementById('gst'),
        'bank_name': document.getElementById('bank-name'),
        'account_holder_name': document.getElementById('holder-name'),
        'account_number': document.getElementById('account-number'),
        'ifsc_code': document.getElementById('ifsc'),
        'business_address': document.getElementById('address'),
    };

    const saveBtn = document.getElementById('save-profile-btn');
    const cancelBtn = document.getElementById('cancel-profile-btn');
    const toggleAccountBtn = document.getElementById('toggle-account-btn');
    const copyMerchantBtn = document.getElementById('copy-merchant-id-btn');
    const copyMerchantLabel = document.getElementById('copy-merchant-label');
    const statusBanner = document.getElementById('profile-status-banner');
    const statusBannerText = document.getElementById('profile-status-banner-text');
    const dismissBannerBtn = document.getElementById('dismiss-banner-btn');

    if (dismissBannerBtn && statusBanner) {
        dismissBannerBtn.addEventListener('click', () => {
            statusBanner.classList.add('hidden');
        });
    }

    if (toggleAccountBtn && fieldMap.account_number) {
        toggleAccountBtn.addEventListener('click', (e) => {
            e.preventDefault();
            const input = fieldMap.account_number;
            const icon = toggleAccountBtn.querySelector('span');
            if (input.type === 'password') {
                input.type = 'text';
                if (icon) icon.textContent = 'visibility_off';
            } else {
                input.type = 'password';
                if (icon) icon.textContent = 'visibility';
            }
        });
    }

    if (copyMerchantBtn) {
        copyMerchantBtn.addEventListener('click', async () => {
            const val = document.getElementById('merchant-id')?.value;
            if (!val || val === '—') return;
            try {
                await navigator.clipboard.writeText(val);
                if (copyMerchantLabel) copyMerchantLabel.textContent = 'Copied';
                setTimeout(() => {
                    if (copyMerchantLabel) copyMerchantLabel.textContent = 'Copy';
                }, 1800);
            } catch (err) {
                Components.showToast('Unable to copy Merchant ID', 'error');
            }
        });
    }

    function updateStatusUI(data) {
        const activeEntity = document.getElementById('active-entity-name');
        if (activeEntity) activeEntity.textContent = data.business_name || '—';
        Components.setMerchantAvatar(data.business_name || 'SwiftPay');

        const merchantIdInput = document.getElementById('merchant-id');
        if (merchantIdInput && data.merchant_id) merchantIdInput.value = data.merchant_id;

        const bankBadge = document.getElementById('bank-status-badge');
        const bankText = document.getElementById('bank-status-text');
        const hasBank = Boolean(data.bank_name && data.account_number && data.ifsc_code);
        if (bankBadge && bankText) {
            if (hasBank) {
                bankBadge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-md text-label-md';
                bankText.textContent = 'Bank Details Saved';
            } else {
                bankBadge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-low border border-outline-variant text-on-surface-variant font-label-md text-label-md';
                bankText.textContent = 'Pending Details';
            }
        }

        const apiDot = document.getElementById('profile-api-dot');
        const apiText = document.getElementById('profile-api-status-text');
        if (apiDot && apiText) {
            if (data.key_id) {
                apiDot.className = 'w-2.5 h-2.5 rounded-full bg-on-tertiary-fixed';
                apiText.textContent = 'API Key Active';
            } else if (data.profile_complete) {
                apiDot.className = 'w-2.5 h-2.5 rounded-full bg-secondary';
                apiText.textContent = 'Ready to Generate Key';
            } else {
                apiDot.className = 'w-2.5 h-2.5 rounded-full bg-outline';
                apiText.textContent = 'Complete KYC to Issue Key';
            }
        }

        if (statusBanner && statusBannerText) {
            if (data.profile_complete) {
                statusBannerText.textContent = 'Business profile details are up to date and ready for API key generation.';
                statusBanner.classList.remove('hidden');
            } else {
                statusBanner.classList.add('hidden');
            }
        }
    }

    async function loadProfile() {
        try {
            const data = await SwiftPayAPI.request('/merchants/profile/');

            Object.entries(fieldMap).forEach(([key, element]) => {
                if (element && data[key] !== undefined && data[key] !== null) {
                    if (key === 'entity_type' && data[key] === 'private-limited') {
                        element.value = 'private_limited';
                    } else {
                        element.value = data[key];
                    }
                }
            });

            const emailInput = document.getElementById('email-address');
            if (emailInput && data.email) emailInput.value = data.email;

            const phoneInput = document.getElementById('phone-number');
            const verifyPhoneBtn = document.getElementById('verify-phone-btn');
            const phoneBadge = document.getElementById('phone-status-badge');

            if (phoneInput && data.phone_number) phoneInput.value = data.phone_number;

            if (data.phone_verified) {
                phoneBadge?.classList.remove('hidden');
                verifyPhoneBtn?.classList.add('hidden');
                if (phoneInput) {
                    phoneInput.readOnly = true;
                    phoneInput.classList.add('cursor-not-allowed', 'bg-surface-container-low/70');
                }
            }

            updateStatusUI(data);
        } catch (err) {
            console.error(err);
        }
    }

    async function handleSave() {
        if (!saveBtn) return;
        saveBtn.textContent = 'Saving...';
        saveBtn.disabled = true;

        try {
            const payload = {};
            Object.entries(fieldMap).forEach(([key, element]) => {
                if (element) {
                    payload[key] = element.value ? element.value.trim() : null;
                }
            });

            const updated = await SwiftPayAPI.request('/merchants/profile/', {
                method: 'PATCH',
                body: JSON.stringify(payload)
            });

            updateStatusUI(updated);
            saveBtn.textContent = 'Saved!';
            Components.showToast('Profile saved successfully', 'success');
            setTimeout(() => {
                saveBtn.textContent = 'Save Changes';
                saveBtn.disabled = false;
            }, 1500);
        } catch (err) {
            Components.showToast(err.message, 'error');
            saveBtn.textContent = 'Save Changes';
            saveBtn.disabled = false;
        }
    }

    if (profileForm) {
        profileForm.addEventListener('submit', (e) => {
            e.preventDefault();
            handleSave();
        });
    }

    if (saveBtn) {
        saveBtn.addEventListener('click', handleSave);
    }

    if (cancelBtn) {
        cancelBtn.addEventListener('click', () => {
            loadProfile();
            Components.showToast('Changes reverted', 'info');
        });
    }

    // Phone OTP Verification
    const verifyPhoneBtn = document.getElementById('verify-phone-btn');
    const phoneOtpSection = document.getElementById('phone-otp-section');
    const phoneOtpInput = document.getElementById('phone-otp-input');
    const submitPhoneOtpBtn = document.getElementById('submit-phone-otp-btn');
    const closeOtpModalBtn = document.getElementById('close-otp-modal-btn');
    const phoneInput = document.getElementById('phone-number');

    if (verifyPhoneBtn) {
        verifyPhoneBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            const phone = phoneInput?.value.trim() || '';
            if (phone.length < 10) {
                Components.showToast('Please enter a valid 10-digit phone number', 'error');
                return;
            }
            verifyPhoneBtn.textContent = 'Sending...';
            verifyPhoneBtn.disabled = true;
            try {
                await SwiftPayAPI.request('/auth/otp/send/', {
                    method: 'POST',
                    body: JSON.stringify({ phone })
                });
                phoneOtpSection?.classList.remove('hidden');
                phoneOtpInput?.focus();
                Components.showToast('OTP sent successfully', 'success');
            } catch (err) {
                Components.showToast(err.message, 'error');
            } finally {
                verifyPhoneBtn.textContent = 'Verify';
                verifyPhoneBtn.disabled = false;
            }
        });
    }

    if (closeOtpModalBtn) {
        closeOtpModalBtn.addEventListener('click', () => {
            phoneOtpSection?.classList.add('hidden');
        });
    }

    if (submitPhoneOtpBtn) {
        submitPhoneOtpBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            const phone = phoneInput?.value.trim() || '';
            const otp = phoneOtpInput?.value.trim() || '';
            if (!otp) {
                Components.showToast('Please enter the OTP', 'error');
                return;
            }
            submitPhoneOtpBtn.textContent = 'Confirming...';
            submitPhoneOtpBtn.disabled = true;
            try {
                await SwiftPayAPI.request('/auth/otp/verify/', {
                    method: 'POST',
                    body: JSON.stringify({ phone, otp })
                });
                Components.showToast('Phone verified successfully', 'success');
                setTimeout(() => window.location.reload(), 900);
            } catch (err) {
                Components.showToast(err.message, 'error');
                submitPhoneOtpBtn.textContent = 'Verify OTP';
                submitPhoneOtpBtn.disabled = false;
            }
        });
    }

    loadProfile();
});
