
const isLocalHost = ['127.0.0.1', 'localhost'].includes(window.location.hostname);
const API_ORIGIN = isLocalHost
    ? (window.location.port === '5500' ? `http://${window.location.hostname}:8000` : '')
    : 'https://swiftpay-2hae.onrender.com';

const SwiftPayAPI = {
    BASE_URL: `${API_ORIGIN}/api/v1`,
    getToken() { return localStorage.getItem('swiftpay_jwt_access') || ''; },
    setToken(access, refresh) {
        localStorage.setItem('swiftpay_jwt_access', access);
        if (refresh) localStorage.setItem('swiftpay_jwt_refresh', refresh);
    },
    clearToken() {
        localStorage.removeItem('swiftpay_jwt_access');
        localStorage.removeItem('swiftpay_jwt_refresh');
    },
    async request(endpoint, options = {}) {
        const headers = {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.getToken()}`,
            ...options.headers,
        };
        const res = await fetch(`${this.BASE_URL}${endpoint}`, { ...options, headers });
        const isPublicAuth = ['/auth/login/', '/auth/google/', '/auth/register/'].includes(endpoint);
        if (res.status === 401 && !isPublicAuth) {
            this.clearToken();
            window.location.href = 'login.html';
            throw new Error('UNAUTHORIZED');
        }
        if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            throw new Error(body.error || body.detail || `Request failed (${res.status})`);
        }
        if (options.responseType === 'blob') return res.blob();
        if (options.responseType === 'text') return res.text();
        return res.json();
    }
};
