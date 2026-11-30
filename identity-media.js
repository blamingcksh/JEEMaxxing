/* ============================================================================
   identity-media.js — PFP & Personal Plates pipeline
   ----------------------------------------------------------------------------
   Single pipeline for:
     1. Inline pan/zoom cropper (square PFP → 256×256; Plate → ≤1600px + thumb).
     2. One-time 14×10 RGB quantization for slider-resident.js wall frame.
     3. Config ("Your Build") UI for PFP & up to 5 Personal Plates + captions.
     4. Local persistence (AppState + saveAllAsync) & best-effort Drive upload.
   ============================================================================ */

import {
    AppState,
    saveAllAsync,
    syncIdentityMediaToDrive,
    deleteMediaFromDrive,
} from './storage.js';

export const MAX_PLATES = 5;
export const PFP_SIZE = 256;
export const PLATE_MAX_EDGE = 1600;
export const PLATE_THUMB_EDGE = 360;
export const FRAME_INNER_W = 14;
export const FRAME_INNER_H = 10;
export const CAPTION_MAX_LEN = 120;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Compute source-image crop rectangle from cover-fit box, zoom (1..3) and pan.
 * Guarantees zero out-of-bounds/black borders. Pure & Node-testable.
 */
export function computeCoverCropRect(imgW, imgH, boxW, boxH, zoom = 1, panX = 0, panY = 0) {
    const iw = Math.max(1, Number(imgW) || 1);
    const ih = Math.max(1, Number(imgH) || 1);
    const bw = Math.max(1, Number(boxW) || 1);
    const bh = Math.max(1, Number(boxH) || 1);
    const z = clamp(Number(zoom) || 1, 1, 3);

    const baseScale = Math.max(bw / iw, bh / ih);
    const scale = baseScale * z;
    const dispW = iw * scale;
    const dispH = ih * scale;

    const maxPanX = Math.max(0, (dispW - bw) / 2);
    const maxPanY = Math.max(0, (dispH - bh) / 2);
    const clampedPanX = clamp(Number(panX) || 0, -maxPanX, maxPanX);
    const clampedPanY = clamp(Number(panY) || 0, -maxPanY, maxPanY);

    // Center of box in displayed-image coordinates:
    const leftEdgeDisp = (dispW - bw) / 2 - clampedPanX;
    const topEdgeDisp = (dispH - bh) / 2 - clampedPanY;

    const sw = clamp(bw / scale, 1, iw);
    const sh = clamp(bh / scale, 1, ih);
    const sx = clamp(leftEdgeDisp / scale, 0, Math.max(0, iw - sw));
    const sy = clamp(topEdgeDisp / scale, 0, Math.max(0, ih - sh));

    return { sx, sy, sw, sh, clampedPanX, clampedPanY, scale, maxPanX, maxPanY };
}

/**
 * Downsample an RGBA pixel buffer into a flat dstW × dstH × 3 RGB array (0..255)
 * with center-aspect crop, box-averaging, and gentle tonal stretch so low-res
 * pixel frames stay legible across light/dark Observatory palettes.
 */
