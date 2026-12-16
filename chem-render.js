/**
 * chem-render.js — Offline 2D Skeletal Molecule Renderer (SmilesDrawer)
 * + 7 Programmatic Organic Chemistry SVG Diagrams (Test Tubes, Chair,
 * Newman, Fischer, Energy Profiles, H-Bonding, Badge Grids).
 *
 * Works retroactively on EVERY card carrying `card.chem` (zero re-import needed).
 */

function esc(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// ── 1. Real C++ RDKit + CoordGen Renderer (Instant Atlas + Live WASM) ────────

const _rdkitSvgCache = new Map();
let _atlasData = null;
let _atlasPromise = null;
let _rdkitModule = null;
let _rdkitPromise = null;

// Exact RDKit RGB hex → matte dark-mode CSS variable color map (mirrors svg_renderer.py)
const RDKIT_COLOR_MAP = {
    '#000000': 'var(--chem-fg, #f2efe9)',
    '#191919': 'var(--chem-fg, #f2efe9)',
    '#FF0000': 'var(--chem-o, #f07178)',
    '#E50000': 'var(--chem-o, #f07178)',
    '#CC0000': 'var(--chem-o, #f07178)',
    '#0000FF': 'var(--chem-n, #82aaff)',
    '#0000E5': 'var(--chem-n, #82aaff)',
    '#0000CC': 'var(--chem-n, #82aaff)',
    '#00CC00': 'var(--chem-cl, #7ec49b)',
    '#00E500': 'var(--chem-cl, #7ec49b)',
    '#00B200': 'var(--chem-cl, #7ec49b)',
    '#19CC19': 'var(--chem-cl, #7ec49b)',
    '#33CC33': 'var(--chem-f, #80cbc4)',
    '#19E519': 'var(--chem-f, #80cbc4)',
    '#7FE57F': 'var(--chem-f, #80cbc4)',
    '#80E580': 'var(--chem-f, #80cbc4)',
    '#33CCCC': 'var(--chem-f, #80cbc4)',
    '#7F4C19': 'var(--chem-br, #e6b46c)',
    '#A52A2A': 'var(--chem-br, #e6b46c)',
    '#7F0000': 'var(--chem-br, #e6b46c)',
    '#993300': 'var(--chem-br, #e6b46c)',
    '#6600BB': 'var(--chem-i, #c792ea)',
    '#9400D3': 'var(--chem-i, #c792ea)',
    '#660099': 'var(--chem-i, #c792ea)',
    '#7F00CC': 'var(--chem-i, #c792ea)',
    '#A01EEF': 'var(--chem-i, #c792ea)',
    '#CCCC00': 'var(--chem-s, #f2cc60)',
    '#E5CC00': 'var(--chem-s, #f2cc60)',
    '#B2B200': 'var(--chem-s, #f2cc60)',
    '#CC9900': 'var(--chem-s, #f2cc60)',
    '#FF7F00': 'var(--chem-p, #ff9e64)',
    '#E57F00': 'var(--chem-p, #ff9e64)',
    '#FF9966': 'var(--chem-b, #f78c6c)',
    '#CC7F33': 'var(--chem-b, #f78c6c)',
};

function _loadChemAtlas() {
    if (_atlasData) return Promise.resolve(_atlasData);
    if (_atlasPromise) return _atlasPromise;
    if (typeof fetch !== 'function') return Promise.resolve({});
    _atlasPromise = fetch('./vendor/chem-atlas.json')
        .then(r => (r.ok ? r.json() : null))
        .then(data => {
            _atlasData = (data && typeof data === 'object') ? data : {};
            return _atlasData;
        })
        .catch(() => {
            _atlasData = {};
            return _atlasData;
        });
    return _atlasPromise;
}

function _loadRdkitWasm() {
    if (_rdkitModule) return Promise.resolve(_rdkitModule);
    if (_rdkitPromise) return _rdkitPromise;
    if (typeof document === 'undefined' || typeof window === 'undefined') return Promise.resolve(null);

    _rdkitPromise = new Promise((resolve) => {
        const init = () => {
            if (typeof window.initRDKitModule !== 'function') {
                resolve(null);
                return;
            }
            window.initRDKitModule({
                locateFile: (file) => `./vendor/rdkit/${file}`,
            }).then((mod) => {
                try { if (typeof mod.prefer_coordgen === 'function') mod.prefer_coordgen(true); } catch (_) {}
                _rdkitModule = mod;
                resolve(mod);
            }).catch((err) => {
                console.warn('[chem-render] RDKit WASM init failed:', err);
                resolve(null);
            });
        };

        if (typeof window.initRDKitModule === 'function') {
            init();
            return;
        }
        const script = document.createElement('script');
        script.src = './vendor/rdkit/RDKit_minimal.js';
        script.async = true;
        script.onload = init;
        script.onerror = () => resolve(null);
        document.head.appendChild(script);
    });
    return _rdkitPromise;
}

function _remapRdkitSvg(rawSvg) {
    if (!rawSvg) return '';
    let svg = String(rawSvg)
        .replace(/<\?xml[\s\S]*?\?>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        // Strip opaque white background rect emitted by RDKit
        .replace(/<rect[^>]*fill[:=]['"]?\s*(?:#FFFFFF|#fff|white|rgb\(255,\s*255,\s*255\))[^>]*\/?>/gi, '');

    // Remap RGB hex colors (case-insensitive) to dark-mode CSS variables
    svg = svg.replace(/#[0-9a-fA-F]{6}\b/g, (hex) => {
        const mapped = RDKIT_COLOR_MAP[hex.toUpperCase()];
        return mapped || hex;
    });

    // Tighten SVG viewBox using live coordinate bounds from path commands
    const coords = [];
    const pathRe = /\bd=['"]([^'"]+)['"]/g;
    let pm;
    while ((pm = pathRe.exec(svg)) !== null) {
        const nums = pm[1].match(/-?\d+(?:\.\d+)?/g);
        if (!nums) continue;
        for (let i = 0; i + 1 < nums.length; i += 2) {
            const x = Number(nums[i]);
            const y = Number(nums[i + 1]);
            if (Number.isFinite(x) && Number.isFinite(y)) coords.push([x, y]);
        }
    }
    if (coords.length >= 2) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const [x, y] of coords) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
        }
        const pad = 12;
        const vx = (minX - pad).toFixed(1);
        const vy = (minY - pad).toFixed(1);
        const vw = Math.max(24, (maxX - minX) + pad * 2).toFixed(1);
        const vh = Math.max(24, (maxY - minY) + pad * 2).toFixed(1);
        svg = svg.replace(/<svg\b([^>]*)>/i, (_, attrs) => {
            const cleaned = attrs
                .replace(/\s(?:width|height|viewBox)=['"][^'"]*['"]/gi, '');
            return `<svg${cleaned} class="chem-svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}" role="img" aria-label="Chemical structure">`;
        });
    }
    return svg.trim();
}

