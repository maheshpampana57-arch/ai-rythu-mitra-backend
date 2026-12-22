/**
 * AI Rythu Mitra — Image Compression & Smart Uploader (Module 13)
 * - Resizes & strips EXIF metadata via Canvas while preserving leaf disease details.
 * - Reports original vs compressed size (KB).
 * - Supports XHR upload progress, timeout, retry, cancel, and duplicate hash check.
 */

export async function compressLeafImage(blobOrFile, lowBandwidth = false) {
    const originalBytes = blobOrFile.size || 0;
    const maxDim = lowBandwidth ? 640 : 1024;
    const quality = lowBandwidth ? 0.76 : 0.85;

    const imgUrl = URL.createObjectURL(blobOrFile);
    try {
        const img = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = imgUrl;
        });

        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.max(128, Math.round(w * ratio));
            h = Math.max(128, Math.round(h * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);

        const compressedBlob = await new Promise((resolve) =>
            canvas.toBlob((b) => resolve(b || blobOrFile), 'image/jpeg', quality)
        );

        const compressedBytes = compressedBlob.size || originalBytes;
        const hash = await computeBlobSha256(compressedBlob);

        return {
            blob: compressedBlob,
            originalKB: Math.round(originalBytes / 1024),
            compressedKB: Math.round(compressedBytes / 1024),
            width: w,
            height: h,
            hash,
        };
    } finally {
        URL.revokeObjectURL(imgUrl);
    }
}

export async function computeBlobSha256(blob) {
    if (!crypto?.subtle) return `${blob.size}_${Date.now()}`;
    const buf = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

export class SmartImageUploader {
    constructor() {
        this.activeXhr = null;
        this.lastUploadedHash = null;
        this.lastResult = null;
    }

    cancel() {
        if (this.activeXhr) {
            this.activeXhr.abort();
            this.activeXhr = null;
        }
    }

    async uploadWithRetry(blob, options = {}) {
        const {
            farmerId = 'default_farmer',
            cropHint = '',
            onlineVerify = true,
            compact = false,
            hash = '',
            maxRetries = 2,
            timeoutMs = 15000,
            onProgress = () => {},
        } = options;

        // Prevent accidental duplicate upload of the exact same compressed image
        if (hash && hash === this.lastUploadedHash && this.lastResult) {
            onProgress(100);
            return { ...this.lastResult, deduplicated: true };
        }

        let lastErr = null;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                const res = await this._singleUpload(blob, {
                    farmerId,
                    cropHint,
                    onlineVerify,
                    compact,
                    timeoutMs,
                    onProgress,
                });
                if (hash) {
                    this.lastUploadedHash = hash;
                    this.lastResult = res;
                }
                return res;
            } catch (err) {
                lastErr = err;
                if (err.message === 'CANCELLED') throw err;
                if (attempt < maxRetries) {
                    await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
                }
            }
        }
        throw lastErr || new Error('Upload failed');
    }

    _singleUpload(blob, { farmerId, cropHint, onlineVerify, compact, timeoutMs, onProgress }) {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            this.activeXhr = xhr;
            xhr.open('POST', '/predict', true);
            xhr.timeout = timeoutMs;

            xhr.upload.onprogress = (e) => {
                if (e.lengthComputable) {
                    onProgress(Math.round((e.loaded / e.total) * 100));
                }
            };

            xhr.onload = () => {
                this.activeXhr = null;
                if (xhr.status >= 200 && xhr.status < 300) {
                    try {
                        resolve(JSON.parse(xhr.responseText));
                    } catch {
                        reject(new Error('Invalid server JSON'));
                    }
                } else {
                    reject(new Error(`HTTP ${xhr.status}`));
                }
            };

            xhr.onerror = () => {
                this.activeXhr = null;
                reject(new Error('NETWORK_ERROR'));
            };
            xhr.ontimeout = () => {
                this.activeXhr = null;
                reject(new Error('TIMEOUT'));
            };
            xhr.onabort = () => {
                this.activeXhr = null;
                reject(new Error('CANCELLED'));
            };

            const fd = new FormData();
            fd.append('file', blob, 'leaf.jpg');
            fd.append('farmer_id', farmerId);
            fd.append('crop_hint', cropHint);
            fd.append('online_verify', onlineVerify ? 'true' : 'false');
            fd.append('compact', compact ? 'true' : 'false');
            xhr.send(fd);
        });
    }
}
