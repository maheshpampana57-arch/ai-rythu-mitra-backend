/**
 * AI Rythu Mitra — Authentication & Farmer Profile API Client (Milestone 13)
 * Handles secure token persistence, authenticated API calls, and online checks.
 */

const TOKEN_KEY = 'rythu_auth_token';
const REMEMBER_KEY = 'rythu_auth_remember';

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
}

export async function authFetch(url, options = {}) {
    const token = getStoredToken();
    const headers = new Headers(options.headers || {});
    if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
    }
    const res = await fetch(url, { ...options, headers });
    return res;
}

export async function checkOnlineConnectivity() {
    if (!navigator.onLine) return false;
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 5000);
    try {
        const res = await fetch('/api/ping', { cache: 'no-store', signal: ctrl.signal });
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
    return await res.json();
}

export async function loginAccount(identifier, password, remember = true) {
    const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || 'Login failed');
    setStoredToken(data.token, remember);
    return data;
}

export async function registerAccount({ farmer_name, phone_number, email, password, confirm_password }) {
    const res = await fetch('/api/auth/register', {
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
    return data;
}

export async function resetPasswordAccount({ phone_number, email, new_password }) {
    const res = await fetch('/api/auth/forgot-password', {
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
        // Ignore network failure on logout, always clear local token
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