function _renderViaRdkitWasm(rdkit, smiles) {
    if (!rdkit || !smiles) return null;
    if (_rdkitSvgCache.has(smiles)) return _rdkitSvgCache.get(smiles);
    let mol = null;
    try {
        mol = rdkit.get_mol(smiles);
        if (!mol || !mol.is_valid()) {
            if (mol) mol.delete();
            return null;
        }
        const rawSvg = mol.get_svg_with_highlights(JSON.stringify({
            width: 300,
            height: 200,
            clearBackground: false,
            bondLineWidth: 1.85,
            fixedBondLength: 32,
            minFontSize: 13,
            maxFontSize: 16,
            padding: 0.08,
        }));
        mol.delete();
        mol = null;
        const cleanSvg = _remapRdkitSvg(rawSvg);
        if (cleanSvg) {
            if (_rdkitSvgCache.size > 500) _rdkitSvgCache.clear();
            _rdkitSvgCache.set(smiles, cleanSvg);
        }
        return cleanSvg || null;
    } catch (_) {
        try { if (mol) mol.delete(); } catch (__) {}
        return null;
    }
}

export function smilesPlaceholderHtml(smiles, { compact = false, caption = '' } = {}) {
    const clean = String(smiles || '').trim();
    if (!clean) return '';
    const instantSvg = (_atlasData && _atlasData[clean]) || _rdkitSvgCache.get(clean) || null;
    if (instantSvg) {
        return `
            <div class="fc-mol-box ${compact ? 'is-compact' : ''}">
                <div class="fc-rdkit-wrap">${instantSvg}</div>
                ${caption ? `<span class="fc-mol-cap">${esc(caption)}</span>` : ''}
            </div>
        `;
    }
    const w = compact ? 156 : 240;
    const h = compact ? 92 : 140;
    return `
        <div class="fc-mol-box ${compact ? 'is-compact' : ''}">
            <svg class="fc-smiles-svg" data-smiles="${esc(clean)}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Chemical structure"></svg>
            ${caption ? `<span class="fc-mol-cap">${esc(caption)}</span>` : ''}
        </div>
    `;
}

