/**
 * AI Rythu Mitra — Authentication, Server URL & Farmer Profile API Client (Milestone 13.4)
 */

const TOKEN_KEY = 'rythu_auth_token';
const REMEMBER_KEY = 'rythu_auth_remember';
const BACKEND_URL_KEY = 'rythu_backend_url';
const CACHED_USER_KEY = 'rythu_cached_user';
const CACHED_PROFILE_KEY = 'rythu_cached_profile';
export const DEFAULT_BACKEND_URL = 'https://ai-rythu-mitra-backend.onrender.com';

export function isCapacitorRuntime() {
    return (
        Boolean(window.Capacitor) ||
        (window.location.hostname === 'localhost' && window.location.port !== '8000' && window.location.port !== '8015')
    );
}

export function getBackendBaseUrl() {
    const saved = (localStorage.getItem(BACKEND_URL_KEY) || '').trim().replace(/\/+$/, '');
    if (/^https?:\/\/.+/i.test(saved)) return saved;
    if (isCapacitorRuntime()) return DEFAULT_BACKEND_URL;
    return window.location.origin;
}

export function setBackendBaseUrl(url) {
    const clean = (url || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\/.+/i.test(clean)) {
        throw new Error('దయచేసి సరైన https:// సర్వర్ URL నమోదు చేయండి.');
    }
    localStorage.setItem(BACKEND_URL_KEY, clean);
    return clean;
}

export function getVoiceWsUrl(token = '') {
    const base = getBackendBaseUrl();
    const wsBase = base.replace(/^http/i, 'ws');
    const q = token ? `?token=${encodeURIComponent(token)}` : '';
    return `${wsBase}/ws/voice${q}`;
}

export async function testBackendConnection(customUrl = null) {
    const base = customUrl ? customUrl.trim().replace(/\/+$/, '') : getBackendBaseUrl();
    if (!/^https?:\/\/.+/i.test(base)) {
        return { connected: false, error: 'Invalid URL format' };
    }
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 9000);
    try {
        const [healthRes, voiceRes] = await Promise.all([
            fetch(`${base}/api/health`, { cache: 'no-store', signal: ctrl.signal }),
            fetch(`${base}/api/voice/status`, { cache: 'no-store', signal: ctrl.signal }),
        ]);
        clearTimeout(tid);
        if (!healthRes.ok) {
            return { connected: false, error: `HTTP ${healthRes.status}` };
        }
        const health = await healthRes.json();
        const voiceStatus = voiceRes.ok ? await voiceRes.json() : {};
        return { connected: health.status === 'ok', health, voiceStatus, baseUrl: base };
    } catch (err) {
        clearTimeout(tid);
        return { connected: false, error: err?.message || 'Connection failed', baseUrl: base };
    }
}

export function getStoredToken() {
    return (
        localStorage.getItem(TOKEN_KEY) ||
        sessionStorage.getItem(TOKEN_KEY) ||
        ''
    ).trim();
}

export function setStoredToken(token, remember = true) {
    clearStoredToken();
    if (!token) return;
    if (remember) {
        localStorage.setItem(TOKEN_KEY, token);
        localStorage.setItem(REMEMBER_KEY, '1');
    } else {
        sessionStorage.setItem(TOKEN_KEY, token);
        localStorage.setItem(REMEMBER_KEY, '0');
    }
}

export function clearStoredToken() {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(CACHED_USER_KEY);
    localStorage.removeItem(CACHED_PROFILE_KEY);
}

export function cacheSessionData(user, profile) {
    try {
        if (user) localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
        if (profile) localStorage.setItem(CACHED_PROFILE_KEY, JSON.stringify(profile));
    } catch {}
}

export function getCachedSessionData() {
    try {
        const u = localStorage.getItem(CACHED_USER_KEY);
        const p = localStorage.getItem(CACHED_PROFILE_KEY);
        if (!u) return null;
        return { user: JSON.parse(u), profile: p ? JSON.parse(p) : {} };
    } catch {
        return null;
    }
}

export async function authFetch(url, options = {}) {
    const token = getStoredToken();
    const headers = new Headers(options.headers || {});
    if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
    }
    const target = url.startsWith('http') ? url : `${getBackendBaseUrl()}${url}`;
    return await fetch(target, { ...options, headers });
}

export async function checkOnlineConnectivity() {
    if (!navigator.onLine) return false;
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 8000);
    try {
        const res = await fetch(`${getBackendBaseUrl()}/api/health`, {
            cache: 'no-store',
            signal: ctrl.signal,
        });
        clearTimeout(tid);
        return res.ok;
    } catch {
        clearTimeout(tid);
        return false;
    }
}

export async function restoreSession() {
    const token = getStoredToken();
    if (!token) return null;
    const res = await authFetch('/api/auth/me', { cache: 'no-store' });
    if (res.status === 401) {
        clearStoredToken();
        return null;
    }
    if (!res.ok) throw new Error('Failed to verify session');
    const data = await res.json();
    if (data?.user) cacheSessionData(data.user, data.profile);
    return data;
}

export async function loginAccount(identifier, password, remember = true) {
    const res = await fetch(`${getBackendBaseUrl()}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || 'Login failed');
    setStoredToken(data.token, remember);
    cacheSessionData(data.user, data.profile);
    return data;
}

export async function registerAccount({ farmer_name, phone_number, email, password, confirm_password }) {
    const res = await fetch(`${getBackendBaseUrl()}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            farmer_name,
            phone_number,
            email: email || null,
            password,
            confirm_password,
        }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || 'Registration failed');
    setStoredToken(data.token, true);
    cacheSessionData(data.user, data.profile);
    return data;
}

export async function resetPasswordAccount({ phone_number, email, new_password }) {
    const res = await fetch(`${getBackendBaseUrl()}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            phone_number,
            email: email || null,
            new_password,
        }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || 'Password reset failed');
    return data;
}

export async function logoutAccount() {
    try {
        await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
        // Ignore
    }
    clearStoredToken();
}

export async function saveFarmerProfile(profilePayload) {
    const res = await authFetch('/api/farmer/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profilePayload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || 'Could not save profile');
    return data.profile;
}

export async function deleteFarmerAccount() {
    const res = await authFetch('/api/farmer/profile', { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || 'Could not delete account');
    clearStoredToken();
    return data;
}