export function computePixelRgbFromRgba(rgba, srcW, srcH, dstW = FRAME_INNER_W, dstH = FRAME_INNER_H) {
    const sw = Math.max(1, Math.floor(Number(srcW) || 1));
    const sh = Math.max(1, Math.floor(Number(srcH) || 1));
    const dw = Math.max(1, Math.floor(Number(dstW) || FRAME_INNER_W));
    const dh = Math.max(1, Math.floor(Number(dstH) || FRAME_INNER_H));
    const out = new Array(dw * dh * 3).fill(0);
    if (!rgba || typeof rgba.length !== 'number' || rgba.length < sw * sh * 4) return out;

    const srcAspect = sw / sh;
    const dstAspect = dw / dh;
    let cropX = 0, cropY = 0, cropW = sw, cropH = sh;
    if (srcAspect > dstAspect) {
        cropW = Math.max(1, sh * dstAspect);
        cropX = (sw - cropW) / 2;
    } else if (srcAspect < dstAspect) {
        cropH = Math.max(1, sw / dstAspect);
        cropY = (sh - cropH) / 2;
    }

    const raw = new Float64Array(dw * dh * 3);
    const lums = new Float64Array(dw * dh);
    let minLum = 255;
    let maxLum = 0;

    for (let dy = 0; dy < dh; dy++) {
        const y0 = Math.floor(cropY + (dy / dh) * cropH);
        const y1 = Math.max(y0 + 1, Math.min(sh, Math.ceil(cropY + ((dy + 1) / dh) * cropH)));
        for (let dx = 0; dx < dw; dx++) {
            const x0 = Math.floor(cropX + (dx / dw) * cropW);
            const x1 = Math.max(x0 + 1, Math.min(sw, Math.ceil(cropX + ((dx + 1) / dw) * cropW)));
            let rSum = 0, gSum = 0, bSum = 0, cnt = 0;
            for (let y = y0; y < y1; y++) {
                const rowOff = y * sw * 4;
                for (let x = x0; x < x1; x++) {
                    const idx = rowOff + x * 4;
                    rSum += rgba[idx];
                    gSum += rgba[idx + 1];
                    bSum += rgba[idx + 2];
                    cnt++;
                }
            }
            const c = Math.max(1, cnt);
            const r = rSum / c;
            const g = gSum / c;
            const b = bSum / c;
            const pIdx = (dy * dw + dx) * 3;
            raw[pIdx] = r;
            raw[pIdx + 1] = g;
            raw[pIdx + 2] = b;
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            lums[dy * dw + dx] = lum;
            if (lum < minLum) minLum = lum;
            if (lum > maxLum) maxLum = lum;
        }
    }

    const span = maxLum - minLum;
    const stretch = span >= 16;
    for (let i = 0; i < dw * dh; i++) {
        const pIdx = i * 3;
        let r = raw[pIdx];
        let g = raw[pIdx + 1];
        let b = raw[pIdx + 2];
        if (stretch) {
            const lum = lums[i];
            const targetLum = ((lum - minLum) / span) * 230 + 14;
            const blendedLum = lum * 0.65 + targetLum * 0.35;
            const ratio = lum > 1 ? blendedLum / lum : 1;
            r *= ratio;
            g *= ratio;
            b *= ratio;
        }
        out[pIdx] = Math.round(clamp(r, 0, 255));
        out[pIdx + 1] = Math.round(clamp(g, 0, 255));
        out[pIdx + 2] = Math.round(clamp(b, 0, 255));
    }
    return out;
}

/** Sanitize Personal Plates array (max 5, capped caption, valid pixelRgb). */
export function normalizePlates(list) {
    if (!Array.isArray(list)) return [];
    const expectedLen = FRAME_INNER_W * FRAME_INNER_H * 3;
    const out = [];
    for (const item of list) {
        if (!item || typeof item !== 'object' || !item.id) continue;
        const cap = typeof item.caption === 'string' ? item.caption.trim().slice(0, CAPTION_MAX_LEN) : '';
        const rgbOk = Array.isArray(item.pixelRgb) && item.pixelRgb.length === expectedLen;
        out.push({
            id: String(item.id),
            caption: cap,
            dataUrl: typeof item.dataUrl === 'string' ? item.dataUrl : null,
            thumbUrl: typeof item.thumbUrl === 'string' ? item.thumbUrl : null,
            pixelRgb: rgbOk ? item.pixelRgb.map(n => Math.round(clamp(Number(n) || 0, 0, 255))) : null,
            driveImageId: item.driveImageId || null,
            createdAt: Number(item.createdAt) || Date.now(),
            updatedAt: Number(item.updatedAt) || Date.now(),
        });
        if (out.length >= MAX_PLATES) break;
    }
    return out;
}

export function encodeCanvasDataUrl(canvas, quality = 0.84) {
    if (!canvas || typeof canvas.toDataURL !== 'function') return '';
    try {
        const webp = canvas.toDataURL('image/webp', quality);
        if (typeof webp === 'string' && webp.startsWith('data:image/webp')) return webp;
    } catch (_) {}
    try {
        return canvas.toDataURL('image/jpeg', quality);
    } catch (_) {
        return '';
    }
}

function _emitMediaUpdate(kind) {
    try {
        if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
            document.dispatchEvent(new CustomEvent('jeemax:mediaupdate', { detail: { kind } }));
        }
    } catch (_) {}
}

function _toast(msg) {
    try {
        if (typeof window !== 'undefined' && typeof window.__jmaxAppToast === 'function') {
            window.__jmaxAppToast(msg);
        }
    } catch (_) {}
}