export function hydrateSmilesDiagrams(rootEl) {
    if (!rootEl || typeof window === 'undefined') return;
    const nodes = rootEl.querySelectorAll('svg.fc-smiles-svg[data-smiles]:not([data-smiles-rendered])');
    if (!nodes.length) return;

    // Step 1: Resolve against the instant pre-rendered RDKit CoordGen atlas first
    if (!_atlasData) {
        _loadChemAtlas().then(() => {
            if (rootEl && rootEl.isConnected) hydrateSmilesDiagrams(rootEl);
        });
        return;
    }

    const needWasm = [];
    for (const svgEl of nodes) {
        const smiles = svgEl.getAttribute('data-smiles') || '';
        if (!smiles) continue;
        const cachedSvg = _atlasData[smiles] || _rdkitSvgCache.get(smiles) || null;
        if (cachedSvg) {
            svgEl.setAttribute('data-smiles-rendered', '1');
            const wrap = document.createElement('div');
            wrap.className = 'fc-rdkit-wrap';
            wrap.innerHTML = cachedSvg;
            svgEl.replaceWith(wrap);
        } else {
            needWasm.push(svgEl);
        }
    }

    if (!needWasm.length) return;

    // Step 2: Any SMILES not in the 383-molecule atlas renders via REAL C++ RDKit + CoordGen WASM!
    _loadRdkitWasm().then((rdkit) => {
        for (const svgEl of needWasm) {
            if (!svgEl.isConnected || svgEl.hasAttribute('data-smiles-rendered')) continue;
            const smiles = svgEl.getAttribute('data-smiles') || '';
            svgEl.setAttribute('data-smiles-rendered', '1');
            const rendered = rdkit ? _renderViaRdkitWasm(rdkit, smiles) : null;
            if (rendered) {
                const wrap = document.createElement('div');
                wrap.className = 'fc-rdkit-wrap';
                wrap.innerHTML = rendered;
                svgEl.replaceWith(wrap);
            } else {
                svgEl.outerHTML = `<code class="fc-chem-smiles">${esc(smiles)}</code>`;
            }
        }
    });
}

// ── 2. Programmatic Organic Chemistry Custom SVGs (All 7 Types) ──────────────

export function renderCustomChemSvg(spec) {
    if (!spec || typeof spec !== 'object') return '';
    const kind = String(spec.type || '').toLowerCase();
    if (kind === 'test_tubes') return renderTestTubesSvg(spec.tubes || [], spec.title || '');
    if (kind === 'chair') return renderChairSvg(spec);
    if (kind === 'newman') return renderNewmanSvg(spec);
    if (kind === 'fischer') return renderFischerSvg(spec);
    if (kind === 'energy') return renderEnergyProfileSvg(spec);
    if (kind === 'hbond') return renderHBondCompareSvg(spec);
    if (kind === 'badge_grid') return renderBadgeGridSvg(spec.items || []);
    return '';
}

