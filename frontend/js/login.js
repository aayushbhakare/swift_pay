document.addEventListener('DOMContentLoaded', () => {
    const tabLogin = document.getElementById('tab-login');
    const tabRegister = document.getElementById('tab-register');
    const authHeading = document.getElementById('auth-heading');
    const authSubheading = document.getElementById('auth-subheading');
    const businessNameGroup = document.getElementById('business-name-group');
    const businessNameInput = document.getElementById('business-name-input');
    const emailInput = document.getElementById('email-input');
    const emailHelper = document.getElementById('email-helper');
    const passwordInput = document.getElementById('password-input');
    const passwordHelper = document.getElementById('password-helper');
    const togglePasswordBtn = document.getElementById('toggle-password');
    const passwordEyeIcon = document.getElementById('password-eye-icon');
    const submitBtn = document.getElementById('auth-submit-btn');
    const submitBtnText = document.getElementById('submit-btn-text');
    const authForm = document.getElementById('auth-form');
    const formErrorBanner = document.getElementById('form-error-banner');
    const formErrorText = document.getElementById('form-error-text');
    const fallbackBtn = document.getElementById('google-login-btn-fallback');

    let isLogin = true;

    function showError(message) {
        if (formErrorText && formErrorBanner) {
            formErrorText.textContent = message;
            formErrorBanner.classList.remove('hidden');
        }
    }

    function clearErrors() {
        if (formErrorBanner) formErrorBanner.classList.add('hidden');
        if (emailHelper) emailHelper.classList.add('hidden');
        if (emailInput) emailInput.classList.remove('border-error');
        if (passwordInput) passwordInput.classList.remove('border-error');
        if (passwordHelper) {
            passwordHelper.classList.remove('text-error');
            passwordHelper.classList.add('text-on-surface-variant');
        }
    }

    function setMode(mode) {
        isLogin = mode === 'login';
        clearErrors();

        const activeClasses = ['bg-surface-container-lowest', 'text-primary', 'shadow-[0_1px_2px_rgba(16,28,50,0.06)]'];
        const inactiveClasses = ['text-on-surface-variant'];

        if (isLogin) {
            tabLogin?.classList.add(...activeClasses);
            tabLogin?.classList.remove(...inactiveClasses);
            tabLogin?.setAttribute('aria-selected', 'true');

            tabRegister?.classList.remove(...activeClasses);
            tabRegister?.classList.add(...inactiveClasses);
            tabRegister?.setAttribute('aria-selected', 'false');

            if (authHeading) authHeading.textContent = 'Welcome back';
            if (authSubheading) authSubheading.textContent = 'Enter your credentials to access your merchant portal.';
            businessNameGroup?.classList.add('hidden');
            businessNameInput?.removeAttribute('required');
            passwordHelper?.classList.add('hidden');
            if (submitBtnText) submitBtnText.textContent = 'Sign In';
            passwordInput?.setAttribute('autocomplete', 'current-password');
        } else {
            tabRegister?.classList.add(...activeClasses);
            tabRegister?.classList.remove(...inactiveClasses);
            tabRegister?.setAttribute('aria-selected', 'true');

            tabLogin?.classList.remove(...activeClasses);
            tabLogin?.classList.add(...inactiveClasses);
            tabLogin?.setAttribute('aria-selected', 'false');

            if (authHeading) authHeading.textContent = 'Create your SwiftPay account';
            if (authSubheading) authSubheading.textContent = 'Start accepting instant payments in minutes.';
            businessNameGroup?.classList.remove('hidden');
            businessNameInput?.setAttribute('required', 'true');
            passwordHelper?.classList.remove('hidden');
            if (submitBtnText) submitBtnText.textContent = 'Create Account';
            passwordInput?.setAttribute('autocomplete', 'new-password');
        }
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'register') {
        setMode('register');
    } else {
        setMode('login');
    }

    tabLogin?.addEventListener('click', () => setMode('login'));
    tabRegister?.addEventListener('click', () => setMode('register'));

    togglePasswordBtn?.addEventListener('click', () => {
        const isPassword = passwordInput.type === 'password';
        passwordInput.type = isPassword ? 'text' : 'password';
        if (passwordEyeIcon) passwordEyeIcon.textContent = isPassword ? 'visibility_off' : 'visibility';
        togglePasswordBtn.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
    });

    if (fallbackBtn) {
        fallbackBtn.addEventListener('click', () => {
            showError('Google Sign-In could not be initialized. Please use email and password or refresh the page.');
        });
    }

    function waitForGoogleGSI(timeoutMs = 5000) {
        return new Promise((resolve) => {
            if (window.google?.accounts?.id) {
                resolve(true);
                return;
            }
            const startedAt = Date.now();
            const timer = setInterval(() => {
                if (window.google?.accounts?.id) {
                    clearInterval(timer);
                    resolve(true);
                } else if (Date.now() - startedAt >= timeoutMs) {
                    clearInterval(timer);
                    resolve(false);
                }
            }, 100);
        });
    }

    async function initGoogleSSO() {
        try {
            const [config, gsiReady] = await Promise.all([
                SwiftPayAPI.request('/auth/config/'),
                waitForGoogleGSI(),
            ]);

            if (config.google_client_id && gsiReady && window.google?.accounts?.id) {
                google.accounts.id.initialize({
                    client_id: config.google_client_id,
                    callback: async (response) => {
                        try {
                            const data = await SwiftPayAPI.request('/auth/google/', {
                                method: 'POST',
                                body: JSON.stringify({ id_token: response.credential })
                            });
                            SwiftPayAPI.setToken(data.access, data.refresh);
                            window.location.href = 'dashboard.html';
                        } catch (err) {
                            console.error(err);
                            showError(err.message || 'Google login failed.');
                            Components.showToast(err.message || 'Google Login Failed', 'error');
                        }
                    }
                });

                const container = document.getElementById('google-button-container');
                if (container) {
                    const widthPx = Math.min(Math.max(container.clientWidth || 360, 220), 400);
                    google.accounts.id.renderButton(container, {
                        theme: 'outline',
                        size: 'large',
                        width: widthPx,
                        text: 'continue_with',
                    });
                }
            } else {
                fallbackBtn?.classList.remove('hidden');
            }
        } catch (err) {
            console.error('Failed to init Google SSO:', err);
            fallbackBtn?.classList.remove('hidden');
        }
    }

    initGoogleSSO();

    authForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearErrors();

        const email = emailInput.value.trim();
        const password = passwordInput.value;
        const businessName = businessNameInput?.value.trim() || '';

        let hasError = false;

        if (!isLogin && !businessName) {
            hasError = true;
        }
        if (!email || !email.includes('@')) {
            emailInput.classList.add('border-error');
            emailHelper?.classList.remove('hidden');
            hasError = true;
        }
        if (!password || (!isLogin && password.length < 8)) {
            passwordInput.classList.add('border-error');
            if (!isLogin && passwordHelper) {
                passwordHelper.classList.remove('text-on-surface-variant');
                passwordHelper.classList.add('text-error');
            }
            hasError = true;
        }

        if (hasError) {
            showError(isLogin
                ? 'Please enter a valid email and password.'
                : 'Please enter your business name, valid email, and a password of at least 8 characters.');
            return;
        }

        if (submitBtnText) submitBtnText.textContent = isLogin ? 'Signing in...' : 'Creating account...';
        if (submitBtn) submitBtn.disabled = true;

        try {
            if (isLogin) {
                const data = await SwiftPayAPI.request('/auth/login/', {
                    method: 'POST',
                    body: JSON.stringify({ email, password })
                });
                SwiftPayAPI.setToken(data.access, data.refresh);
            } else {
                const data = await SwiftPayAPI.request('/auth/register/', {
                    method: 'POST',
                    body: JSON.stringify({ email, password, business_name: businessName })
                });
                SwiftPayAPI.setToken(data.access, data.refresh);
            }
            window.location.href = 'dashboard.html';
        } catch (err) {
            console.error(err);
            showError(err.message || 'Authentication failed. Please check your credentials.');
            Components.showToast(err.message || 'Authentication failed', 'error');
            if (submitBtnText) submitBtnText.textContent = isLogin ? 'Sign In' : 'Create Account';
            if (submitBtn) submitBtn.disabled = false;
        }
    });
});
