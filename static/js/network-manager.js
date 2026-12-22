/**
 * AI Rythu Mitra — Rural Network & Connectivity Manager (Module 13)
 * Validates actual connectivity via lightweight /api/ping RTT probes,
 * monitors timeouts, upload failures, and WebSocket drops,
 * and selects: ONLINE | LOW_BANDWIDTH | OFFLINE.
 */

export const NETWORK_MODES = {
    ONLINE: 'ONLINE',
    LOW_BANDWIDTH: 'LOW_BANDWIDTH',
    OFFLINE: 'OFFLINE',
};

export class NetworkManager {
    constructor(options = {}) {
        this.onModeChange = options.onModeChange || (() => {});
        this.mode = navigator.onLine ? NETWORK_MODES.ONLINE : NETWORK_MODES.OFFLINE;
        this.manualLowData = localStorage.getItem('rythu_low_data_pref') === '1';
        this.lastRttMs = 0;
        this.failedRequestCount = 0;
        this.wsDisconnectCount = 0;
        this.probeTimer = null;
    }

    start() {
        window.addEventListener('online', () => this.probe());
        window.addEventListener('offline', () => this._setMode(NETWORK_MODES.OFFLINE));
        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (conn && typeof conn.addEventListener === 'function') {
            conn.addEventListener('change', () => this.probe());
        }
        this.probe();
        this.probeTimer = setInterval(() => this.probe(), 20000);
    }

    setManualLowData(enabled) {
        this.manualLowData = Boolean(enabled);
        localStorage.setItem('rythu_low_data_pref', this.manualLowData ? '1' : '0');
        this.probe();
    }

    recordFailure() {
        this.failedRequestCount += 1;
        if (!navigator.onLine) {
            this._setMode(NETWORK_MODES.OFFLINE);
        } else if (this.mode === NETWORK_MODES.ONLINE) {
            this._setMode(NETWORK_MODES.LOW_BANDWIDTH);
        }
    }

    recordWsDisconnect() {
        this.wsDisconnectCount += 1;
        if (!navigator.onLine) {
            this._setMode(NETWORK_MODES.OFFLINE);
        } else if (this.wsDisconnectCount >= 2 && this.mode === NETWORK_MODES.ONLINE) {
            this._setMode(NETWORK_MODES.LOW_BANDWIDTH);
        }
    }

    async probe() {
        if (!navigator.onLine) {
            this._setMode(NETWORK_MODES.OFFLINE);
            return this.mode;
        }

        const t0 = performance.now();
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 4000);

        try {
            const res = await fetch('/api/ping', { cache: 'no-store', signal: ctrl.signal });
            clearTimeout(tid);
            if (!res.ok) throw new Error('Ping non-200');
            this.lastRttMs = Math.round(performance.now() - t0);

            const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
            const eff = conn?.effectiveType || '';
            const saveData = Boolean(conn?.saveData);
            const slowBrowserConn = saveData || eff === 'slow-2g' || eff === '2g' || eff === '3g';

            if (this.manualLowData || slowBrowserConn || this.lastRttMs >= 650) {
                this._setMode(NETWORK_MODES.LOW_BANDWIDTH);
            } else {
                this._setMode(NETWORK_MODES.ONLINE);
            }
        } catch {
            clearTimeout(tid);
            this.failedRequestCount += 1;
            this._setMode(NETWORK_MODES.OFFLINE);
        }
        return this.mode;
    }

    _setMode(nextMode) {
        if (nextMode !== this.mode) {
            this.mode = nextMode;
            this.onModeChange(nextMode, this.getMetrics());
        } else {
            this.onModeChange(nextMode, this.getMetrics());
        }
    }

    getMetrics() {
        return {
            mode: this.mode,
            manualLowData: this.manualLowData,
            lastRttMs: this.lastRttMs,
            failedRequestCount: this.failedRequestCount,
            wsDisconnectCount: this.wsDisconnectCount,
        };
    }

    stop() {
        if (this.probeTimer) clearInterval(this.probeTimer);
    }
}