function renderTestTubesSvg(tubes, title = '') {
    const n = Math.max(1, tubes.length);
    const colW = 100;
    const w = n * colW + 20;
    const topY = title ? 24 : 10;
    const h = topY + 126;
    const parts = [`<svg class="fc-chem-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Qualitative test">`];
    if (title) {
        parts.push(`<text x="${(w / 2).toFixed(1)}" y="15" text-anchor="middle" font-size="11" font-weight="600" fill="var(--chem-muted)">${esc(title)}</text>`);
    }
    tubes.forEach((t, i) => {
        const cx = 10 + colW * i + colW / 2;
        const tx = cx - 16;
        const ty = topY + 6;
        const tw = 32;
        const th = 72;
        const color = t.color || '#94a3b8';
        const op = t.opacity != null ? Number(t.opacity) : 0.85;
        const cid = `tt_${i}_${Math.random().toString(36).slice(2, 7)}`;
        const liqY = ty + 28;

        parts.push(`<defs><clipPath id="${cid}"><path d="M ${tx},${ty} L ${tx},${ty + th - 16} A 16,16 0 0,0 ${tx + tw},${ty + th - 16} L ${tx + tw},${ty} Z"/></clipPath></defs>`);
        parts.push(`<g clip-path="url(#${cid})">`);
        if (t.mirror) {
            parts.push(`<rect x="${tx}" y="${liqY}" width="${tw}" height="${th - 26}" fill="#94a3b8" opacity="0.6"/>`
                + `<rect x="${tx + 3}" y="${liqY}" width="5" height="${th - 26}" fill="#f8fafc" opacity="0.88"/>`
                + `<rect x="${tx + tw - 7}" y="${liqY}" width="4" height="${th - 26}" fill="#e2e8f0" opacity="0.72"/>`);
        } else {
            parts.push(`<rect x="${tx}" y="${liqY}" width="${tw}" height="${th - 26}" fill="${esc(color)}" opacity="${op}"/>`
                + `<ellipse cx="${cx.toFixed(1)}" cy="${liqY}" rx="16" ry="3" fill="${esc(color)}" opacity="${Math.min(1, op + 0.12)}"/>`);
        }
        if (t.turbid) {
            for (const [dx, dy, r] of [[-7, 42, 2], [6, 46, 2.3], [-2, 52, 2.5], [7, 57, 2], [-6, 60, 2.2]]) {
                parts.push(`<circle cx="${(cx + dx).toFixed(1)}" cy="${ty + dy}" r="${r}" fill="#f8fafc" opacity="0.72"/>`);
            }
        }
        if (t.ppt) {
            parts.push(`<path d="M ${tx + 1},${ty + th - 13} Q ${cx},${ty + th - 18} ${tx + tw - 1},${ty + th - 13} L ${tx + tw - 1},${ty + th + 2} L ${tx + 1},${ty + th + 2} Z" fill="${esc(t.ppt)}" opacity="0.95"/>`);
        }
        parts.push('</g>');
        parts.push(`<path d="M ${tx - 3},${ty} L ${tx + tw + 3},${ty}" stroke="var(--chem-fg)" stroke-width="2" stroke-linecap="round"/>`
            + `<path d="M ${tx},${ty} L ${tx},${ty + th - 16} A 16,16 0 0,0 ${tx + tw},${ty + th - 16} L ${tx + tw},${ty}" fill="none" stroke="var(--chem-fg)" stroke-width="1.8" stroke-linecap="round"/>`
            + `<line x1="${tx + 5}" y1="${ty + 8}" x2="${tx + 5}" y2="${ty + th - 20}" stroke="var(--chem-fg)" stroke-width="1" opacity="0.2" stroke-linecap="round"/>`);
        parts.push(`<text x="${cx.toFixed(1)}" y="${ty + th + 17}" text-anchor="middle" font-size="11" font-weight="600" fill="var(--chem-fg)">${esc(t.label || '')}</text>`);
        if (t.result) {
            parts.push(`<text x="${cx.toFixed(1)}" y="${ty + th + 31}" text-anchor="middle" font-size="9.5" fill="var(--chem-muted)">${esc(t.result)}</text>`);
        }
    });
    parts.push('</svg>');
    return parts.join('');
}