function _makePlateId() {
    return 'pl_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
}

function _loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
        if (!file) { reject(new Error('No file')); return; }
        const useUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
        if (useUrl) {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                try { URL.revokeObjectURL(url); } catch (_) {}
                resolve(img);
            };
            img.onerror = () => {
                try { URL.revokeObjectURL(url); } catch (_) {}
                reject(new Error('Unable to decode image'));
            };
            img.src = url;
            return;
        }
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('Unable to decode image'));
            img.src = e.target.result;
        };
        reader.onerror = () => reject(new Error('Unable to read file'));
        reader.readAsDataURL(file);
    });
}

// ── Inline Pan & Zoom Crop Modal ────────────────────────────────────────────
let _cropModalEl = null;
let _cropCleanup = null;

function _ensureCropModal() {
    if (typeof document === 'undefined' || !document.body) return null;
    if (_cropModalEl && document.body.contains(_cropModalEl)) return _cropModalEl;
    const existing = document.getElementById('media-crop-modal');
    if (existing) { _cropModalEl = existing; return existing; }

    const wrap = document.createElement('div');
    wrap.id = 'media-crop-modal';
    wrap.className = 'modal-overlay media-crop-modal';
    wrap.innerHTML = `
        <div class="mc-card" role="dialog" aria-modal="true" aria-labelledby="mc-title">
            <div class="mc-head">
                <div>
                    <span class="mc-kicker" id="mc-kicker">IDENTITY // PFP</span>
                    <h2 class="mc-title" id="mc-title">Frame portrait</h2>
                </div>
                <button type="button" class="close-btn" id="mc-close" aria-label="Cancel">✕</button>
            </div>
            <div class="mc-stage-wrap">
                <div class="mc-stage is-pfp" id="mc-stage">
                    <canvas class="mc-canvas" id="mc-canvas"></canvas>
                    <div class="mc-mask" aria-hidden="true"></div>
                </div>
                <span class="mc-hint">Drag to position · Scroll or slide to zoom</span>
            </div>
            <div class="mc-controls">
                <label class="mc-zoom-row" for="mc-zoom">
                    <span class="mc-zoom-lbl">Zoom</span>
                    <input type="range" id="mc-zoom" class="mc-zoom-range" min="1" max="3" step="0.02" value="1">
                    <span class="mc-zoom-val" id="mc-zoom-val">1.0×</span>
                </label>
                <div class="mc-caption-row" id="mc-caption-row" hidden>
                    <label for="mc-caption-input">Caption <span class="mc-opt">(optional)</span></label>
                    <input type="text" id="mc-caption-input" class="pomo-input" maxlength="${CAPTION_MAX_LEN}" placeholder="One line shown when this plate develops after a block">
                </div>
            </div>
            <div class="mc-foot">
                <button type="button" class="btn btn-secondary btn-sm" id="mc-reset">Reset</button>
                <div class="mc-foot-right">
                    <button type="button" class="btn btn-secondary" id="mc-cancel">Cancel</button>
                    <button type="button" class="btn btn-primary" id="mc-apply">Apply</button>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(wrap);
    _cropModalEl = wrap;
    return wrap;
}

/**
 * Open the inline pan/zoom cropper for a File.
 * @param {{ file: File, mode: 'pfp'|'plate' }} opts
 * @returns {Promise<null | { dataUrl: string, thumbUrl?: string, pixelRgb?: number[], caption?: string }>}
 */
export async function openCropModal({ file, mode = 'pfp' }) {
    if (typeof document === 'undefined') return null;
    if (_cropCleanup) { _cropCleanup(null); _cropCleanup = null; }

    let img;
    try {
        img = await _loadImageFromFile(file);
    } catch (_) {
        _toast('Could not read that image file.');
        return null;
    }

    const modal = _ensureCropModal();
    if (!modal) return null;

    const isPfp = mode === 'pfp';
    const kickerEl = modal.querySelector('#mc-kicker');
    const titleEl = modal.querySelector('#mc-title');
    const stageEl = modal.querySelector('#mc-stage');
    const canvas = modal.querySelector('#mc-canvas');
    const zoomInput = modal.querySelector('#mc-zoom');
    const zoomValEl = modal.querySelector('#mc-zoom-val');
    const capRow = modal.querySelector('#mc-caption-row');
    const capInput = modal.querySelector('#mc-caption-input');
    const closeBtn = modal.querySelector('#mc-close');
    const cancelBtn = modal.querySelector('#mc-cancel');
    const resetBtn = modal.querySelector('#mc-reset');
    const applyBtn = modal.querySelector('#mc-apply');

    const imgW = img.naturalWidth || img.width || 1;
    const imgH = img.naturalHeight || img.height || 1;

    let boxW = 260;
    let boxH = 260;
    if (!isPfp) {
        const aspect = clamp(imgW / imgH, 0.75, 1.85);
        if (aspect >= 1) {
            boxW = Math.min(360, Math.round(240 * aspect));
            boxH = Math.round(boxW / aspect);
        } else {
            boxH = 260;
            boxW = Math.round(boxH * aspect);
        }
    }

    if (kickerEl) kickerEl.textContent = isPfp ? 'IDENTITY // PFP' : 'PERSONAL PLATE // ARCHIVE';
    if (titleEl) titleEl.textContent = isPfp ? 'Frame portrait' : 'Frame plate';
    stageEl.classList.toggle('is-pfp', isPfp);
    stageEl.classList.toggle('is-plate', !isPfp);
    stageEl.style.width = `${boxW}px`;
    stageEl.style.height = `${boxH}px`;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(boxW * dpr);
    canvas.height = Math.round(boxH * dpr);
    const ctx = canvas.getContext('2d');

    if (capRow) capRow.hidden = isPfp;
    if (capInput) capInput.value = '';

    let zoom = 1;
    let panX = 0;
    let panY = 0;
    zoomInput.value = '1';
    zoomValEl.textContent = '1.0×';

    const drawPreview = () => {
        if (!ctx) return;
        const rect = computeCoverCropRect(imgW, imgH, boxW, boxH, zoom, panX, panY);
        panX = rect.clampedPanX;
        panY = rect.clampedPanY;
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, boxW, boxH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, boxW, boxH);
        ctx.restore();
    };
    drawPreview();

    return new Promise((resolve) => {
        let settled = false;
        let dragging = false;
        let activePointerId = null;
        let lastX = 0;
        let lastY = 0;

        const finish = (result) => {
            if (settled) return;
            settled = true;
            modal.classList.remove('active');
            stageEl.removeEventListener('pointerdown', onPointerDown);
            stageEl.removeEventListener('pointermove', onPointerMove);
            stageEl.removeEventListener('pointerup', onPointerUp);
            stageEl.removeEventListener('pointercancel', onPointerUp);
            stageEl.removeEventListener('wheel', onWheel);
            zoomInput.removeEventListener('input', onZoomInput);
            resetBtn.removeEventListener('click', onReset);
            closeBtn.removeEventListener('click', onCancel);
            cancelBtn.removeEventListener('click', onCancel);
            applyBtn.removeEventListener('click', onApply);
            modal.removeEventListener('click', onBackdropClick);
            document.removeEventListener('keydown', onKeyDown);
            _cropCleanup = null;
            resolve(result);
        };
        _cropCleanup = finish;

        const onPointerDown = (e) => {
            if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
            dragging = true;
            activePointerId = e.pointerId;
            lastX = e.clientX;
            lastY = e.clientY;
            try { stageEl.setPointerCapture(e.pointerId); } catch (_) {}
            e.preventDefault();
        };
        const onPointerMove = (e) => {
            if (!dragging || (activePointerId !== null && e.pointerId !== activePointerId)) return;
            const dx = e.clientX - lastX;
            const dy = e.clientY - lastY;
            lastX = e.clientX;
            lastY = e.clientY;
            panX += dx;
            panY += dy;
            drawPreview();
        };
        const onPointerUp = (e) => {
            if (activePointerId !== null && e.pointerId !== activePointerId) return;
            dragging = false;
            activePointerId = null;
            try { stageEl.releasePointerCapture(e.pointerId); } catch (_) {}
        };
        const onWheel = (e) => {
            e.preventDefault();
            const delta = -e.deltaY * 0.0018;
            zoom = clamp(zoom + delta, 1, 3);
            zoomInput.value = zoom.toFixed(2);
            zoomValEl.textContent = `${zoom.toFixed(1)}×`;
            drawPreview();
        };
        const onZoomInput = () => {
            zoom = clamp(Number(zoomInput.value) || 1, 1, 3);
            zoomValEl.textContent = `${zoom.toFixed(1)}×`;
            drawPreview();
        };
        const onReset = () => {
            zoom = 1;
            panX = 0;
            panY = 0;
            zoomInput.value = '1';
            zoomValEl.textContent = '1.0×';
            drawPreview();
        };
        const onCancel = () => finish(null);
        const onBackdropClick = (e) => { if (e.target === modal) finish(null); };
        const onKeyDown = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); finish(null); }
            else if (e.key === 'Enter' && document.activeElement !== cancelBtn && document.activeElement !== closeBtn && document.activeElement !== resetBtn) {
                e.preventDefault();
                onApply();
            }
        };

        const onApply = () => {
            const rect = computeCoverCropRect(imgW, imgH, boxW, boxH, zoom, panX, panY);
            if (isPfp) {
                const outCanvas = document.createElement('canvas');
                outCanvas.width = PFP_SIZE;
                outCanvas.height = PFP_SIZE;
                const octx = outCanvas.getContext('2d');
                octx.imageSmoothingEnabled = true;
                octx.imageSmoothingQuality = 'high';
                octx.drawImage(img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, PFP_SIZE, PFP_SIZE);
                const dataUrl = encodeCanvasDataUrl(outCanvas, 0.86);
                finish({ dataUrl });
                return;
            }

            // Personal Plate: cap longest edge at 1600px, preserve crop aspect
            const cropAspect = rect.sw / rect.sh;
            let outW = Math.round(rect.sw);
            let outH = Math.round(rect.sh);
            if (outW >= outH && outW > PLATE_MAX_EDGE) {
                outW = PLATE_MAX_EDGE;
                outH = Math.max(1, Math.round(outW / cropAspect));
            } else if (outH > outW && outH > PLATE_MAX_EDGE) {
                outH = PLATE_MAX_EDGE;
                outW = Math.max(1, Math.round(outH * cropAspect));
            }
            const outCanvas = document.createElement('canvas');
            outCanvas.width = outW;
            outCanvas.height = outH;
            const octx = outCanvas.getContext('2d');
            octx.imageSmoothingEnabled = true;
            octx.imageSmoothingQuality = 'high';
            octx.drawImage(img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, outW, outH);
            const dataUrl = encodeCanvasDataUrl(outCanvas, 0.84);

            // Thumbnail (max 360px)
            let tW = outW, tH = outH;
            if (tW >= tH && tW > PLATE_THUMB_EDGE) {
                tW = PLATE_THUMB_EDGE;
                tH = Math.max(1, Math.round(tW / cropAspect));
            } else if (tH > tW && tH > PLATE_THUMB_EDGE) {
                tH = PLATE_THUMB_EDGE;
                tW = Math.max(1, Math.round(tH * cropAspect));
            }
            const thumbCanvas = document.createElement('canvas');
            thumbCanvas.width = tW;
            thumbCanvas.height = tH;
            const tctx = thumbCanvas.getContext('2d');
            tctx.imageSmoothingEnabled = true;
            tctx.imageSmoothingQuality = 'high';
            tctx.drawImage(outCanvas, 0, 0, tW, tH);
            const thumbUrl = encodeCanvasDataUrl(thumbCanvas, 0.78);

            // One-time 14×10 RGB quantization for slider-resident.js wall frame
            const sampCanvas = document.createElement('canvas');
            sampCanvas.width = 140;
            sampCanvas.height = 100;
            const sctx = sampCanvas.getContext('2d', { willReadFrequently: true });
            const sampAspect = 140 / 100;
            let sCropX = 0, sCropY = 0, sCropW = outW, sCropH = outH;
            if (cropAspect > sampAspect) {
                sCropW = outH * sampAspect;
                sCropX = (outW - sCropW) / 2;
            } else if (cropAspect < sampAspect) {
                sCropH = outW / sampAspect;
                sCropY = (outH - sCropH) / 2;
            }
            sctx.imageSmoothingEnabled = true;
            sctx.imageSmoothingQuality = 'high';
            sctx.drawImage(outCanvas, sCropX, sCropY, sCropW, sCropH, 0, 0, 140, 100);
            const rgba = sctx.getImageData(0, 0, 140, 100).data;
            const pixelRgb = computePixelRgbFromRgba(rgba, 140, 100, FRAME_INNER_W, FRAME_INNER_H);

            const caption = capInput ? capInput.value.trim().slice(0, CAPTION_MAX_LEN) : '';
            finish({ dataUrl, thumbUrl, pixelRgb, caption });
        };

        stageEl.addEventListener('pointerdown', onPointerDown);
        stageEl.addEventListener('pointermove', onPointerMove);
        stageEl.addEventListener('pointerup', onPointerUp);
        stageEl.addEventListener('pointercancel', onPointerUp);
        stageEl.addEventListener('wheel', onWheel, { passive: false });
        zoomInput.addEventListener('input', onZoomInput);
        resetBtn.addEventListener('click', onReset);
        closeBtn.addEventListener('click', onCancel);
        cancelBtn.addEventListener('click', onCancel);
        applyBtn.addEventListener('click', onApply);
        modal.addEventListener('click', onBackdropClick);
        document.addEventListener('keydown', onKeyDown);

        modal.classList.add('active');
    });
}

// ── Actions ─────────────────────────────────────────────────────────────────
export async function handlePfpFile(file) {
    if (!file) return false;
    const res = await openCropModal({ file, mode: 'pfp' });
    if (!res || !res.dataUrl) return false;

    const prevDriveId = AppState.profileMediaMeta && AppState.profileMediaMeta.pfpDriveId;
    AppState.profilePicData = res.dataUrl;
    AppState.profileMediaMeta = { pfpDriveId: null, pfpUpdatedAt: Date.now() };
    try {
        const pfpEl = document.getElementById('display-pfp');
        if (pfpEl) pfpEl.src = res.dataUrl;
    } catch (_) {}

    if (prevDriveId && AppState.driveAccessToken) {
        try { deleteMediaFromDrive(prevDriveId, AppState.driveAccessToken); } catch (_) {}
    }

    await saveAllAsync();
    _emitMediaUpdate('pfp');
    renderIdentitySettings();
    try { syncIdentityMediaToDrive().catch(() => {}); } catch (_) {}
    _toast('Portrait updated.');
    return true;
}

export async function removePfp() {
    const prevDriveId = AppState.profileMediaMeta && AppState.profileMediaMeta.pfpDriveId;
    AppState.profilePicData = null;
    AppState.profileMediaMeta = { pfpDriveId: null, pfpUpdatedAt: Date.now() };
    if (prevDriveId && AppState.driveAccessToken) {
        try { deleteMediaFromDrive(prevDriveId, AppState.driveAccessToken); } catch (_) {}
    }
    await saveAllAsync();
    _emitMediaUpdate('pfp');
    renderIdentitySettings();
    _toast('Portrait removed.');
}

export async function handlePlateFile(file) {
    if (!file) return false;
    const current = normalizePlates(AppState.personalPlates);
    if (current.length >= MAX_PLATES) {
        _toast(`Maximum ${MAX_PLATES} plates reached.`);
        return false;
    }
    const res = await openCropModal({ file, mode: 'plate' });
    if (!res || !res.dataUrl) return false;

    const now = Date.now();
    const plate = {
        id: _makePlateId(),
        caption: res.caption || '',
        dataUrl: res.dataUrl,
        thumbUrl: res.thumbUrl || res.dataUrl,
        pixelRgb: res.pixelRgb || null,
        driveImageId: null,
        createdAt: now,
        updatedAt: now,
    };
    AppState.personalPlates = [...current, plate].slice(0, MAX_PLATES);
    AppState.personalPlatesUpdatedAt = now;

    await saveAllAsync();
    _emitMediaUpdate('plates');
    renderIdentitySettings();
    try { syncIdentityMediaToDrive().catch(() => {}); } catch (_) {}
    _toast('Plate added.');
    return true;
}

async function _updatePlateCaption(plateId, caption) {
    const plates = normalizePlates(AppState.personalPlates);
    const idx = plates.findIndex(p => p.id === plateId);
    if (idx === -1) return;
    const nextCap = String(caption || '').trim().slice(0, CAPTION_MAX_LEN);
    if (plates[idx].caption === nextCap) return;
    const now = Date.now();
    plates[idx].caption = nextCap;
    plates[idx].updatedAt = now;
    AppState.personalPlates = plates;
    AppState.personalPlatesUpdatedAt = now;
    await saveAllAsync();
    _emitMediaUpdate('plates');
}

async function _makeMainPlate(plateId) {
    const plates = normalizePlates(AppState.personalPlates);
    const idx = plates.findIndex(p => p.id === plateId);
    if (idx <= 0) return;
    const [picked] = plates.splice(idx, 1);
    const now = Date.now();
    picked.updatedAt = now;
    plates.unshift(picked);
    AppState.personalPlates = plates;
    AppState.personalPlatesUpdatedAt = now;
    await saveAllAsync();
    _emitMediaUpdate('plates');
    renderIdentitySettings();
}

async function _removePlate(plateId) {
    const plates = normalizePlates(AppState.personalPlates);
    const idx = plates.findIndex(p => p.id === plateId);
    if (idx === -1) return;
    const [removed] = plates.splice(idx, 1);
    AppState.personalPlates = plates;
    AppState.personalPlatesUpdatedAt = Date.now();
    if (removed && removed.driveImageId && AppState.driveAccessToken) {
        try { deleteMediaFromDrive(removed.driveImageId, AppState.driveAccessToken); } catch (_) {}
    }
    await saveAllAsync();
    _emitMediaUpdate('plates');
    renderIdentitySettings();
    _toast('Plate removed.');
}

// ── Config ("Your Build") UI ────────────────────────────────────────────────
let _captionDebounce = null;

export function renderIdentitySettings() {
    if (typeof document === 'undefined') return;

    const pfpSlot = document.getElementById('identity-pfp-slot');
    if (pfpSlot) {
        const hasPfp = typeof AppState.profilePicData === 'string' && AppState.profilePicData.startsWith('data:image/');
        pfpSlot.innerHTML = '';

        const lbl = document.createElement('label');
        lbl.textContent = 'PFP';
        pfpSlot.appendChild(lbl);

        const row = document.createElement('div');
        row.className = 'id-pfp-row';

        const preview = document.createElement('div');
        preview.className = 'id-pfp-preview' + (hasPfp ? ' has-pfp' : '');
        if (hasPfp) {
            const img = document.createElement('img');
            img.src = AppState.profilePicData;
            img.alt = 'Profile portrait';
            preview.appendChild(img);
        } else {
            const empty = document.createElement('span');
            empty.className = 'id-pfp-empty';
            empty.textContent = 'NONE';
            preview.appendChild(empty);
        }
        row.appendChild(preview);

        const actions = document.createElement('div');
        actions.className = 'id-pfp-actions';

        const pickBtn = document.createElement('button');
        pickBtn.type = 'button';
        pickBtn.className = 'btn btn-secondary btn-sm';
        pickBtn.textContent = hasPfp ? 'Change PFP' : 'Upload PFP';
        pickBtn.addEventListener('click', () => {
            const input = document.getElementById('set-pfp');
            if (input) { input.value = ''; input.click(); }
        });
        actions.appendChild(pickBtn);

        if (hasPfp) {
            const rmBtn = document.createElement('button');
            rmBtn.type = 'button';
            rmBtn.className = 'btn btn-ghost btn-sm id-remove-btn';
            rmBtn.textContent = 'Remove';
            rmBtn.addEventListener('click', () => { removePfp().catch(console.error); });
            actions.appendChild(rmBtn);
        }

        const sub = document.createElement('span');
        sub.className = 'id-field-note';
        sub.textContent = 'Shown on VITALS ring & Shadow Duel.';
        actions.appendChild(sub);

        row.appendChild(actions);
        pfpSlot.appendChild(row);
    }

    const platesSlot = document.getElementById('identity-plates-slot');
    if (platesSlot) {
        const plates = normalizePlates(AppState.personalPlates);
        platesSlot.innerHTML = '';

        const head = document.createElement('div');
        head.className = 'id-plates-head';
        const title = document.createElement('label');
        title.textContent = 'Personal Plates';
        const count = document.createElement('span');
        count.className = 'id-plates-count';
        count.textContent = `${plates.length} / ${MAX_PLATES}`;
        head.appendChild(title);
        head.appendChild(count);
        platesSlot.appendChild(head);

        const hint = document.createElement('p');
        hint.className = 'id-field-note';
        hint.textContent = 'Develops on Earned Rest. First plate hangs in the Pact room.';
        platesSlot.appendChild(hint);

        const grid = document.createElement('div');
        grid.className = 'id-plates-grid';

        plates.forEach((plate, idx) => {
            const card = document.createElement('div');
            card.className = 'id-plate-card';

            const frame = document.createElement('div');
            frame.className = 'id-plate-frame';
            const src = plate.thumbUrl || plate.dataUrl;
            if (src) {
                const img = document.createElement('img');
                img.src = src;
                img.alt = plate.caption || `Plate ${idx + 1}`;
                img.loading = 'lazy';
                frame.appendChild(img);
            } else {
                const pending = document.createElement('span');
                pending.className = 'id-plate-pending';
                pending.textContent = 'SYNCING';
                frame.appendChild(pending);
            }
            if (idx === 0) {
                const badge = document.createElement('span');
                badge.className = 'id-plate-main-badge';
                badge.textContent = 'MAIN';
                frame.appendChild(badge);
            }
            card.appendChild(frame);

            const cap = document.createElement('input');
            cap.type = 'text';
            cap.className = 'id-plate-caption';
            cap.maxLength = CAPTION_MAX_LEN;
            cap.value = plate.caption || '';
            cap.placeholder = 'Caption (optional)';
            cap.setAttribute('aria-label', `Caption for plate ${idx + 1}`);
            cap.addEventListener('input', () => {
                clearTimeout(_captionDebounce);
                _captionDebounce = setTimeout(() => {
                    _updatePlateCaption(plate.id, cap.value).catch(console.error);
                }, 450);
            });
            cap.addEventListener('blur', () => {
                clearTimeout(_captionDebounce);
                _updatePlateCaption(plate.id, cap.value).catch(console.error);
            });
            card.appendChild(cap);

            const bar = document.createElement('div');
            bar.className = 'id-plate-actions';
            if (idx > 0) {
                const mainBtn = document.createElement('button');
                mainBtn.type = 'button';
                mainBtn.className = 'id-plate-btn';
                mainBtn.textContent = 'Make main';
                mainBtn.addEventListener('click', () => { _makeMainPlate(plate.id).catch(console.error); });
                bar.appendChild(mainBtn);
            }
            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'id-plate-btn is-del';
            delBtn.textContent = 'Remove';
            delBtn.addEventListener('click', () => { _removePlate(plate.id).catch(console.error); });
            bar.appendChild(delBtn);
            card.appendChild(bar);

            grid.appendChild(card);
        });

        if (plates.length < MAX_PLATES) {
            const addBtn = document.createElement('button');
            addBtn.type = 'button';
            addBtn.className = 'id-plate-add';
            addBtn.innerHTML = '<span class="id-plate-add-plus">+</span><span>Add Plate</span>';
            addBtn.addEventListener('click', () => {
                const input = document.getElementById('add-plate-input');
                if (input) { input.value = ''; input.click(); }
            });
            grid.appendChild(addBtn);
        }

        platesSlot.appendChild(grid);
    }
}

let _inited = false;
export function initIdentityMedia() {
    if (typeof document === 'undefined') return;
    if (!_inited) {
        _inited = true;
        const pfpInput = document.getElementById('set-pfp');
        if (pfpInput && !pfpInput.dataset.idBound) {
            pfpInput.dataset.idBound = '1';
            pfpInput.onchange = null;
            pfpInput.addEventListener('change', (e) => {
                const file = e && e.target && e.target.files && e.target.files[0];
                if (file) handlePfpFile(file).catch(console.error);
            });
        }
        const plateInput = document.getElementById('add-plate-input');
        if (plateInput && !plateInput.dataset.idBound) {
            plateInput.dataset.idBound = '1';
            plateInput.addEventListener('change', (e) => {
                const file = e && e.target && e.target.files && e.target.files[0];
                if (file) handlePlateFile(file).catch(console.error);
            });
        }
        document.addEventListener('jeemax:mediaupdate', () => renderIdentitySettings());
    }
    renderIdentitySettings();
}

if (typeof window !== 'undefined') {
    window.IdentityMedia = {
        initIdentityMedia,
        renderIdentitySettings,
        openCropModal,
        handlePfpFile,
        removePfp,
        handlePlateFile,
    };
}