function renderChairSvg(spec) {
    const w = 300, h = 210;
    const pts = { 1: [228, 88], 2: [176, 124], 3: [96, 110], 4: [68, 82], 5: [120, 48], 6: [200, 62] };
    const axVec = { 1: [0, -36], 2: [0, 36], 3: [0, -36], 4: [0, 36], 5: [0, -36], 6: [0, 36] };
    const eqVec = { 1: [32, 13], 2: [30, -15], 3: [-30, 13], 4: [-32, -13], 5: [-30, 15], 6: [30, -13] };
    const subs = spec.subs || {};
    const hi = new Set(spec.highlight || []);
    const clash = Array.isArray(spec.clash) ? spec.clash : [];
    const parts = [`<svg class="fc-chem-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Chair conformation">`];

    for (const [u, v] of [[1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 1]]) {
        const [x1, y1] = pts[u], [x2, y2] = pts[v];
        const sw = (u <= 3 && v <= 4) ? '2.6' : '1.9';
        parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--chem-fg)" stroke-width="${sw}" stroke-linecap="round"/>`);
    }

    const endPts = {};
    for (const [key, label] of Object.entries(subs)) {
        const [posStr, orient] = String(key).split('_');
        const pos = Number(posStr);
        if (!pts[pos]) continue;
        const [x0, y0] = pts[pos];
        const [dx, dy] = orient === 'ax' ? axVec[pos] : eqVec[pos];
        const x1 = x0 + dx, y1 = y0 + dy;
        endPts[key] = [x1, y1];
        const isHi = hi.has(key);
        const col = isHi ? 'var(--chem-accent)' : 'var(--chem-fg)';
        parts.push(`<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="${col}" stroke-width="${isHi ? '2.6' : '1.8'}" stroke-linecap="round"/>`);
        parts.push(`<text x="${(x1 + dx * 0.34).toFixed(1)}" y="${(y1 + dy * 0.34 + 4).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="600" fill="${col}">${esc(label)}</text>`);
    }

    for (const pair of clash) {
        if (Array.isArray(pair) && pair.length === 2 && endPts[pair[0]] && endPts[pair[1]]) {
            const [a1, a2] = [endPts[pair[0]], endPts[pair[1]]];
            const mx = (a1[0] + a2[0]) / 2, my = Math.min(a1[1], a2[1]) - 12;
            parts.push(`<path d="M ${a1[0]},${a1[1]} Q ${mx},${my} ${a2[0]},${a2[1]}" fill="none" stroke="var(--chem-o)" stroke-width="1.6" stroke-dasharray="4,3"/>`);
        }
    }
    if (spec.caption) {
        parts.push(`<text x="${w / 2}" y="${h - 7}" text-anchor="middle" font-size="10.5" fill="var(--chem-muted)">${esc(spec.caption)}</text>`);
    }
    parts.push('</svg>');
    return parts.join('');
}

function renderNewmanSvg(spec) {
    const projs = Array.isArray(spec.projections) && spec.projections.length ? spec.projections : [spec];
    const colW = 150, w = projs.length * colW + 16, h = 166;
    const parts = [`<svg class="fc-chem-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Newman projection">`];
    projs.forEach((p, idx) => {
        const cx = 8 + idx * colW + colW / 2, cy = 80, r = 27, bondLen = 44;
        const front = p.front || ['H', 'H', 'H'];
        const back = p.back || ['H', 'H', 'H'];
        const offset = p.back_offset != null ? Number(p.back_offset) : 60;
        parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--chem-fg)" stroke-width="1.9"/>`);
        const backPts = [];
        for (let k = 0; k < 3; k++) {
            const ang = (90 + offset + k * 120) * Math.PI / 180;
            const x1 = cx + r * Math.cos(ang), y1 = cy - r * Math.sin(ang);
            const x2 = cx + bondLen * Math.cos(ang), y2 = cy - bondLen * Math.sin(ang);
            const lx = cx + (bondLen + 14) * Math.cos(ang), ly = cy - (bondLen + 14) * Math.sin(ang) + 4;
            backPts.push([lx, ly]);
            const lbl = String(back[k] || 'H');
            const fill = (lbl.includes('O') || lbl.includes('F')) ? 'var(--chem-o)' : 'var(--chem-fg)';
            parts.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--chem-fg)" stroke-width="1.9" stroke-linecap="round"/>`
                + `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="${fill}">${esc(lbl)}</text>`);
        }
        const frontPts = [];
        for (let k = 0; k < 3; k++) {
            const ang = (90 + k * 120) * Math.PI / 180;
            const x2 = cx + bondLen * Math.cos(ang), y2 = cy - bondLen * Math.sin(ang);
            const lx = cx + (bondLen + 14) * Math.cos(ang), ly = cy - (bondLen + 14) * Math.sin(ang) + 4;
            frontPts.push([lx, ly]);
            const lbl = String(front[k] || 'H');
            const fill = (lbl.includes('O') || lbl.includes('F')) ? 'var(--chem-o)' : 'var(--chem-fg)';
            parts.push(`<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--chem-fg)" stroke-width="2.1" stroke-linecap="round"/>`
                + `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="${fill}">${esc(lbl)}</text>`);
        }
        parts.push(`<circle cx="${cx}" cy="${cy}" r="2.4" fill="var(--chem-fg)"/>`);
        if (p.hbond && frontPts[0] && backPts[0]) {
            parts.push(`<line x1="${(frontPts[0][0] + 8).toFixed(1)}" y1="${(frontPts[0][1] - 2).toFixed(1)}" x2="${(backPts[0][0] - 8).toFixed(1)}" y2="${(backPts[0][1] - 2).toFixed(1)}" stroke="var(--chem-accent)" stroke-width="1.7" stroke-dasharray="3,3"/>`);
        }
        if (p.title) {
            parts.push(`<text x="${cx}" y="${h - 6}" text-anchor="middle" font-size="10.5" fill="var(--chem-muted)">${esc(p.title)}</text>`);
        }
    });
    parts.push('</svg>');
    return parts.join('');
}

function renderFischerSvg(spec) {
    const mols = Array.isArray(spec.molecules) && spec.molecules.length ? spec.molecules : [spec];
    const maxRows = Math.max(1, ...mols.map(m => (Array.isArray(m.rows) ? m.rows.length : 1)));
    const colW = 148, w = mols.length * colW + 16, rowH = 32, topY = 30;
    const h = topY + rowH * maxRows + 58;
    const parts = [`<svg class="fc-chem-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Fischer projection">`];

    mols.forEach((m, idx) => {
        const cx = 8 + idx * colW + colW / 2;
        const rows = Array.isArray(m.rows) && m.rows.length ? m.rows : [['H', 'OH']];
        const yStart = topY + 6;
        const yEnd = yStart + rowH * rows.length + 10;
        parts.push(`<line x1="${cx}" y1="${yStart}" x2="${cx}" y2="${yEnd}" stroke="var(--chem-fg)" stroke-width="2" stroke-linecap="round"/>`);
        parts.push(`<text x="${cx}" y="${yStart - 7}" text-anchor="middle" font-size="11.5" font-weight="600" fill="var(--chem-fg)">${esc(m.top || 'CHO')}</text>`);
        parts.push(`<text x="${cx}" y="${yEnd + 14}" text-anchor="middle" font-size="11.5" font-weight="600" fill="var(--chem-fg)">${esc(m.bottom || 'CH₂OH')}</text>`);
        rows.forEach((pair, rI) => {
            const ry = yStart + 17 + rI * rowH;
            const lg = String((Array.isArray(pair) ? pair[0] : 'H') || '');
            const rg = String((Array.isArray(pair) ? pair[1] : 'OH') || '');
            parts.push(`<line x1="${cx - 32}" y1="${ry}" x2="${cx + 32}" y2="${ry}" stroke="var(--chem-fg)" stroke-width="2" stroke-linecap="round"/>`);
            parts.push(`<text x="${cx - 38}" y="${ry + 4}" text-anchor="end" font-size="11" font-weight="600" fill="${lg.includes('OH') ? 'var(--chem-o)' : 'var(--chem-fg)'}">${esc(lg)}</text>`);
            parts.push(`<text x="${cx + 38}" y="${ry + 4}" text-anchor="start" font-size="11" font-weight="600" fill="${rg.includes('OH') ? 'var(--chem-o)' : 'var(--chem-fg)'}">${esc(rg)}</text>`);
        });
        if (m.mirror_plane && rows.length >= 2) {
            const my = (yStart + yEnd) / 2;
            parts.push(`<line x1="${cx - 54}" y1="${my}" x2="${cx + 54}" y2="${my}" stroke="var(--chem-accent)" stroke-width="1.5" stroke-dasharray="5,3"/>`
                + `<text x="${cx + 57}" y="${my + 3}" font-size="10" font-weight="600" fill="var(--chem-accent)">σ</text>`);
        }
        if (m.title) {
            parts.push(`<text x="${cx}" y="${h - 6}" text-anchor="middle" font-size="10.5" fill="var(--chem-muted)">${esc(m.title)}</text>`);
        }
    });
    parts.push('</svg>');
    return parts.join('');
}

function renderEnergyProfileSvg(spec) {
    const mode = spec.mode || '2step';
    const w = 340, h = 176;
    const parts = [
        `<svg class="fc-chem-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Energy profile">`,
        '<line x1="32" y1="148" x2="324" y2="148" stroke="var(--chem-muted)" stroke-width="1.4" stroke-linecap="round"/>',
        '<line x1="32" y1="148" x2="32" y2="16" stroke="var(--chem-muted)" stroke-width="1.4" stroke-linecap="round"/>',
        '<text x="178" y="167" text-anchor="middle" font-size="10" fill="var(--chem-muted)">Reaction Coordinate →</text>',
        '<text x="15" y="82" text-anchor="middle" font-size="10" fill="var(--chem-muted)" transform="rotate(-90 15 82)">Energy (G)</text>',
    ];
    if (mode === '1step') {
        parts.push(
            '<path d="M 48,100 C 104,100 130,34 174,34 C 218,34 240,122 302,122" fill="none" stroke="var(--chem-accent)" stroke-width="2.4" stroke-linecap="round"/>'
            + `<text x="56" y="92" font-size="10" font-weight="600" fill="var(--chem-fg)">${esc(spec.r_label || 'R-X + Nu⁻')}</text>`
            + `<text x="174" y="23" text-anchor="middle" font-size="10" font-weight="600" fill="var(--chem-accent)">${esc(spec.ts_label || 'TS')}</text>`
            + `<text x="276" y="114" text-anchor="middle" font-size="10" font-weight="600" fill="var(--chem-fg)">${esc(spec.p_label || 'R-Nu + X⁻')}</text>`
        );
    } else if (mode === 'kcp_tcp') {
        parts.push(
            '<path d="M 44,90 C 70,90 84,66 106,66" fill="none" stroke="var(--chem-fg)" stroke-width="2.2" stroke-linecap="round"/>'
            + '<path d="M 106,66 C 130,66 144,48 164,48 C 184,48 196,94 228,94" fill="none" stroke="var(--chem-n)" stroke-width="2.2" stroke-dasharray="5,3" stroke-linecap="round"/>'
            + '<path d="M 106,66 C 130,66 144,22 166,22 C 188,22 200,126 228,126" fill="none" stroke="var(--chem-accent)" stroke-width="2.4" stroke-linecap="round"/>'
            + '<circle cx="228" cy="94" r="3" fill="var(--chem-n)"/><circle cx="228" cy="126" r="3" fill="var(--chem-accent)"/>'
            + `<text x="236" y="97" font-size="10" font-weight="600" fill="var(--chem-n)">${esc(spec.kcp_label || 'KCP')}</text>`
            + `<text x="236" y="129" font-size="10" font-weight="600" fill="var(--chem-accent)">${esc(spec.tcp_label || 'TCP')}</text>`
        );
    } else {
        parts.push(
            '<path d="M 46,108 C 78,108 94,32 126,32 C 152,32 164,82 182,82 C 202,82 214,54 236,54 C 260,54 270,124 308,124" fill="none" stroke="var(--chem-accent)" stroke-width="2.4" stroke-linecap="round"/>'
            + '<circle cx="182" cy="82" r="3.4" fill="var(--chem-o)"/>'
            + `<text x="126" y="22" text-anchor="middle" font-size="10" font-weight="600" fill="var(--chem-accent)">${esc(spec.ts1_label || 'TS₁ (RDS)')}</text>`
            + `<text x="182" y="100" text-anchor="middle" font-size="9.5" font-weight="600" fill="var(--chem-o)">${esc(spec.int_label || 'Intermediate')}</text>`
            + `<text x="238" y="44" text-anchor="middle" font-size="10" font-weight="600" fill="var(--chem-fg)">${esc(spec.ts2_label || 'TS₂')}</text>`
        );
    }
    parts.push('</svg>');
    return parts.join('');
}

function renderHBondCompareSvg(spec) {
    return `<svg class="fc-chem-svg" viewBox="0 0 320 116" role="img" aria-label="H-bonding comparison">`
        + `<rect x="6" y="8" width="146" height="100" rx="12" fill="rgba(126,196,155,0.1)" stroke="var(--chem-accent)" stroke-width="1.2"/>`
        + `<text x="79" y="27" text-anchor="middle" font-size="10" font-weight="600" fill="var(--chem-fg)">${esc(spec.left_title || 'Intramolecular')}</text>`
        + `<circle cx="79" cy="57" r="17" fill="none" stroke="var(--chem-fg)" stroke-width="1.7"/>`
        + `<path d="M 91,44 Q 111,38 111,57 Q 111,70 94,66" fill="none" stroke="var(--chem-o)" stroke-width="1.7" stroke-dasharray="3,2"/>`
        + `<text x="120" y="60" font-size="9" font-weight="600" fill="var(--chem-o)">H···O</text>`
        + `<text x="79" y="96" text-anchor="middle" font-size="9" fill="var(--chem-muted)">${esc(spec.left_sub || '')}</text>`
        + `<rect x="168" y="8" width="146" height="100" rx="12" fill="rgba(255,255,255,0.03)" stroke="var(--chem-muted)" stroke-width="1.2" stroke-dasharray="4,3"/>`
        + `<text x="241" y="27" text-anchor="middle" font-size="10" font-weight="600" fill="var(--chem-fg)">${esc(spec.right_title || 'Intermolecular')}</text>`
        + `<circle cx="204" cy="57" r="13" fill="none" stroke="var(--chem-fg)" stroke-width="1.7"/>`
        + `<line x1="219" y1="57" x2="261" y2="57" stroke="var(--chem-n)" stroke-width="1.8" stroke-dasharray="4,3"/>`
        + `<text x="240" y="51" text-anchor="middle" font-size="9" font-weight="600" fill="var(--chem-n)">H···O</text>`
        + `<circle cx="276" cy="57" r="13" fill="none" stroke="var(--chem-fg)" stroke-width="1.7"/>`
        + `<text x="241" y="96" text-anchor="middle" font-size="9" fill="var(--chem-muted)">${esc(spec.right_sub || '')}</text>`
        + `</svg>`;
}

function renderBadgeGridSvg(items) {
    if (!Array.isArray(items) || !items.length) return '';
    return `<div class="fc-chem-badges">${items.map(it => `
        <div class="fc-chem-badge-row">
            <span class="fc-chem-swatch" style="background:${esc(it.color || '#7ec49b')}"></span>
            <strong class="fc-chem-badge-k">${esc(it.label || '')}</strong>
            <span class="fc-chem-badge-v">${esc(it.value || '')}</span>
        </div>
    `).join('')}</div>`;
}
