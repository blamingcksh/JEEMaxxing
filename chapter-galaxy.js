/**
 * chapter-galaxy.js — 3D Obsidian Horological Chapter Observatory for #practice-chapters-view.
 *
 * Dual-lens Three.js r160 spatial architecture + zero-WebGL 2.5D Canvas fallback:
 *   - Default lens: Constellations (syllabus unit strata hovering above the Astrolabe Deck)
 *   - Secondary lens: Urgency Orrery (stepped concentric armillary rings by priority/health)
 *   - Exponentially damped morph between lenses + spherical 3D orbit camera
 *   - Procedural faceted crystal spires (InstancedMesh), orbiting error moons, MST light pulses
 *   - Collision-resolved mono telemetry labels with zero idle DOM churn
 *   - Interruptible radial warp transition into/out of #practice-question-list-view
 *
 * Node-safe: pure layout & collision exports work in Node tests with zero DOM globals.
 */

import { resolveChapterWeight } from './chapter-weights.js';

// ── Storage Keys & Constants ────────────────────────────────────────────────
const VIEW_STORAGE_KEY = 'jeemax_chapters_view';
const LENS_STORAGE_KEY = 'jeemax_chapters_lens';
const WORLD_RADIUS = 400;
const WORLD_TO_3D = 125;
const DECK_Y = -0.58;
const FOV_DEG = 42;

const ABBREV_MAP = {
    'rotational mechanics': 'Rotational M.',
    'rotational motion': 'Rotational M.',
    'electrostatics': 'Electrostatics',
    'current electricity': 'Current Elec.',
    'electromagnetic induction': 'EMI',
    'alternating current': 'Alt. Current',
    'magnetic effects of current': 'Magnetic Eff.',
    'geometrical optics': 'Ray Optics',
    'wave optics': 'Wave Optics',
    'modern physics': 'Modern Phy.',
    'dual nature of matter and radiation': 'Dual Nature',
    'atoms and nuclei': 'Atoms & Nuclei',
    'kinetic theory of gases': 'KTG',
    'work power and energy': 'Work & Energy',
    'laws of motion': 'Laws of Motion',
    'mechanical properties of solids': 'Solids',
    'mechanical properties of fluids': 'Fluids',
    'thermal properties of matter': 'Thermal Prop.',
    'units and dimensions': 'Units & Dim.',
    'experimental physics': 'Exp. Physics',
    'communication systems': 'Comm. Sys.',
    'general organic chemistry': 'GOC',
    'coordination compounds': 'Coordination',
    'chemical bonding': 'Chem. Bonding',
    'd and f block': 'd & f Block',
    'qualitative analysis': 'Salt Analysis',
    'chemical equilibrium': 'Chem. Equil.',
    'ionic equilibrium': 'Ionic Equil.',
    'electrochemistry': 'Electrochem.',
    'chemical kinetics': 'Chem. Kinetics',
    'haloalkanes and haloarenes': 'Haloalkanes',
    'alcohols phenols and ethers': 'Alcohols/Eth.',
    'aldehydes and ketones': 'Aldehydes',
    'carboxylic acids': 'Carboxylic',
    'chemistry in everyday life': 'Everyday Chem.',
    'classification of elements': 'Periodicity',
    'environmental chemistry': 'Env. Chem.',
    'reaction mechanism': 'Rxn Mech.',
    'definite integration': 'Definite Int.',
    'definite integrals': 'Definite Int.',
    'indefinite integration': 'Indef. Int.',
    'vectors and 3d': 'Vectors & 3D',
    'three dimensional geometry': '3D Geometry',
    'matrices and determinants': 'Matrices/Det.',
    'permutations and combinations': 'P & C',
    'quadratic equations': 'Quadratics',
    'sequences and series': 'Seq. & Series',
    'conic sections': 'Conics',
    'limits continuity and differentiability': 'Limits & Cont.',
    'application of derivatives': 'AOD',
    'inverse trigonometric functions': 'Inverse Trig',
    'trigonometric ratios and identities': 'Trig Ratios',
    'trigonometric equations': 'Trig Eq.',
    'solution of triangles': 'Sol. Triangles',
    'mathematical reasoning': 'Math Reason.',
    'sets relations and functions': 'Sets & Rel.',
    'differential equations': 'Diff. Eq.',
    'area under curves': 'Area Curves',
    'heights and distances': 'Heights/Dist.',
};

const UNIT_DEFS = {
    physics: [
        { id: 'mechanics', label: 'Mechanics', order: 0, re: /\b(kinematics|laws of motion|nlm|friction|work|power|energy|rotat|torque|inertia|angular|gravitation|solid|elastic|fluid|hydro|bernoulli|surface tension|viscosity|unit|dimension|error|measurement|vector|experimental|center of mass|centre of mass|collision|momentum|circular)/ },
        { id: 'electrodynamics', label: 'Electrodynamics', order: 1, re: /\b(electrostat|gauss|capacit|current|circuit|kirchhoff|ohm|magnet|magnetostat|biot|ampere|emi|electromagnetic induction|faraday|lenz|alternating current|\bac\b|lcr|transformer)/ },
        { id: 'optics', label: 'Optics', order: 2, re: /\b(optic|ray|lens|mirror|refract|reflect|prism|wave optics|interference|ydse|diffract|polariz)/ },
        { id: 'thermal', label: 'Thermal', order: 3, re: /\b(thermo|heat|calorimet|ktg|kinetic theory|gas|thermal|expansion|conduction|radiation|carnot|entropy)/ },
        { id: 'waves', label: 'Waves & SHM', order: 4, re: /\b(oscillat|shm|simple harmonic|pendulum|wave|sound|doppler|standing wave|organ pipe)/ },
        { id: 'modern', label: 'Modern', order: 5, re: /\b(modern|dual nature|photoelectric|de broglie|atom|bohr|nucle|radioactiv|semiconductor|diode|transistor|logic gate|communication|x ray)/ },
    ],
    chemistry: [
        { id: 'physical', label: 'Physical', order: 0, re: /\b(mole|stoich|atomic structure|quantum|thermo|thermochem|equilib|ionic|ph\b|buffer|electrochem|nernst|kinetics|arrhenius|solution|colligative|solid state|redox|gaseous|ideal gas|real gas|surface|adsorption|nuclear chem)/ },
        { id: 'organic', label: 'Organic', order: 1, re: /\b(goc|general organic|organic|isomer|stereo|chiral|reaction mech|hydrocarbon|alkane|alkene|alkyne|aromatic|benzene|haloalkane|haloarene|alcohol|phenol|ether|aldehyde|ketone|carboxylic|amine|diazonium|biomolec|polymer|everyday|iupac)/ },
        { id: 'inorganic', label: 'Inorganic', order: 2, re: /\b(periodic|classification|bonding|vsepr|mot\b|hydrogen|s block|p block|d and f|d f block|f block|transition|coordinat|ligand|cft|metallurg|qualitative|salt analysis|environment)/ },
    ],
    maths: [
        { id: 'calculus', label: 'Calculus', order: 0, re: /\b(function|limit|continuit|differentiab|differentiat|derivativ|aod|monoton|maxima|minima|tangent|integrat|definite|indefinite|area under|auc|differential eq)/ },
        { id: 'algebra', label: 'Algebra', order: 1, re: /\b(quadratic|theory of eq|complex|argand|sequence|series|progression|ap\b|gp\b|permutat|combinat|pnc|binomial|probabilit|bayes|matri|determinant|sets|relation|statistic|variance|reasoning|logarithm|inequalit)/ },
        { id: 'coordinate', label: 'Coordinate', order: 2, re: /\b(straight line|pair of lines|circle|conic|parabol|ellips|hyperbol|coordinate|locus)/ },
        { id: 'vectors3d', label: 'Vectors & 3D', order: 3, re: /\b(vector|3d|three dimension|direction cosin|plane|skew line)/ },
        { id: 'trigonometry', label: 'Trigonometry', order: 4, re: /\b(trig|triangle|heights and dist|sine rule|cosine rule)/ },
    ],
};

// ── Pure Helpers (exported for Node tests) ──────────────────────────────────

function _escHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _normText(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function _normSubj(s) {
    const k = String(s || '').toLowerCase().trim();
    if (k === 'math' || k === 'mathematics') return 'maths';
    if (k === 'chem') return 'chemistry';
    if (k === 'phys') return 'physics';
    return k || 'physics';
}

function _hashStr(s) {
    let h = 2166136261 >>> 0;
    const str = String(s || '');
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function _lerp(a, b, t) {
    return a + (b - a) * t;
}

function _clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Deterministic unit classification for a chapter within a subject.
 */
export function classifyChapterUnit(subject, chapterName, isMock = false, weightMaps = null) {
    if (isMock) return { id: 'mocks', label: 'Transits', order: 99 };
    const subj = _normSubj(subject);
    const defs = UNIT_DEFS[subj] || [];
    const rawNorm = _normText(chapterName);
    let resolvedMatched = '';
    try {
        const res = resolveChapterWeight(chapterName, weightMaps || undefined);
        if (res && res.matched) resolvedMatched = _normText(res.matched);
    } catch (_) {}
    const probe = `${rawNorm} ${resolvedMatched}`.trim();
    for (const d of defs) {
        if (d.re.test(probe)) {
            return { id: d.id, label: d.label, order: d.order };
        }
    }
    return { id: 'uncharted', label: 'Uncharted', order: 50 };
}

/**
 * JEE-friendly concise chapter name abbreviator for dense viewports.
 */
export function abbreviateChapterName(name, maxLen = 14) {
    const raw = String(name || '').trim();
    if (!raw) return '';
    if (raw.length <= maxLen) return raw;
    const nk = _normText(raw);
    if (ABBREV_MAP[nk]) return ABBREV_MAP[nk];

    const compact = raw
        .replace(/\b(and|of|the|in|for|with|to)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (compact.length <= maxLen) return compact;
    return compact.slice(0, Math.max(4, maxLen - 1)).trimEnd() + '…';
}

/**
 * Apple WWDC momentum projection: where a flick will come to rest.
 */
export function projectMomentum(velocityPxPerSec, decelerationRate = 0.992) {
    const d = Math.max(0.9, Math.min(0.999, Number(decelerationRate) || 0.992));
    return (Number(velocityPxPerSec || 0) / 1000) * d / (1 - d);
}

/**
 * Apple-style rubber-band damping past soft bounds.
 */
export function rubberband(overshoot, dimension, constant = 0.55) {
    const dim = Math.max(1, Math.abs(dimension || 1));
    return (overshoot * dim * constant) / (dim + constant * Math.abs(overshoot));
}

function _buildSectorMST(nodes) {
    const n = nodes.length;
    if (n <= 1) return [];
    const edges = [];
    const inTree = new Array(n).fill(false);
    const edgeSet = new Set();
    inTree[0] = true;

    for (let step = 0; step < n - 1; step++) {
        let bestU = -1, bestV = -1, bestD = Infinity;
        for (let i = 0; i < n; i++) {
            if (!inTree[i]) continue;
            for (let j = 0; j < n; j++) {
                if (inTree[j]) continue;
                const dx = nodes[i].x - nodes[j].x;
                const dy = nodes[i].y - nodes[j].y;
                const d = dx * dx + dy * dy;
                if (d < bestD) {
                    bestD = d;
                    bestU = i;
                    bestV = j;
                }
            }
        }
        if (bestU >= 0 && bestV >= 0) {
            inTree[bestV] = true;
            const a = Math.min(bestU, bestV);
            const b = Math.max(bestU, bestV);
            edgeSet.add(`${a}:${b}`);
            edges.push({ from: nodes[bestU].key, to: nodes[bestV].key, unitId: nodes[bestU].unitId });
        }
    }

    if (n >= 4) {
        let bestU = -1, bestV = -1, bestD = Infinity;
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                if (edgeSet.has(`${i}:${j}`)) continue;
                const dx = nodes[i].x - nodes[j].x;
                const dy = nodes[i].y - nodes[j].y;
                const d = Math.hypot(dx, dy);
                if (d < bestD && d < 240) {
                    bestD = d;
                    bestU = i;
                    bestV = j;
                }
            }
        }
        if (bestU >= 0) {
            edges.push({ from: nodes[bestU].key, to: nodes[bestV].key, unitId: nodes[bestU].unitId, chord: true });
        }
    }
    return edges;
}

/**
 * Pure deterministic layout for the Constellations lens.
 */
export function computeConstellationLayout(chapters, subject, opts = {}) {
    const aspect = Number.isFinite(opts.aspect) ? Math.max(0.75, Math.min(1.45, opts.aspect)) : 1.18;
    const R = opts.radius || WORLD_RADIUS;
    const list = Array.isArray(chapters) ? chapters : [];
    const positions = new Map();
    const edges = [];
    const sectors = [];

    if (!list.length) return { positions, edges, sectors, bounds: { rx: R * aspect, ry: R }, aspect };

    const groups = new Map();
    const mocks = [];

    for (const ch of list) {
        const key = String(ch.key || ch.name || '').trim().toLowerCase();
        const unit = ch.unit || classifyChapterUnit(subject, ch.name, !!ch.isMock, ch.weightMaps);
        if (unit.id === 'mocks') {
            mocks.push({ ch, key, unit });
        } else {
            if (!groups.has(unit.id)) {
                groups.set(unit.id, { id: unit.id, label: unit.label, order: unit.order, items: [] });
            }
            groups.get(unit.id).items.push({ ch, key, unit });
        }
    }

    const activeGroups = Array.from(groups.values()).sort((a, b) => a.order - b.order);
    const totalWeightSpan = activeGroups.reduce((acc, g) => acc + Math.max(1.45, Math.sqrt(g.items.length)), 0) || 1;

    let angleCursor = -Math.PI * 0.78;
    const allNodes = [];
    const sectorMeta = new Map();

    for (const g of activeGroups) {
        const span = (Math.max(1.45, Math.sqrt(g.items.length)) / totalWeightSpan) * Math.PI * 2;
        const pad = Math.min(0.14, span * 0.12);
        const aStart = angleCursor + pad;
        const aEnd = angleCursor + span - pad;
        const aMid = (angleCursor + angleCursor + span) * 0.5;
        angleCursor += span;

        g.items.sort((a, b) => {
            const dw = (b.ch.weight || 0.5) - (a.ch.weight || 0.5);
            if (Math.abs(dw) > 0.01) return dw;
            return String(a.ch.name).localeCompare(String(b.ch.name));
        });

        const n = g.items.length;
        const placed = [];
        for (let i = 0; i < n; i++) {
            const item = g.items[i];
            const t = n === 1 ? 0.5 : i / (n - 1);
            const radialNorm = n === 1 ? 0.54 : (0.30 + 0.56 * Math.sqrt((i + 0.45) / (n + 0.2)));
            const angleJitter = n === 1 ? 0 : (((i * 0.61803398875) % 1) - 0.5) * 0.85 + (t - 0.5) * 0.25;
            const ang = aMid + Math.max(-0.46, Math.min(0.46, angleJitter)) * Math.max(0.28, aEnd - aStart);
            const r = radialNorm * R * 0.90;
            const node = {
                key: item.key,
                x: Math.cos(ang) * r * aspect,
                y: Math.sin(ang) * r,
                unitId: g.id,
                unitLabel: g.label,
                angMin: aStart,
                angMax: aEnd,
                aMid,
            };
            placed.push(node);
            allNodes.push(node);
        }
        sectorMeta.set(g.id, { id: g.id, label: g.label, order: g.order, nodes: placed, aMid, span });
    }

    const minDist = list.length >= 24 ? 94 : 102;
    const minDistSq = minDist * minDist;
    const maxRx = R * 0.93 * aspect;
    const maxRy = R * 0.93;
    const minR = R * 0.17;

    for (let iter = 0; iter < 24; iter++) {
        for (let i = 0; i < allNodes.length; i++) {
            for (let j = i + 1; j < allNodes.length; j++) {
                const a = allNodes[i];
                const b = allNodes[j];
                let dx = b.x - a.x;
                let dy = b.y - a.y;
                let d2 = dx * dx + dy * dy;
                if (d2 < 0.01) {
                    const h = (_hashStr(a.key + b.key) % 360) * (Math.PI / 180);
                    dx = Math.cos(h);
                    dy = Math.sin(h);
                    d2 = 1;
                }
                const targetSq = a.unitId === b.unitId ? minDistSq : minDistSq * 1.18;
                if (d2 < targetSq) {
                    const d = Math.sqrt(d2);
                    const target = Math.sqrt(targetSq);
                    const push = ((target - d) / d) * 0.42;
                    a.x -= dx * push;
                    a.y -= dy * push;
                    b.x += dx * push;
                    b.y += dy * push;
                }
            }
        }
        for (const node of allNodes) {
            const nx = node.x / maxRx;
            const ny = node.y / maxRy;
            const ell = Math.hypot(nx, ny);
            if (ell > 1) {
                node.x /= ell;
                node.y /= ell;
            }
            const centerD = Math.hypot(node.x, node.y);
            if (centerD < minR && centerD > 0.001) {
                node.x = (node.x / centerD) * minR;
                node.y = (node.y / centerD) * minR;
            }
        }
    }

    for (const g of activeGroups) {
        const meta = sectorMeta.get(g.id);
        const nodes = meta.nodes;
        const sectorEdges = _buildSectorMST(nodes);
        edges.push(...sectorEdges);

        let sx = 0, sy = 0;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const nd of nodes) {
            sx += nd.x;
            sy += nd.y;
            if (nd.x < minX) minX = nd.x;
            if (nd.x > maxX) maxX = nd.x;
            if (nd.y < minY) minY = nd.y;
            if (nd.y > maxY) maxY = nd.y;
            positions.set(nd.key, {
                x: nd.x,
                y: nd.y,
                unitId: nd.unitId,
                unitLabel: nd.unitLabel,
                orbitRadius: Math.hypot(nd.x / aspect, nd.y),
            });
        }
        const cx = sx / Math.max(1, nodes.length);
        const cy = sy / Math.max(1, nodes.length);
        let maxRad = 70;
        for (const nd of nodes) {
            maxRad = Math.max(maxRad, Math.hypot(nd.x - cx, nd.y - cy) + 46);
        }
        let hx = (minX + maxX) * 0.5;
        let hy = minY - 38;
        for (let step = 0; step < 6; step++) {
            let crowded = false;
            for (const other of allNodes) {
                if (Math.hypot(other.x - hx, other.y - hy) < 54) {
                    crowded = true;
                    break;
                }
            }
            if (!crowded) break;
            hx += Math.cos(meta.aMid) * 16;
            hy -= 14;
        }
        sectors.push({
            id: g.id,
            label: g.label,
            order: g.order,
            cx,
            cy,
            hx,
            hy,
            radius: maxRad,
            count: nodes.length,
            angle: meta.aMid,
        });
    }

    if (mocks.length) {
        mocks.sort((a, b) => String(a.ch.name).localeCompare(String(b.ch.name)));
        const mCount = mocks.length;
        const arcCenter = Math.PI * 0.25;
        const arcSpan = Math.min(Math.PI * 0.46, Math.max(0.28, (mCount - 1) * 0.16));
        const rMock = R * 1.01;
        let mxSum = 0, mySum = 0;
        let mMinY = Infinity;
        const mockNodes = [];
        for (let i = 0; i < mCount; i++) {
            const ang = mCount === 1 ? arcCenter : arcCenter - arcSpan * 0.5 + (i / (mCount - 1)) * arcSpan;
            const x = Math.cos(ang) * rMock * aspect;
            const y = Math.sin(ang) * rMock;
            const item = mocks[i];
            positions.set(item.key, {
                x, y,
                unitId: 'mocks',
                unitLabel: 'Transits',
                orbitRadius: rMock,
            });
            mockNodes.push({ key: item.key, x, y, unitId: 'mocks' });
            mxSum += x;
            mySum += y;
            if (y < mMinY) mMinY = y;
        }
        if (mockNodes.length > 1) {
            for (let i = 0; i < mockNodes.length - 1; i++) {
                edges.push({ from: mockNodes[i].key, to: mockNodes[i + 1].key, unitId: 'mocks', transit: true });
            }
        }
        sectors.push({
            id: 'mocks',
            label: 'Transits',
            order: 99,
            cx: mxSum / mCount,
            cy: mySum / mCount,
            hx: mxSum / mCount,
            hy: mMinY - 28,
            radius: Math.max(80, arcSpan * rMock * 0.55 + 45),
            count: mCount,
            angle: arcCenter,
        });
    }

    return { positions, edges, sectors, bounds: { rx: R * 1.06 * aspect, ry: R * 1.06 }, aspect };
}

/**
 * Pure deterministic layout for the Urgency Orrery lens.
 * Inner ring = highest urgency (critical health / low coverage / high weight).
 */
export function computeOrreryLayout(chapters, subject, opts = {}) {
    const aspect = Number.isFinite(opts.aspect) ? Math.max(0.75, Math.min(1.45, opts.aspect)) : 1.12;
    const list = Array.isArray(chapters) ? chapters : [];
    const positions = new Map();
    const mocks = [];
    const regular = [];

    for (const ch of list) {
        const key = String(ch.key || ch.name || '').trim().toLowerCase();
        const unit = ch.unit || classifyChapterUnit(subject, ch.name, !!ch.isMock, ch.weightMaps);
        if (unit.id === 'mocks') {
            mocks.push({ ch, key, unit });
        } else {
            const health = Number.isFinite(ch.health) ? ch.health : 50;
            const doneFrac = Number.isFinite(ch.doneFrac) ? ch.doneFrac : 0;
            const weight = Number.isFinite(ch.weight) ? ch.weight : 0.5;
            const qCount = ch.qCount || 0;
            const dueBoost = Math.min(0.18, (ch.dueErrors || 0) * 0.045);
            const urgency = (1 - health / 100) * 0.52 + (1 - doneFrac) * 0.24 + Math.min(1, weight) * 0.24 + dueBoost + (qCount > 0 ? 0.05 : -0.15);
            regular.push({ ch, key, unit, urgency, health });
        }
    }

    regular.sort((a, b) => {
        if (Math.abs(b.urgency - a.urgency) > 0.001) return b.urgency - a.urgency;
        return String(a.ch.name).localeCompare(String(b.ch.name));
    });

    const ring1 = [];
    const ring2 = [];
    const ring3 = [];
    const total = regular.length;
    const r1Target = Math.min(9, Math.max(2, Math.round(total * 0.28)));
    const r2Target = Math.min(11, Math.max(3, Math.round(total * 0.38)));

    for (let i = 0; i < total; i++) {
        const item = regular[i];
        if (ring1.length < r1Target && (item.health < 55 || i < Math.ceil(total * 0.24))) {
            ring1.push(item);
        } else if (ring2.length < r2Target && item.health < 80) {
            ring2.push(item);
        } else {
            ring3.push(item);
        }
    }

    while (ring3.length > 12 && ring2.length < 11) {
        ring2.push(ring3.shift());
    }

    const ringDefs = [
        { id: 'priority', label: 'I · PRIORITY', radius: 152, items: ring1, phase: -Math.PI * 0.5, dashed: false },
        { id: 'active',   label: 'II · ACTIVE',  radius: 262, items: ring2, phase: -Math.PI * 0.35, dashed: false },
        { id: 'stable',   label: 'III · STABLE', radius: 372, items: ring3, phase: -Math.PI * 0.20, dashed: false },
    ];
    if (mocks.length) {
        ringDefs.push({ id: 'transits', label: 'TRANSITS', radius: 432, items: mocks, phase: Math.PI * 0.12, dashed: true });
    }

    const rings = [];
    for (const def of ringDefs) {
        rings.push({ id: def.id, label: def.label, radius: def.radius, dashed: def.dashed, aspect });
        const count = def.items.length;
        if (!count) continue;
        const twin = count > 10;
        for (let i = 0; i < count; i++) {
            const item = def.items[i];
            const ang = def.phase + (i / count) * Math.PI * 2;
            const r = twin ? def.radius + (i % 2 === 0 ? -18 : 18) : def.radius;
            positions.set(item.key, {
                x: Math.cos(ang) * r * aspect,
                y: Math.sin(ang) * r,
                unitId: item.unit.id,
                unitLabel: item.unit.label,
                ringId: def.id,
                orbitRadius: r,
            });
        }
    }

    const maxR = mocks.length ? 448 : 395;
    return { positions, edges: [], sectors: [], rings, bounds: { rx: maxR * aspect, ry: maxR }, aspect };
}

/**
 * Pure deterministic 3D Observatory coordinates for Constellations & Stepped Orrery Armillary.
 * Maps 2D layout world coords into 3D space (125 world units = 1.0 Three.js unit).
 */
export function computeChapter3DLayouts(nodes, subject, constLayout, orreryLayout) {
    const list = Array.isArray(nodes) ? nodes : [];
    const ringYMap = {
        priority: 0.34,
        active: 0.02,
        stable: -0.26,
        transits: -0.44,
    };

    const sectorOrderList = (constLayout && Array.isArray(constLayout.sectors))
        ? constLayout.sectors.filter(s => s.id !== 'mocks').map(s => s.id)
        : [];
    const sectorCount = Math.max(1, sectorOrderList.length);
    const sectorYById = new Map();
    for (let i = 0; i < sectorOrderList.length; i++) {
        const frac = sectorCount === 1 ? 0.5 : i / (sectorCount - 1);
        sectorYById.set(sectorOrderList[i], _lerp(-0.14, 0.20, frac));
    }

    const nodes3D = [];
    const byKey = new Map();
    let maxRx3 = (constLayout && constLayout.bounds ? constLayout.bounds.rx : WORLD_RADIUS) / WORLD_TO_3D;
    let maxRz3 = (constLayout && constLayout.bounds ? constLayout.bounds.ry : WORLD_RADIUS) / WORLD_TO_3D;

    for (let i = 0; i < list.length; i++) {
        const raw = list[i];
        const key = String(raw.key || raw.name || '').trim().toLowerCase();
        if (!key) continue;

        const cp = (constLayout && constLayout.positions && constLayout.positions.get(key))
            || (raw.cx !== undefined ? { x: raw.cx, y: raw.cy } : { x: 0, y: 0 });
        const op = (orreryLayout && orreryLayout.positions && orreryLayout.positions.get(key))
            || (raw.ox !== undefined ? { x: raw.ox, y: raw.oy, ringId: raw.ringId } : { x: cp.x, y: cp.y, ringId: 'active' });

        const unit = raw.unit || classifyChapterUnit(subject, raw.name, !!raw.isMock, raw.weightMaps);
        const health = Number.isFinite(raw.health) ? raw.health : 50;
        const qCount = Number.isFinite(raw.qCount) ? raw.qCount : 0;
        const weight = Number.isFinite(raw.weight) ? raw.weight : 0.5;
        const phase = Number.isFinite(raw.phase) ? raw.phase : ((_hashStr(`${subject}::${key}`) % 6283) / 1000);

        const constBaseY = unit.id === 'mocks'
            ? DECK_Y + 0.18
            : (sectorYById.get(unit.id) ?? 0.0) + _clamp((health - 50) / 100, -0.35, 0.35) * 0.36 + Math.sin(phase) * 0.06;
        const cy3 = unit.id === 'mocks' ? constBaseY : _clamp(constBaseY, -0.36, 0.44);
        const cx3 = (cp.x || 0) / WORLD_TO_3D;
        const cz3 = (cp.y || 0) / WORLD_TO_3D;

        const ringId = op.ringId || (unit.id === 'mocks' ? 'transits' : 'active');
        const oy3 = ringYMap[ringId] ?? 0.0;
        const ox3 = (op.x || 0) / WORLD_TO_3D;
        const oz3 = (op.y || 0) / WORLD_TO_3D;

        const spireH = _clamp(
            0.22 + (Math.log1p(Math.max(0, qCount)) / Math.log1p(28)) * 0.52 + _clamp(weight, 0.2, 1.2) * 0.20,
            0.24,
            1.02
        );

        maxRx3 = Math.max(maxRx3, Math.abs(cx3) + 0.35, Math.abs(ox3) + 0.35);
        maxRz3 = Math.max(maxRz3, Math.abs(cz3) + 0.35, Math.abs(oz3) + 0.35);

        const entry = {
            index: nodes3D.length,
            key,
            unitId: unit.id,
            ringId,
            constPos: [cx3, cy3, cz3],
            orreryPos: [ox3, oy3, oz3],
            spireH,
        };
        nodes3D.push(entry);
        byKey.set(key, entry);
    }

    const orreryRings3D = ((orreryLayout && orreryLayout.rings) || []).map((r) => ({
        id: r.id,
        label: r.label,
        radius3: r.radius / WORLD_TO_3D,
        y3: ringYMap[r.id] ?? 0.0,
        dashed: Boolean(r.dashed),
        aspect: r.aspect || 1.12,
    }));

    const constAspect = (constLayout && constLayout.aspect) || 1.15;
    const constRadius3 = (WORLD_RADIUS * 1.03) / WORLD_TO_3D;
    maxRx3 = Math.max(maxRx3, constRadius3 * constAspect + 0.2);
    maxRz3 = Math.max(maxRz3, constRadius3 + 0.2);

    return {
        nodes3D,
        byKey,
        constDeckY: DECK_Y,
        constRadius3,
        constAspect,
        orreryRings3D,
        bounds3D: {
            rx: maxRx3,
            rz: maxRz3,
            minY: DECK_Y,
            maxY: 1.46,
        },
    };
}

/**
 * Greedy 8-slot AABB label collision resolver.
 * Guarantees zero overlap between visible labels, avoids star cores, and
 * excludes hard obstacle boxes (unit headers, orrery ring labels, center core).
 */
export function resolveLabelCollisions(items, viewportRect, safeInsets = {}, obstacles = []) {
    const W = Math.max(1, viewportRect && viewportRect.width ? viewportRect.width : 800);
    const H = Math.max(1, viewportRect && viewportRect.height ? viewportRect.height : 600);
    const padL = safeInsets.left ?? 14;
    const padR = safeInsets.right ?? 14;
    const padT = safeInsets.top ?? 58;
    const padB = safeInsets.bottom ?? 64;

    const sorted = (Array.isArray(items) ? items : []).slice().sort((a, b) => {
        const fa = a.forceVisible ? 1 : 0;
        const fb = b.forceVisible ? 1 : 0;
        if (fa !== fb) return fb - fa;
        return (b.priority || 0) - (a.priority || 0);
    });

    const placedRects = [];
    const results = new Map();
    const marginX = 8;
    const marginY = 6;
    const obsList = Array.isArray(obstacles) ? obstacles : [];

    const starBoxes = sorted.map(it => ({
        key: it.key,
        sx: it.sx,
        sy: it.sy,
        r: (it.starR || 9) + 5,
    }));

    function rectHitsStar(rx, ry, rw, rh, ownKey) {
        for (let i = 0; i < starBoxes.length; i++) {
            const s = starBoxes[i];
            if (s.key === ownKey) continue;
            const cx = Math.max(rx, Math.min(s.sx, rx + rw));
            const cy = Math.max(ry, Math.min(s.sy, ry + rh));
            const dx = s.sx - cx;
            const dy = s.sy - cy;
            if (dx * dx + dy * dy < s.r * s.r) return true;
        }
        return false;
    }

    function rectHitsObstacle(rx, ry, rw, rh) {
        for (let i = 0; i < obsList.length; i++) {
            const o = obsList[i];
            if (!o) continue;
            if (rx < o.x + o.w && rx + rw > o.x && ry < o.y + o.h && ry + rh > o.y) {
                return true;
            }
        }
        return false;
    }

    function rectOverlapArea(rx, ry, rw, rh) {
        let area = 0;
        for (let i = 0; i < placedRects.length; i++) {
            const p = placedRects[i];
            const ox = Math.max(0, Math.min(rx + rw + marginX, p.x + p.w + marginX) - Math.max(rx, p.x));
            const oy = Math.max(0, Math.min(ry + rh + marginY, p.y + p.h + marginY) - Math.max(ry, p.y));
            if (ox > 0 && oy > 0) area += ox * oy;
        }
        return area;
    }

    function inSafeBounds(rx, ry, rw, rh) {
        return rx >= padL && ry >= padT && (rx + rw) <= (W - padR) && (ry + rh) <= (H - padB);
    }

    function candidatesFor(it, w, h) {
        const off = (it.starR || 9) + 9;
        const diag = off * 0.78;
        const { sx, sy } = it;
        return [
            { anchor: 'bottom', x: sx - w * 0.5, y: sy + off },
            { anchor: 'top',    x: sx - w * 0.5, y: sy - off - h },
            { anchor: 'right',  x: sx + off + 2, y: sy - h * 0.5 },
            { anchor: 'left',   x: sx - off - 2 - w, y: sy - h * 0.5 },
            { anchor: 'br',     x: sx + diag,    y: sy + diag },
            { anchor: 'bl',     x: sx - diag - w, y: sy + diag },
            { anchor: 'tr',     x: sx + diag,    y: sy - diag - h },
            { anchor: 'tl',     x: sx - diag - w, y: sy - diag - h },
        ];
    }

    for (const it of sorted) {
        const h = it.labelH || 22;
        const fullW = Math.max(28, it.fullW || 96);
        const shortW = Math.max(24, Math.min(fullW, it.shortW || fullW));
        let chosen = null;

        const tiers = shortW < fullW - 4
            ? [{ mode: 'full', w: fullW }, { mode: 'short', w: shortW }]
            : [{ mode: 'full', w: fullW }];

        for (const tier of tiers) {
            const slots = candidatesFor(it, tier.w, h);
            for (const slot of slots) {
                if (!inSafeBounds(slot.x, slot.y, tier.w, h)) continue;
                if (rectHitsStar(slot.x, slot.y, tier.w, h, it.key)) continue;
                if (rectHitsObstacle(slot.x, slot.y, tier.w, h)) continue;
                if (rectOverlapArea(slot.x, slot.y, tier.w, h) === 0) {
                    chosen = { visible: true, mode: tier.mode, x: slot.x, y: slot.y, w: tier.w, h, anchor: slot.anchor };
                    break;
                }
            }
            if (chosen) break;
        }

        if (!chosen && it.forceVisible) {
            const w = shortW;
            const slots = candidatesFor(it, w, h);
            let bestSlot = null;
            let bestPenalty = Infinity;
            for (const slot of slots) {
                const cx = Math.max(padL, Math.min(W - padR - w, slot.x));
                const cy = Math.max(padT, Math.min(H - padB - h, slot.y));
                const pen = rectOverlapArea(cx, cy, w, h)
                    + (rectHitsStar(cx, cy, w, h, it.key) ? 400 : 0)
                    + (rectHitsObstacle(cx, cy, w, h) ? 500 : 0);
                if (pen < bestPenalty) {
                    bestPenalty = pen;
                    bestSlot = { visible: true, mode: w < fullW ? 'short' : 'full', x: cx, y: cy, w, h, anchor: slot.anchor };
                }
            }
            chosen = bestSlot;
        }

        if (chosen) {
            placedRects.push(chosen);
            results.set(it.key, chosen);
        } else {
            results.set(it.key, {
                visible: false,
                mode: 'hidden',
                x: it.sx - shortW * 0.5,
                y: it.sy + (it.starR || 12) + 8,
                w: shortW,
                h,
                anchor: 'bottom',
            });
        }
    }

    return results;
}

// ── Runtime Helpers (Browser Only) ──────────────────────────────────────────

const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';

function _readPref(key, fallback, allowed) {
    try {
        if (typeof localStorage === 'undefined') return fallback;
        const v = localStorage.getItem(key);
        return allowed.includes(v) ? v : fallback;
    } catch (_) {
        return fallback;
    }
}

function _writePref(key, val) {
    try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(key, String(val));
    } catch (_) {}
}

function _rgba(rgb, a) {
    return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function _rgbInt(rgb) {
    return ((rgb[0] & 255) << 16) | ((rgb[1] & 255) << 8) | (rgb[2] & 255);
}

// Sparse deterministic background starfield coordinates
const BG_STAR_SEEDS = (() => {
    const out = [];
    let s = 20261207;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 160; i++) {
        const theta = rnd() * Math.PI * 2;
        const phi = Math.acos(2 * rnd() - 1);
        const rad = 13 + rnd() * 14;
        out.push({
            x: rad * Math.sin(phi) * Math.cos(theta),
            y: rad * Math.cos(phi) * 0.72,
            z: rad * Math.sin(phi) * Math.sin(theta),
            nx: rnd(),
            ny: rnd(),
            r: rnd() < 0.16 ? 1.1 : 0.7,
            alpha: 0.14 + rnd() * 0.24,
        });
    }
    return out;
})();

function _createCrystalBladeGeometry(THREE) {
    const geo = new THREE.CylinderGeometry(0.024, 0.042, 1.0, 6, 1, false);
    geo.translate(0, 0.5, 0);
    geo.computeVertexNormals();
    return geo;
}

function _createRadialGlowTexture(THREE) {
    const size = 96;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const half = size * 0.5;
    const g = ctx.createRadialGradient(half, half, 0, half, half, half);
    g.addColorStop(0.00, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.14, 'rgba(230, 245, 255, 0.85)');
    g.addColorStop(0.38, 'rgba(130, 200, 255, 0.28)');
    g.addColorStop(0.72, 'rgba(90, 140, 255, 0.06)');
    g.addColorStop(1.00, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
}

let _threePromise = null;
function _loadThree() {
    if (!_threePromise) {
        _threePromise = import('./vendor/three/three.module.min.js').catch(() => null);
    }
    return _threePromise;
}

const SUBJ_SPECS = {
    physics:   { color: 0x42deff, emissive: 0x0ea5e9, ei: 1.25 },
    chemistry: { color: 0xbc82ff, emissive: 0x7c3aed, ei: 1.20 },
    maths:     { color: 0xffc456, emissive: 0xd97706, ei: 1.22 },
};

// ── Three.js r160 Procedural 3D Observatory Renderer ────────────────────────

class ChapterThreeRenderer {
    constructor(canvas, THREE) {
        this.canvas = canvas;
        this.THREE = THREE;
        this.renderer = new THREE.WebGLRenderer({
            canvas,
            alpha: true,
            antialias: true,
            powerPreference: 'high-performance',
            preserveDrawingBuffer: false,
        });
        this.renderer.setClearColor(0x000000, 0);
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.18;

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.1, 80);

        // Observatory 3-point specular lighting
        const hemi = new THREE.HemisphereLight(0xc8e4ff, 0x16122a, 0.72);
        const keyLight = new THREE.DirectionalLight(0xeef6ff, 1.55);
        keyLight.position.set(4.5, 7.5, 5.5);
        const rimViolet = new THREE.DirectionalLight(0xa76eff, 0.95);
        rimViolet.position.set(-6.0, 2.5, -4.5);
        const fillAmber = new THREE.PointLight(0xffb85c, 1.2, 24, 1.4);
        fillAmber.position.set(2.0, -4.5, 3.2);
        this.subjLight = new THREE.PointLight(0x42deff, 0.65, 14, 1.4);
        this.subjLight.position.set(0, 0.6, 0);
        this.scene.add(hemi, keyLight, rimViolet, fillAmber, this.subjLight);

        this.root = new THREE.Group();
        this.scene.add(this.root);

        this.glowTex = _createRadialGlowTexture(THREE);
        this.raycaster = new THREE.Raycaster();
        this.ndc = new THREE.Vector2();
        this.dummy = new THREE.Object3D();
        this.tmpProj = new THREE.Vector3();
        this.tmpVecA = new THREE.Vector3();
        this.tmpVecB = new THREE.Vector3();
        this.tmpQuat = new THREE.Quaternion();

        this._w = 1;
        this._h = 1;
        this.disposables = [];

        this.crystalBuckets = null;
        this.coreMesh = null;
        this.ghostRingMesh = null;
        this.masterRingMesh = null;
        this.critRingMesh = null;
        this.critMoonMesh = null;
        this.flowRingMesh = null;
        this.mockDiamondMesh = null;
        this.hitMesh = null;

        this.constDeckGroup = null;
        this.constDeckMats = [];
        this.edgeLines = null;
        this.edgeMat = null;
        this.plumbLines = null;
        this.plumbMat = null;
        this.edgePulses = [];
        this.edgeSegments3D = [];

        this.orreryGroup = null;
        this.orreryRingEntries = [];
        this.armillaryCore = null;
        this.armillaryGimbalA = null;
        this.armillaryGimbalB = null;
        this.armillaryHalo = null;

        this.reticleGroup = null;
        this.pulseWave = null;
        this.searchBeam = null;
        this.searchBeamGeo = null;
        this.searchBeamPos = null;
        this.flowRibbon = null;
        this.flowRibbonMat = null;
        this.flowOrbSprites = [];
        this.flowCurve = null;
        this._builtFlowKey = '';

        this._buildStaticBackdrop();
        this._buildDynamicOverlays();
    }

    _buildStaticBackdrop() {
        const THREE = this.THREE;
        const pts = new Float32Array(BG_STAR_SEEDS.length * 3);
        for (let i = 0; i < BG_STAR_SEEDS.length; i++) {
            pts[i * 3] = BG_STAR_SEEDS[i].x;
            pts[i * 3 + 1] = BG_STAR_SEEDS[i].y;
            pts[i * 3 + 2] = BG_STAR_SEEDS[i].z;
        }
        this.starFieldGeo = new THREE.BufferGeometry();
        this.starFieldGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
        this.starFieldMat = new THREE.PointsMaterial({
            color: 0xd8ecff,
            size: 0.075,
            sizeAttenuation: true,
            transparent: true,
            opacity: 0.24,
            depthWrite: false,
        });
        this.starField = new THREE.Points(this.starFieldGeo, this.starFieldMat);
        this.scene.add(this.starField);
    }

    _buildDynamicOverlays() {
        const THREE = this.THREE;
        // 3D Dual-Torus Targeting Reticle
        const rg = new THREE.Group();
        this.reticleOuterGeo = new THREE.TorusGeometry(0.24, 0.006, 10, 44);
        this.reticleInnerGeo = new THREE.TorusGeometry(0.16, 0.005, 8, 34);
        this.reticleOuterMat = new THREE.MeshBasicMaterial({
            color: 0xe6f4ff,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        this.reticleInnerMat = new THREE.MeshBasicMaterial({
            color: 0x72e0ff,
            transparent: true,
            opacity: 0.74,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        this.reticleOuter = new THREE.Mesh(this.reticleOuterGeo, this.reticleOuterMat);
        this.reticleInner = new THREE.Mesh(this.reticleInnerGeo, this.reticleInnerMat);
        this.reticleInner.rotation.x = Math.PI * 0.35;
        this.reticleHaloMat = new THREE.SpriteMaterial({
            map: this.glowTex,
            color: 0x9fe4ff,
            transparent: true,
            opacity: 0.60,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        this.reticleHalo = new THREE.Sprite(this.reticleHaloMat);
        this.reticleHalo.scale.set(0.9, 0.9, 1);
        rg.add(this.reticleOuter, this.reticleInner, this.reticleHalo);
        rg.visible = false;
        this.root.add(rg);
        this.reticleGroup = rg;

        // Arrival / birth radial shockwave ring
        this.pulseWaveGeo = new THREE.TorusGeometry(0.22, 0.007, 8, 36);
        this.pulseWaveMat = new THREE.MeshBasicMaterial({
            color: 0xbce4ff,
            transparent: true,
            opacity: 0.8,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        this.pulseWave = new THREE.Mesh(this.pulseWaveGeo, this.pulseWaveMat);
        this.pulseWave.rotation.x = Math.PI * 0.5;
        this.pulseWave.visible = false;
        this.root.add(this.pulseWave);

        // Vertical Search Sighting Beam
        this.searchBeamPos = new Float32Array(6);
        this.searchBeamGeo = new THREE.BufferGeometry();
        this.searchBeamGeo.setAttribute('position', new THREE.BufferAttribute(this.searchBeamPos, 3));
        this.searchBeamMat = new THREE.LineBasicMaterial({
            color: 0x7dd3fc,
            transparent: true,
            opacity: 0.56,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        this.searchBeam = new THREE.Line(this.searchBeamGeo, this.searchBeamMat);
        this.searchBeam.visible = false;
        this.searchBeam.frustumCulled = false;
        this.root.add(this.searchBeam);
    }

    _clearDynamicScene() {
        const keep = new Set([this.reticleGroup, this.pulseWave, this.searchBeam]);
        for (let i = this.root.children.length - 1; i >= 0; i--) {
            const ch = this.root.children[i];
            if (!keep.has(ch)) {
                this.root.remove(ch);
            }
        }
        for (const d of this.disposables) {
            try { d.dispose(); } catch (_) {}
        }
        this.disposables = [];
        this.crystalBuckets = null;
        this.coreMesh = null;
        this.ghostRingMesh = null;
        this.masterRingMesh = null;
        this.critRingMesh = null;
        this.critMoonMesh = null;
        this.flowRingMesh = null;
        this.mockDiamondMesh = null;
        this.hitMesh = null;
        this.constDeckGroup = null;
        this.constDeckMats = [];
        this.edgeLines = null;
        this.edgeMat = null;
        this.plumbLines = null;
        this.plumbMat = null;
        this.edgePulses = [];
        this.edgeSegments3D = [];
        this.orreryGroup = null;
        this.orreryRingEntries = [];
        this.armillaryCore = null;
        this.armillaryGimbalA = null;
        this.armillaryGimbalB = null;
        this.armillaryHalo = null;
        this.flowRibbon = null;
        this.flowRibbonMat = null;
        this.flowOrbSprites = [];
        this.flowCurve = null;
        this._builtFlowKey = '';
    }

    rebuild(payload) {
        const THREE = this.THREE;
        this._clearDynamicScene();
        if (!payload || !payload.nodes || !payload.nodes.length) return;

        const { nodes, layout3D, constLayout, subject, palette } = payload;
        const n = nodes.length;
        const track = (x) => { this.disposables.push(x); return x; };
        const subjSpec = SUBJ_SPECS[_normSubj(subject)] || SUBJ_SPECS.physics;
        const vibeRgb = (palette && palette.ink) || [125, 220, 255];
        const vibeHex = _rgbInt(vibeRgb);

        this.subjLight.color.setHex(subjSpec.color);
        this.reticleInnerMat.color.setHex(vibeHex);
        this.pulseWaveMat.color.setHex(vibeHex);
        this.searchBeamMat.color.setHex(vibeHex);

        // 1. Constellations Astrolabe Deck (floating concentric bezel + vernier graduations + sighting arcs)
        const deckGroup = new THREE.Group();
        deckGroup.position.y = layout3D.constDeckY;
        deckGroup.scale.set(layout3D.constAspect, 1, 1);
        const deckR = layout3D.constRadius3;

        const outerMat = track(new THREE.MeshBasicMaterial({
            color: 0xcbe2ff,
            transparent: true,
            opacity: 0.13,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        const outerRingGeo = track(new THREE.TorusGeometry(deckR, 0.0045, 6, 96));
        const outerRing = new THREE.Mesh(outerRingGeo, outerMat);
        outerRing.rotation.x = Math.PI * 0.5;
        deckGroup.add(outerRing);

        const innerMat = track(new THREE.MeshBasicMaterial({
            color: 0x9fc4ff,
            transparent: true,
            opacity: 0.065,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        const innerRingGeo = track(new THREE.TorusGeometry(deckR * 0.72, 0.003, 6, 80));
        const innerRing = new THREE.Mesh(innerRingGeo, innerMat);
        innerRing.rotation.x = Math.PI * 0.5;
        deckGroup.add(innerRing);

        // 72 radial vernier ticks + 4 N/E/S/W axis hairlines
        const tickPts = [];
        for (let deg = 0; deg < 72; deg++) {
            const ang = (deg / 72) * Math.PI * 2;
            const isMaj = deg % 6 === 0;
            const rIn = deckR - (isMaj ? 0.09 : 0.045);
            const rOut = deckR + (isMaj ? 0.035 : 0.0);
            tickPts.push(
                new THREE.Vector3(Math.cos(ang) * rIn, 0, Math.sin(ang) * rIn),
                new THREE.Vector3(Math.cos(ang) * rOut, 0, Math.sin(ang) * rOut)
            );
        }
        const axIn = deckR + 0.11;
        const axOut = deckR + 0.28;
        tickPts.push(
            new THREE.Vector3(0, 0, -axIn), new THREE.Vector3(0, 0, -axOut),
            new THREE.Vector3(0, 0, axIn),  new THREE.Vector3(0, 0, axOut),
            new THREE.Vector3(-axIn, 0, 0), new THREE.Vector3(-axOut, 0, 0),
            new THREE.Vector3(axIn, 0, 0),  new THREE.Vector3(axOut, 0, 0)
        );
        const tickGeo = track(new THREE.BufferGeometry().setFromPoints(tickPts));
        const tickMat = track(new THREE.LineBasicMaterial({
            color: 0xd0e6ff,
            transparent: true,
            opacity: 0.16,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        deckGroup.add(new THREE.LineSegments(tickGeo, tickMat));

        // 4 Vibe-tinted intercardinal sighting arcs
        const sightMat = track(new THREE.MeshBasicMaterial({
            color: vibeHex,
            transparent: true,
            opacity: 0.36,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        const sightGeo = track(new THREE.TorusGeometry(deckR + 0.14, 0.0055, 6, 12, 0.12));
        for (let k = 0; k < 4; k++) {
            const arcMesh = new THREE.Mesh(sightGeo, sightMat);
            arcMesh.rotation.x = Math.PI * 0.5;
            arcMesh.rotation.z = (Math.PI * 0.25) + k * (Math.PI * 0.5) - 0.06;
            deckGroup.add(arcMesh);
        }

        this.root.add(deckGroup);
        this.constDeckGroup = deckGroup;
        this.constDeckMats = [
            { mat: outerMat, base: 0.13 },
            { mat: innerMat, base: 0.065 },
            { mat: tickMat, base: 0.16 },
            { mat: sightMat, base: 0.36 },
        ];

        // Drop-plumb hairlines anchoring suspended Constellations crystals to deck
        const plumbPts = [];
        const nodeByKey = new Map();
        for (const nd of nodes) {
            nodeByKey.set(nd.key, nd);
            plumbPts.push(
                new THREE.Vector3(nd.c3[0], nd.c3[1], nd.c3[2]),
                new THREE.Vector3(nd.c3[0], layout3D.constDeckY, nd.c3[2])
            );
        }
        if (plumbPts.length) {
            const pGeo = track(new THREE.BufferGeometry().setFromPoints(plumbPts));
            this.plumbMat = track(new THREE.LineBasicMaterial({
                color: subjSpec.color,
                transparent: true,
                opacity: 0.14,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
            }));
            this.plumbLines = new THREE.LineSegments(pGeo, this.plumbMat);
            this.root.add(this.plumbLines);
        }

        // MST Constellation Filaments + Synaptic Pulse Sprites
        const edgePts = [];
        const edgeSegs = [];
        const rawEdges = (constLayout && Array.isArray(constLayout.edges)) ? constLayout.edges : [];
        for (const ed of rawEdges) {
            const a = nodeByKey.get(ed.from);
            const b = nodeByKey.get(ed.to);
            if (!a || !b) continue;
            edgePts.push(
                new THREE.Vector3(a.c3[0], a.c3[1], a.c3[2]),
                new THREE.Vector3(b.c3[0], b.c3[1], b.c3[2])
            );
            if (!ed.chord && !ed.transit) {
                edgeSegs.push({ a: a.c3, b: b.c3 });
            }
        }
        if (edgePts.length) {
            const eGeo = track(new THREE.BufferGeometry().setFromPoints(edgePts));
            this.edgeMat = track(new THREE.LineBasicMaterial({
                color: subjSpec.color,
                transparent: true,
                opacity: 0.28,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
            }));
            this.edgeLines = new THREE.LineSegments(eGeo, this.edgeMat);
            this.root.add(this.edgeLines);
        }
        this.edgeSegments3D = edgeSegs;
        if (edgeSegs.length) {
            const pulseCount = Math.min(10, Math.max(4, Math.floor(edgeSegs.length / 2)));
            for (let p = 0; p < pulseCount; p++) {
                const sm = track(new THREE.SpriteMaterial({
                    map: this.glowTex,
                    color: p % 3 === 0 ? 0xe8f6ff : subjSpec.color,
                    transparent: true,
                    opacity: 0.65,
                    blending: THREE.AdditiveBlending,
                    depthWrite: false,
                }));
                const sp = new THREE.Sprite(sm);
                sp.scale.set(0.18, 0.18, 1);
                this.root.add(sp);
                this.edgePulses.push({
                    sprite: sp,
                    mat: sm,
                    segIdx: p % edgeSegs.length,
                    offset: p / pulseCount,
                    speed: 0.24 + (p % 3) * 0.07,
                });
            }
        }

        // 2. Orrery Armillary Rig (stepped concentric rings + nested gimbal center core)
        const orrGroup = new THREE.Group();
        for (const r of layout3D.orreryRings3D) {
            const isPrio = r.id === 'priority';
            const rMat = track(new THREE.MeshBasicMaterial({
                color: isPrio ? 0xfb7185 : 0x8ec5ff,
                transparent: true,
                opacity: isPrio ? 0.34 : 0.19,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
            }));
            const rGeo = track(new THREE.TorusGeometry(r.radius3, isPrio ? 0.0055 : 0.0038, 6, 84));
            const rMesh = new THREE.Mesh(rGeo, rMat);
            rMesh.rotation.x = Math.PI * 0.5;
            rMesh.position.y = r.y3;
            rMesh.scale.set(r.aspect, 1, 1);
            orrGroup.add(rMesh);
            this.orreryRingEntries.push({ mesh: rMesh, mat: rMat, baseOp: isPrio ? 0.34 : 0.19 });
        }

        // Central Subject Armillary Core
        const coreCenterY = 0.06;
        const armGeo = track(new THREE.OctahedronGeometry(0.13, 0));
        const armMat = track(new THREE.MeshStandardMaterial({
            color: subjSpec.color,
            emissive: subjSpec.emissive,
            emissiveIntensity: 1.35,
            metalness: 0.35,
            roughness: 0.14,
            transparent: true,
            opacity: 0.92,
        }));
        this.armillaryCore = new THREE.Mesh(armGeo, armMat);
        this.armillaryCore.position.y = coreCenterY;
        orrGroup.add(this.armillaryCore);

        const gAGeo = track(new THREE.TorusGeometry(0.24, 0.005, 8, 44));
        const gBGeo = track(new THREE.TorusGeometry(0.32, 0.004, 8, 48));
        const gMat = track(new THREE.MeshBasicMaterial({
            color: subjSpec.color,
            transparent: true,
            opacity: 0.48,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        this.armillaryGimbalA = new THREE.Mesh(gAGeo, gMat);
        this.armillaryGimbalB = new THREE.Mesh(gBGeo, gMat);
        this.armillaryGimbalA.position.y = coreCenterY;
        this.armillaryGimbalB.position.y = coreCenterY;
        this.armillaryGimbalA.rotation.x = Math.PI * 0.34;
        this.armillaryGimbalB.rotation.y = Math.PI * 0.25;
        orrGroup.add(this.armillaryGimbalA, this.armillaryGimbalB);

        const armHaloMat = track(new THREE.SpriteMaterial({
            map: this.glowTex,
            color: subjSpec.color,
            transparent: true,
            opacity: 0.52,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        this.armillaryHalo = new THREE.Sprite(armHaloMat);
        this.armillaryHalo.position.y = coreCenterY;
        this.armillaryHalo.scale.set(0.85, 0.85, 1);
        orrGroup.add(this.armillaryHalo);
        this.armillaryMats = [
            { mat: armMat, base: 0.92 },
            { mat: gMat, base: 0.48 },
            { mat: armHaloMat, base: 0.52 },
        ];

        this.root.add(orrGroup);
        this.orreryGroup = orrGroup;

        // 3. 5 State-Grouped Crystal Spire InstancedMeshes (zero per-frame allocations)
        const bladeGeo = track(_createCrystalBladeGeometry(THREE));
        const bucketSpecs = {
            subject:  { color: subjSpec.color, emissive: subjSpec.emissive, ei: subjSpec.ei, opacity: 0.84 },
            mastered: { color: 0x6ee7b7, emissive: 0x10b981, ei: 1.22, opacity: 0.86 },
            critical: { color: 0xfb7185, emissive: 0xe11d48, ei: 1.32, opacity: 0.88 },
            flow:     { color: 0x7dd3fc, emissive: 0x0284c7, ei: 1.38, opacity: 0.92 },
            dim:      { color: 0x607494, emissive: 0x1e293b, ei: 0.12, opacity: 0.14 },
        };
        this.crystalBuckets = {};
        for (const key of Object.keys(bucketSpecs)) {
            const sp = bucketSpecs[key];
            const mat = track(new THREE.MeshStandardMaterial({
                color: sp.color,
                emissive: sp.emissive,
                emissiveIntensity: sp.ei,
                metalness: 0.36,
                roughness: 0.14,
                transparent: true,
                opacity: sp.opacity,
            }));
            const mesh = new THREE.InstancedMesh(bladeGeo, mat, n);
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.frustumCulled = false;
            this.root.add(mesh);
            this.crystalBuckets[key] = { mesh, mat, baseOpacity: sp.opacity };
        }

        // 4. Secondary Instanced Micro-Primitives
        const coreGeo = track(new THREE.OctahedronGeometry(0.062, 0));
        const coreMat = track(new THREE.MeshStandardMaterial({
            color: 0xe6f4ff,
            emissive: subjSpec.emissive,
            emissiveIntensity: 1.15,
            metalness: 0.24,
            roughness: 0.16,
            transparent: true,
            opacity: 0.95,
        }));
        this.coreMesh = new THREE.InstancedMesh(coreGeo, coreMat, n);
        this.coreMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.coreMesh.frustumCulled = false;
        this.root.add(this.coreMesh);

        const ghostGeo = track(new THREE.TorusGeometry(0.088, 0.006, 8, 24));
        const ghostMat = track(new THREE.MeshBasicMaterial({
            color: 0x7a92ba,
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
        }));
        this.ghostRingMesh = new THREE.InstancedMesh(ghostGeo, ghostMat, n);
        this.ghostRingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.ghostRingMesh.frustumCulled = false;
        this.root.add(this.ghostRingMesh);

        const masterGeo = track(new THREE.TorusGeometry(0.145, 0.0055, 8, 28));
        const masterMat = track(new THREE.MeshBasicMaterial({
            color: 0x6ee7b7,
            transparent: true,
            opacity: 0.56,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        this.masterRingMesh = new THREE.InstancedMesh(masterGeo, masterMat, n);
        this.masterRingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.masterRingMesh.frustumCulled = false;
        this.root.add(this.masterRingMesh);

        const critGeo = track(new THREE.TorusGeometry(0.155, 0.0065, 8, 28));
        const critMat = track(new THREE.MeshBasicMaterial({
            color: 0xfb7185,
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        this.critRingMesh = new THREE.InstancedMesh(critGeo, critMat, n);
        this.critRingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.critRingMesh.frustumCulled = false;
        this.root.add(this.critRingMesh);

        const moonGeo = track(new THREE.OctahedronGeometry(0.026, 0));
        const moonMat = track(new THREE.MeshBasicMaterial({
            color: 0xfb7185,
            transparent: true,
            opacity: 0.92,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        this.critMoonMesh = new THREE.InstancedMesh(moonGeo, moonMat, Math.max(1, n * 4));
        this.critMoonMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.critMoonMesh.frustumCulled = false;
        this.root.add(this.critMoonMesh);

        const flowGeo = track(new THREE.TorusGeometry(0.17, 0.007, 8, 32));
        const flowMat = track(new THREE.MeshBasicMaterial({
            color: 0x7dd3fc,
            transparent: true,
            opacity: 0.88,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        this.flowRingMesh = new THREE.InstancedMesh(flowGeo, flowMat, n);
        this.flowRingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.flowRingMesh.frustumCulled = false;
        this.root.add(this.flowRingMesh);

        const mockGeo = track(new THREE.OctahedronGeometry(0.135, 0));
        const mockMat = track(new THREE.MeshBasicMaterial({
            color: 0xffe08a,
            wireframe: true,
            transparent: true,
            opacity: 0.86,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        this.mockDiamondMesh = new THREE.InstancedMesh(mockGeo, mockMat, n);
        this.mockDiamondMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mockDiamondMesh.frustumCulled = false;
        this.root.add(this.mockDiamondMesh);

        // Forgiving invisible picking spheres for instant raycast selection
        const hitGeo = track(new THREE.SphereGeometry(0.28, 8, 8));
        const hitMat = track(new THREE.MeshBasicMaterial({ visible: false }));
        this.hitMesh = new THREE.InstancedMesh(hitGeo, hitMat, n);
        this.hitMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.hitMesh.frustumCulled = false;
        this.root.add(this.hitMesh);
    }

    _syncFlowRibbon(nodes, flowPath, lensMix) {
        const THREE = this.THREE;
        const pathKey = `${(flowPath || []).join('|')}::${lensMix.toFixed(2)}`;
        if (pathKey === this._builtFlowKey) return;
        this._builtFlowKey = pathKey;

        if (this.flowRibbon) {
            this.root.remove(this.flowRibbon);
            if (this.flowRibbon.geometry) this.flowRibbon.geometry.dispose();
            this.flowRibbon = null;
        }
        for (const sp of this.flowOrbSprites) {
            this.root.remove(sp.sprite);
        }
        this.flowOrbSprites = [];
        this.flowCurve = null;

        if (!flowPath || flowPath.length < 2) return;
        const byKey = new Map(nodes.map(nd => [nd.key, nd]));
        const pts = [];
        for (const k of flowPath) {
            const nd = byKey.get(k);
            if (!nd) continue;
            pts.push(new THREE.Vector3(
                _lerp(nd.c3[0], nd.o3[0], lensMix),
                _lerp(nd.c3[1], nd.o3[1], lensMix) + nd.spireH * 0.5,
                _lerp(nd.c3[2], nd.o3[2], lensMix)
            ));
        }
        if (pts.length < 2) return;

        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(Math.max(24, pts.length * 16)));
        if (!this.flowRibbonMat) {
            this.flowRibbonMat = new THREE.LineBasicMaterial({
                color: 0x7dd3fc,
                transparent: true,
                opacity: 0.78,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
            });
            this.disposables.push(this.flowRibbonMat);
        }
        this.flowRibbon = new THREE.Line(geo, this.flowRibbonMat);
        this.root.add(this.flowRibbon);
        this.flowCurve = curve;

        for (let i = 0; i < 4; i++) {
            const sm = new THREE.SpriteMaterial({
                map: this.glowTex,
                color: 0x9be7ff,
                transparent: true,
                opacity: 0.85,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
            });
            this.disposables.push(sm);
            const sp = new THREE.Sprite(sm);
            sp.scale.set(0.22, 0.22, 1);
            this.root.add(sp);
            this.flowOrbSprites.push({ sprite: sp, offset: i / 4 });
        }
    }

    resize(w, h, dpr) {
        const cleanW = Math.max(2, w || 800);
        const cleanH = Math.max(2, h || 600);
        const cleanDpr = Math.min(dpr || 1, 2);
        this._w = cleanW;
        this._h = cleanH;
        this.renderer.setPixelRatio(cleanDpr);
        this.renderer.setSize(cleanW, cleanH, false);
        this.camera.aspect = cleanW / cleanH;
        this.camera.updateProjectionMatrix();
    }

    updateCamera(cam) {
        const cp = Math.cos(cam.pitch);
        this.camera.position.set(
            cam.panX + cam.dist * cp * Math.sin(cam.yaw),
            cam.panY + cam.dist * Math.sin(cam.pitch),
            cam.panZ + cam.dist * cp * Math.cos(cam.yaw)
        );
        this.camera.lookAt(cam.panX, cam.panY, cam.panZ);
        this.camera.updateMatrixWorld();
    }

    projectToScreen(x, y, z) {
        this.tmpProj.set(x, y, z).project(this.camera);
        if (this.tmpProj.z > 1.0) return null;
        return {
            x: (this.tmpProj.x * 0.5 + 0.5) * this._w,
            y: (-this.tmpProj.y * 0.5 + 0.5) * this._h,
        };
    }

    pickAt(clientX, clientY) {
        if (!this.hitMesh) return -1;
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return -1;
        this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        this.ndc.y = -(((clientY - rect.top) / rect.height) * 2 - 1);
        this.hitMesh.boundingSphere = null;
        this.root.updateMatrixWorld(true);
        this.raycaster.setFromCamera(this.ndc, this.camera);
        const hits = this.raycaster.intersectObject(this.hitMesh, false);
        if (hits && hits.length > 0 && typeof hits[0].instanceId === 'number') {
            return hits[0].instanceId;
        }
        return -1;
    }

    render(state) {
        const {
            nodes, cam, openMix, lensMix, hoveredKey, lockedKey,
            flowMode, flowPath, searchActive, searchMatches, topSearchKey,
            arrivalKey, arrivalProg, birthKey, birthProg, timeSec, reducedMotion,
        } = state;

        this.updateCamera(cam);

        if (!nodes || !nodes.length || !this.crystalBuckets) {
            this.renderer.render(this.scene, this.camera);
            return;
        }

        const easeOpen = 1 - Math.pow(1 - _clamp(openMix, 0, 1), 3);
        this.root.scale.setScalar(_lerp(0.62, 1.0, easeOpen));

        const constVis = _clamp(1 - lensMix * 1.25, 0, 1) * easeOpen;
        const orreryVis = _clamp((lensMix - 0.15) * 1.25, 0, 1) * easeOpen;

        if (this.constDeckGroup) {
            this.constDeckGroup.visible = constVis > 0.01;
            for (const entry of this.constDeckMats) {
                entry.mat.opacity = entry.base * constVis;
            }
        }
        if (this.plumbLines && this.plumbMat) {
            this.plumbLines.visible = constVis > 0.01;
            this.plumbMat.opacity = 0.14 * constVis;
        }
        if (this.edgeLines && this.edgeMat) {
            this.edgeLines.visible = constVis > 0.01;
            this.edgeMat.opacity = 0.28 * constVis;
        }
        if (this.edgePulses.length) {
            for (let p = 0; p < this.edgePulses.length; p++) {
                const ep = this.edgePulses[p];
                if (reducedMotion || constVis < 0.04 || !this.edgeSegments3D[ep.segIdx]) {
                    ep.sprite.visible = false;
                    continue;
                }
                const seg = this.edgeSegments3D[ep.segIdx];
                const u = (timeSec * ep.speed + ep.offset) % 1.0;
                ep.sprite.visible = true;
                ep.sprite.position.set(
                    _lerp(seg.a[0], seg.b[0], u),
                    _lerp(seg.a[1], seg.b[1], u),
                    _lerp(seg.a[2], seg.b[2], u)
                );
                ep.mat.opacity = 0.65 * Math.sin(u * Math.PI) * constVis;
            }
        }

        if (this.orreryGroup) {
            this.orreryGroup.visible = orreryVis > 0.01;
            for (const re of this.orreryRingEntries) {
                re.mat.opacity = re.baseOp * orreryVis;
            }
            if (this.armillaryMats) {
                for (const am of this.armillaryMats) {
                    am.mat.opacity = am.base * orreryVis;
                }
            }
            if (!reducedMotion && orreryVis > 0.01) {
                if (this.armillaryCore) {
                    this.armillaryCore.rotation.y = timeSec * 0.55;
                    this.armillaryCore.rotation.x = timeSec * 0.32;
                }
                if (this.armillaryGimbalA) {
                    this.armillaryGimbalA.rotation.z = timeSec * 0.42;
                }
                if (this.armillaryGimbalB) {
                    this.armillaryGimbalB.rotation.x = -timeSec * 0.36;
                }
            }
        }

        const dummy = this.dummy;
        const n = nodes.length;
        let moonIdx = 0;
        const maxMoons = n * 4;
        let focusPos = null;
        let searchBeamTarget = null;
        let pulseTarget = null;
        let pulseFrac = 0;

        for (let i = 0; i < n; i++) {
            const nd = nodes[i];
            const dayFrac = n > 1 ? i / (n - 1) : 0;
            const stagger = _clamp((openMix - dayFrac * 0.34) / 0.66, 0, 1);
            const reveal = 1 - Math.pow(1 - stagger, 3);

            const ax = _lerp(nd.c3[0], nd.o3[0], lensMix);
            const ay = _lerp(nd.c3[1], nd.o3[1], lensMix);
            const az = _lerp(nd.c3[2], nd.o3[2], lensMix);
            nd.x3 = ax;
            nd.y3 = ay;
            nd.z3 = az;

            const isMatched = !searchActive || searchMatches.has(nd.key);
            const isHovered = nd.key === hoveredKey;
            const isLocked = nd.key === lockedKey;
            const isFlowSelected = flowMode && flowPath.indexOf(nd.key) >= 0;
            const untouched = nd.qCount === 0 || (nd.attempted === 0 && nd.solved === 0);
            const critical = !untouched && (nd.dueErrors > 0 || (nd.health < 45 && nd.hitPct < 60));
            const mastered = !untouched && !critical && nd.health >= 75 && (nd.doneFrac >= 0.7 || nd.hitPct >= 80);

            const hVis = nd.spireH * reveal * (1 + nd.hoverSpring * 0.22);
            const girth = 0.85 + nd.hoverSpring * 0.28 + (isLocked ? 0.16 : 0);

            if (isHovered || isLocked || (searchActive && nd.key === topSearchKey)) {
                focusPos = [ax, ay + (untouched ? 0.08 : hVis * 0.55), az];
            }
            if (searchActive && nd.key === topSearchKey) {
                searchBeamTarget = [ax, ay + (untouched ? 0.06 : hVis), az];
            }
            if (nd.key === arrivalKey) {
                pulseTarget = [ax, ay, az];
                pulseFrac = arrivalProg;
            } else if (nd.key === birthKey) {
                pulseTarget = [ax, ay, az];
                pulseFrac = birthProg;
            }

            // Pick sphere
            dummy.position.set(ax, ay + (untouched ? 0.08 : nd.spireH * 0.4), az);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.setScalar(reveal > 0.04 ? 1.0 : 0.0001);
            dummy.updateMatrix();
            this.hitMesh.setMatrixAt(i, dummy.matrix);

            // State-grouped Crystal Spires
            let activeBucket = 'subject';
            if (untouched) activeBucket = null;
            else if (!isMatched) activeBucket = 'dim';
            else if (isFlowSelected) activeBucket = 'flow';
            else if (critical) activeBucket = 'critical';
            else if (mastered) activeBucket = 'mastered';

            for (const bKey of Object.keys(this.crystalBuckets)) {
                const bm = this.crystalBuckets[bKey].mesh;
                if (bKey === activeBucket && reveal > 0.02) {
                    dummy.position.set(ax, ay, az);
                    dummy.rotation.set(0, nd.phase, 0);
                    dummy.scale.set(girth, hVis, girth);
                } else {
                    dummy.position.set(ax, ay, az);
                    dummy.scale.setScalar(0.0001);
                }
                dummy.updateMatrix();
                bm.setMatrixAt(i, dummy.matrix);
            }

            // Active Apex Core Jewel
            if (!untouched && reveal > 0.04) {
                const cScale = (0.78 + nd.hoverSpring * 0.42 + (isLocked ? 0.25 : 0)) * reveal * (isMatched ? 1.0 : 0.45);
                dummy.position.set(ax, ay + hVis + 0.09, az);
                dummy.rotation.set(
                    reducedMotion ? 0.4 : timeSec * 0.55 + nd.phase,
                    reducedMotion ? 0.6 : timeSec * 0.8 + nd.phase,
                    0
                );
                dummy.scale.setScalar(cScale);
            } else {
                dummy.position.set(ax, ay, az);
                dummy.scale.setScalar(0.0001);
            }
            dummy.updateMatrix();
            this.coreMesh.setMatrixAt(i, dummy.matrix);

            // Untouched Ghost Ring
            if (untouched && reveal > 0.04) {
                dummy.position.set(ax, ay + 0.02, az);
                dummy.rotation.set(Math.PI * 0.5, 0, 0);
                dummy.scale.setScalar((1.0 + nd.hoverSpring * 0.25) * reveal * (isMatched ? 1.0 : 0.45));
            } else {
                dummy.position.set(ax, ay, az);
                dummy.scale.setScalar(0.0001);
            }
            dummy.updateMatrix();
            this.ghostRingMesh.setMatrixAt(i, dummy.matrix);

            // Mastered Equilibrium Halo
            if (mastered && !nd.isMock && isMatched && reveal > 0.04) {
                dummy.position.set(ax, ay + 0.03, az);
                dummy.rotation.set(Math.PI * 0.5, 0, reducedMotion ? 0 : timeSec * 0.35 + nd.phase);
                dummy.scale.setScalar((1.0 + nd.hoverSpring * 0.2) * reveal);
            } else {
                dummy.position.set(ax, ay, az);
                dummy.scale.setScalar(0.0001);
            }
            dummy.updateMatrix();
            this.masterRingMesh.setMatrixAt(i, dummy.matrix);

            // Critical Pulsing Reticle + Due-Error Moons
            if (critical && !nd.isMock && isMatched && reveal > 0.04) {
                const cPulse = reducedMotion ? 1.0 : (1.0 + 0.08 * Math.sin(timeSec * 2.6 + nd.phase));
                dummy.position.set(ax, ay + hVis * 0.32, az);
                dummy.rotation.set(Math.PI * 0.42, nd.ringTilt, reducedMotion ? 0 : timeSec * 0.7);
                dummy.scale.setScalar(cPulse * reveal);
                dummy.updateMatrix();
                this.critRingMesh.setMatrixAt(i, dummy.matrix);

                const dueMoons = Math.min(4, nd.dueErrors || 0);
                for (let m = 0; m < dueMoons && moonIdx < maxMoons; m++) {
                    const mAng = nd.phase + m * ((Math.PI * 2) / Math.max(1, dueMoons)) + (reducedMotion ? 0 : timeSec * 1.15);
                    const mr = 0.19;
                    dummy.position.set(
                        ax + Math.cos(mAng) * mr,
                        ay + hVis * 0.46 + Math.sin(mAng * 1.5) * 0.04,
                        az + Math.sin(mAng) * mr
                    );
                    dummy.rotation.set(mAng, mAng * 0.5, 0);
                    dummy.scale.setScalar(reveal);
                    dummy.updateMatrix();
                    this.critMoonMesh.setMatrixAt(moonIdx++, dummy.matrix);
                }
            } else {
                dummy.position.set(ax, ay, az);
                dummy.scale.setScalar(0.0001);
                dummy.updateMatrix();
                this.critRingMesh.setMatrixAt(i, dummy.matrix);
            }

            // Flow Waypoint Ring
            if (isFlowSelected && reveal > 0.04) {
                dummy.position.set(ax, ay + 0.04, az);
                dummy.rotation.set(Math.PI * 0.5, 0, reducedMotion ? 0 : -timeSec * 0.9);
                dummy.scale.setScalar(reveal);
            } else {
                dummy.position.set(ax, ay, az);
                dummy.scale.setScalar(0.0001);
            }
            dummy.updateMatrix();
            this.flowRingMesh.setMatrixAt(i, dummy.matrix);

            // Mock Transit Wireframe Diamond
            if (nd.isMock && reveal > 0.04) {
                dummy.position.set(ax, ay + (untouched ? 0.16 : hVis + 0.24), az);
                dummy.rotation.set(
                    reducedMotion ? 0.4 : timeSec * 0.65,
                    reducedMotion ? 0.4 : timeSec * 1.05 + nd.phase,
                    0
                );
                dummy.scale.setScalar((isLocked ? 1.25 : 1.0) * reveal * (isMatched ? 1.0 : 0.4));
            } else {
                dummy.position.set(ax, ay, az);
                dummy.scale.setScalar(0.0001);
            }
            dummy.updateMatrix();
            this.mockDiamondMesh.setMatrixAt(i, dummy.matrix);
        }

        while (moonIdx < maxMoons) {
            dummy.position.set(0, 0, 0);
            dummy.scale.setScalar(0.0001);
            dummy.updateMatrix();
            this.critMoonMesh.setMatrixAt(moonIdx++, dummy.matrix);
        }

        this.hitMesh.instanceMatrix.needsUpdate = true;
        for (const bKey of Object.keys(this.crystalBuckets)) {
            this.crystalBuckets[bKey].mesh.instanceMatrix.needsUpdate = true;
        }
        this.coreMesh.instanceMatrix.needsUpdate = true;
        this.ghostRingMesh.instanceMatrix.needsUpdate = true;
        this.masterRingMesh.instanceMatrix.needsUpdate = true;
        this.critRingMesh.instanceMatrix.needsUpdate = true;
        this.critMoonMesh.instanceMatrix.needsUpdate = true;
        this.flowRingMesh.instanceMatrix.needsUpdate = true;
        this.mockDiamondMesh.instanceMatrix.needsUpdate = true;

        // Targeting Reticle
        if (focusPos && this.reticleGroup) {
            this.reticleGroup.visible = true;
            this.reticleGroup.position.set(focusPos[0], focusPos[1], focusPos[2]);
            if (!reducedMotion) {
                this.reticleOuter.rotation.z = timeSec * 0.72;
                this.reticleOuter.rotation.x = Math.PI * 0.5 + Math.sin(timeSec * 0.85) * 0.16;
                this.reticleInner.rotation.y = -timeSec * 1.12;
            }
            this.reticleHaloMat.opacity = 0.52 * easeOpen;
        } else if (this.reticleGroup) {
            this.reticleGroup.visible = false;
        }

        // Arrival / Birth Pulse Shockwave
        if (pulseTarget && !reducedMotion && this.pulseWave) {
            this.pulseWave.visible = true;
            this.pulseWave.position.set(pulseTarget[0], pulseTarget[1] + 0.04, pulseTarget[2]);
            const sc = 0.6 + pulseFrac * 3.0;
            this.pulseWave.scale.setScalar(sc);
            this.pulseWaveMat.opacity = (1 - pulseFrac) * 0.78;
        } else if (this.pulseWave) {
            this.pulseWave.visible = false;
        }

        // Search Sighting Beam
        if (searchBeamTarget && this.searchBeam) {
            this.searchBeam.visible = true;
            this.searchBeamPos[0] = searchBeamTarget[0];
            this.searchBeamPos[1] = 4.2;
            this.searchBeamPos[2] = searchBeamTarget[2];
            this.searchBeamPos[3] = searchBeamTarget[0];
            this.searchBeamPos[4] = searchBeamTarget[1];
            this.searchBeamPos[5] = searchBeamTarget[2];
            this.searchBeamGeo.attributes.position.needsUpdate = true;
        } else if (this.searchBeam) {
            this.searchBeam.visible = false;
        }

        // Flow Trajectory 3D Curve + Travelling Orbs
        this._syncFlowRibbon(nodes, flowMode ? flowPath : null, lensMix);
        if (this.flowCurve && this.flowOrbSprites.length) {
            for (const fo of this.flowOrbSprites) {
                if (reducedMotion) {
                    fo.sprite.visible = false;
                    continue;
                }
                fo.sprite.visible = true;
                const u = (timeSec * 0.28 + fo.offset) % 1.0;
                this.flowCurve.getPointAt(u, fo.sprite.position);
            }
        }

        this.renderer.render(this.scene, this.camera);
    }

    dispose() {
        this._clearDynamicScene();
        if (this.starFieldGeo) this.starFieldGeo.dispose();
        if (this.starFieldMat) this.starFieldMat.dispose();
        if (this.reticleOuterGeo) this.reticleOuterGeo.dispose();
        if (this.reticleInnerGeo) this.reticleInnerGeo.dispose();
        if (this.reticleOuterMat) this.reticleOuterMat.dispose();
        if (this.reticleInnerMat) this.reticleInnerMat.dispose();
        if (this.reticleHaloMat) this.reticleHaloMat.dispose();
        if (this.pulseWaveGeo) this.pulseWaveGeo.dispose();
        if (this.pulseWaveMat) this.pulseWaveMat.dispose();
        if (this.searchBeamGeo) this.searchBeamGeo.dispose();
        if (this.searchBeamMat) this.searchBeamMat.dispose();
        if (this.glowTex) this.glowTex.dispose();
        try { this.renderer.dispose(); } catch (_) {}
    }
}

// ── Zero-WebGL 2.5D Fallback Renderer (same contract) ───────────────────────

class Chapter2DFallback {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: false });
        this._w = 800;
        this._h = 600;
        this._dpr = 1;
        this._cam = { yaw: 0.08, pitch: 0.96, dist: 10, panX: 0, panY: 0, panZ: 0 };
        this._payload = null;
        this._nodes = [];
    }

    rebuild(payload) {
        this._payload = payload;
    }

    resize(w, h, dpr) {
        this._w = Math.max(2, w || 800);
        this._h = Math.max(2, h || 600);
        this._dpr = Math.min(dpr || 1, 2);
        this.canvas.width = Math.round(this._w * this._dpr);
        this.canvas.height = Math.round(this._h * this._dpr);
    }

    updateCamera(cam) {
        this._cam = { ...cam };
    }

    projectToScreen(wx, wy, wz) {
        const cam = this._cam;
        const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
        const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
        const eyeX = cam.panX + cam.dist * cp * sy;
        const eyeY = cam.panY + cam.dist * sp;
        const eyeZ = cam.panZ + cam.dist * cp * cy;

        // Forward = normalize(target - eye)
        let fx = cam.panX - eyeX, fy = cam.panY - eyeY, fz = cam.panZ - eyeZ;
        const fl = Math.hypot(fx, fy, fz) || 1;
        fx /= fl; fy /= fl; fz /= fl;
        // Right = normalize(cross(forward, worldUp(0,1,0)))
        let rx = -fz, ry = 0, rz = fx;
        const rl = Math.hypot(rx, rz) || 1;
        rx /= rl; rz /= rl;
        // Camera up = cross(right, forward)
        const ux = ry * fz - rz * fy;
        const uy = rz * fx - rx * fz;
        const uz = rx * fy - ry * fx;

        const dx = wx - eyeX, dy = wy - eyeY, dz = wz - eyeZ;
        const cx = dx * rx + dy * ry + dz * rz;
        const cyCam = dx * ux + dy * uy + dz * uz;
        const cz = dx * fx + dy * fy + dz * fz;
        if (cz <= 0.15) return null;

        const focal = (this._h * 0.5) / Math.tan((FOV_DEG * Math.PI) / 360);
        return {
            x: this._w * 0.5 + (cx / cz) * focal,
            y: this._h * 0.5 - (cyCam / cz) * focal,
            z: cz,
        };
    }

    pickAt(clientX, clientY) {
        const rect = this.canvas.getBoundingClientRect();
        const sx = clientX - rect.left;
        const sy = clientY - rect.top;
        let bestIdx = -1;
        let bestD = 26;
        for (let i = 0; i < this._nodes.length; i++) {
            const nd = this._nodes[i];
            const p = this.projectToScreen(nd.x3, nd.y3 + nd.spireH * 0.4, nd.z3);
            if (!p) continue;
            const d = Math.hypot(sx - p.x, sy - p.y);
            if (d < bestD) { bestD = d; bestIdx = i; }
        }
        return bestIdx;
    }

    render(state) {
        const ctx = this.ctx;
        if (!ctx) return;
        const w = this._w, h = this._h;
        this.updateCamera(state.cam);
        this._nodes = state.nodes || [];

        ctx.save();
        ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
        ctx.fillStyle = '#010103';
        ctx.fillRect(0, 0, w, h);

        for (const st of BG_STAR_SEEDS) {
            ctx.fillStyle = `rgba(220,236,255,${(st.alpha * 0.45).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(st.nx * w, st.ny * h, st.r * 0.8, 0, Math.PI * 2);
            ctx.fill();
        }

        const pal = (this._payload && this._payload.palette) || { ink: [125, 220, 255], ok: [110, 231, 183], crit: [251, 113, 133] };
        const layout3D = this._payload && this._payload.layout3D;
        const lensMix = state.lensMix;

        if (layout3D && lensMix < 0.8) {
            ctx.strokeStyle = `rgba(206, 228, 255, ${(0.18 * (1 - lensMix)).toFixed(3)})`;
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            for (let s = 0; s <= 64; s++) {
                const a = (s / 64) * Math.PI * 2;
                const p = this.projectToScreen(Math.cos(a) * layout3D.constRadius3 * layout3D.constAspect, layout3D.constDeckY, Math.sin(a) * layout3D.constRadius3);
                if (!p) continue;
                if (s === 0) ctx.moveTo(p.x, p.y);
                else ctx.lineTo(p.x, p.y);
            }
            ctx.stroke();
        }

        for (const nd of this._nodes) {
            const ax = _lerp(nd.c3[0], nd.o3[0], lensMix);
            const ay = _lerp(nd.c3[1], nd.o3[1], lensMix);
            const az = _lerp(nd.c3[2], nd.o3[2], lensMix);
            nd.x3 = ax; nd.y3 = ay; nd.z3 = az;

            const p0 = this.projectToScreen(ax, ay, az);
            const p1 = this.projectToScreen(ax, ay + nd.spireH, az);
            if (!p0 || !p1) continue;
            const untouched = nd.qCount === 0 || (nd.attempted === 0 && nd.solved === 0);
            const critical = !untouched && (nd.dueErrors > 0 || (nd.health < 45 && nd.hitPct < 60));
            const mastered = !untouched && !critical && nd.health >= 75 && (nd.doneFrac >= 0.7 || nd.hitPct >= 80);
            const col = critical ? pal.crit : (mastered ? pal.ok : pal.ink);
            ctx.strokeStyle = _rgba(col, untouched ? 0.36 : 0.86);
            ctx.lineWidth = untouched ? 1.0 : 3.2;
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
        }
        ctx.restore();
    }

    dispose() {}
}

// ── Main Observatory Controller ─────────────────────────────────────────────

class AstrolabeGalaxyController {
    constructor() {
        this._viewMode = _readPref(VIEW_STORAGE_KEY, 'galaxy', ['galaxy', 'ledger']);
        this._lens = _readPref(LENS_STORAGE_KEY, 'constellations', ['constellations', 'orrery']);
        this._mounted = false;
        this._active = false;
        this._rafId = 0;
        this._lastFrameMs = 0;
        this._frameCount = 0;
        this._modalPaused = false;

        this._payload = {
            subject: 'physics',
            chapters: [],
            ghostCount: 0,
            totalFlowCount: 0,
            justAddedChapter: null,
            callbacks: {},
        };

        this._nodes = [];
        this._nodeByKey = new Map();
        this._constLayout = null;
        this._orreryLayout = null;
        this._layout3D = null;
        this._activeSectorId = 'all';
        this._searchQuery = '';
        this._searchMatches = new Set();
        this._topSearchKey = null;

        this._hoveredKey = null;
        this._lockedKey = null;
        this._lastPointerType = 'mouse';

        this._flowMode = false;
        this._flowPath = [];

        this._morphPos = this._lens === 'orrery' ? 1 : 0;
        this._morphTarget = this._morphPos;
        this._openMix = 1.0;
        this._targetOpenMix = 1.0;

        this._baseDist = 11.2;
        this._cam = {
            x: 0, y: 0, zoom: 1,
            yaw: 0.08, pitch: this._lens === 'orrery' ? 0.90 : 0.96, dist: 11.2, panX: 0, panY: 0, panZ: 0,
            targetYaw: 0.08, targetPitch: this._lens === 'orrery' ? 0.90 : 0.96, targetDist: 11.2, targetPanX: 0, targetPanY: 0, targetPanZ: 0,
            velYaw: 0, velPitch: 0,
        };
        this._camSpringing = false;
        this._stageW = 0;
        this._stageH = 0;
        this._dpr = 1;

        this._pointers = new Map();
        this._drag = null;
        this._pinch = null;

        this._warpSeq = 0;
        this._warpPhase = 'idle';
        this._warpTimers = [];
        this._arrivalKey = null;
        this._arrivalEndMs = 0;
        this._birthKey = null;
        this._birthEndMs = 0;

        this._root = null;
        this._stage = null;
        this._canvas = null;
        this._headersLayer = null;
        this._headerEls = new Map();
        this._labelsLayer = null;
        this._labelEls = new Map();
        this._obsTitleEl = null;
        this._searchInput = null;
        this._searchClearBtn = null;
        this._searchCountEl = null;
        this._sectorBar = null;
        this._inspectorEl = null;
        this._flowDockEl = null;
        this._ghostPillEl = null;
        this._emptyEl = null;
        this._zoomControlsEl = null;
        this._warpVeil = null;

        this._renderer = null;
        this._rendererMode = 'none';
        this._rendererPromise = null;

        this._palette = this._readPalette();
        this._unitHeaderRects = [];
        this._labelsDirty = true;
        this._lastInteractMs = 0;
        this._lastDrawAtMs = 0;
        this._lastDrawMs = 0;
        this._avgDrawMs = 0;
        this._observersWired = false;
    }

    isGalaxyMode() {
        return this._viewMode === 'galaxy';
    }

    getViewMode() {
        return this._viewMode;
    }

    getLens() {
        return this._lens;
    }

    isReducedMotion() {
        if (!isBrowser || !document.documentElement || !document.documentElement.classList) return true;
        if (document.documentElement.classList.contains('fx-effects-off')) return true;
        try {
            return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        } catch (_) {
            return false;
        }
    }

    _readActiveVibe() {
        if (!isBrowser) return 'aperture';
        try {
            if (window.Heartbeat && typeof window.Heartbeat.getActiveVibe === 'function') {
                return window.Heartbeat.getActiveVibe() || 'aperture';
            }
        } catch (_) {}
        const dial = document.getElementById('hb-dial');
        return (dial && dial.dataset && dial.dataset.vibe) || 'aperture';
    }

    _readPalette() {
        const vibeMap = {
            aperture: [125, 220, 255],
            aether:   [206, 186, 255],
            kinetic:  [120, 245, 198],
            solstice: [255, 216, 94],
        };
        const vibe = this._readActiveVibe();
        return {
            vibe,
            ink:  vibeMap[vibe] || vibeMap.aperture,
            bone: [244, 249, 255],
            ok:   [110, 231, 183],
            warn: [255, 216, 94],
            crit: [251, 113, 133],
            flow: [125, 211, 252],
            phys: [66, 222, 255],
            chem: [188, 130, 255],
            math: [255, 196, 86],
        };
    }

    _subjectRgb() {
        const s = _normSubj(this._payload.subject);
        if (s === 'chemistry') return this._palette.chem;
        if (s === 'maths') return this._palette.math;
        return this._palette.phys;
    }

    _ensureDom() {
        if (!isBrowser || this._mounted) return true;
        this._root = document.getElementById('practice-chapters-view');
        this._stage = document.getElementById('chapter-galaxy-stage');
        this._warpVeil = document.getElementById('cg-warp-veil');
        if (!this._root || !this._stage) return false;

        this._stage.innerHTML = `
            <canvas class="cg-canvas" aria-hidden="true"></canvas>
            <div class="cg-headers-layer" aria-hidden="true"></div>
            <div class="cg-labels-layer" aria-label="Chapter constellations"></div>
            <div class="cg-obs-title" aria-hidden="true"></div>
            <div class="cg-hud-top">
                <div class="cg-search-wrap">
                    <span class="cg-search-icon" aria-hidden="true">⌕</span>
                    <input type="search" class="cg-search-input" placeholder="LOCATE STAR… (/)" autocomplete="off" spellcheck="false" aria-label="Filter chapters in galaxy">
                    <span class="cg-search-count" hidden></span>
                    <button type="button" class="cg-search-clear" aria-label="Clear search" hidden>&times;</button>
                </div>
                <div class="cg-top-right">
                    <button type="button" class="cg-ghost-pill" hidden title="Purge uncategorized ghost questions"></button>
                    <div class="cg-zoom-controls" role="group" aria-label="Map zoom controls">
                        <button type="button" class="cg-zoom-btn" data-cg-zoom="in" aria-label="Zoom in" title="Zoom in">+</button>
                        <button type="button" class="cg-zoom-btn" data-cg-zoom="out" aria-label="Zoom out" title="Zoom out">−</button>
                        <button type="button" class="cg-zoom-btn" data-cg-zoom="reset" aria-label="Reset camera" title="Fit all chapters">⌖</button>
                    </div>
                </div>
            </div>
            <div class="cg-empty" hidden>
                <span class="cg-empty-kicker">UNCHARTED DOMAIN</span>
                <h3 class="cg-empty-title">NO STARS CHARTED</h3>
                <p class="cg-empty-sub">Create a chapter to ignite its crystal spire and map your syllabus weightage.</p>
                <button type="button" class="btn btn-primary cg-empty-add">+ NEW CHAPTER</button>
            </div>
            <div class="cg-hud-bottom">
                <div class="cg-sector-bar" role="tablist" aria-label="Syllabus unit sectors"></div>
                <div class="cg-inspector" hidden aria-live="polite"></div>
                <div class="cg-flow-dock" hidden></div>
            </div>
        `;

        this._canvas = this._stage.querySelector('.cg-canvas');
        this._headersLayer = this._stage.querySelector('.cg-headers-layer');
        this._labelsLayer = this._stage.querySelector('.cg-labels-layer');
        this._obsTitleEl = this._stage.querySelector('.cg-obs-title');
        this._searchInput = this._stage.querySelector('.cg-search-input');
        this._searchClearBtn = this._stage.querySelector('.cg-search-clear');
        this._searchCountEl = this._stage.querySelector('.cg-search-count');
        this._sectorBar = this._stage.querySelector('.cg-sector-bar');
        this._inspectorEl = this._stage.querySelector('.cg-inspector');
        this._flowDockEl = this._stage.querySelector('.cg-flow-dock');
        this._ghostPillEl = this._stage.querySelector('.cg-ghost-pill');
        this._emptyEl = this._stage.querySelector('.cg-empty');
        this._zoomControlsEl = this._stage.querySelector('.cg-zoom-controls');

        if (!this._canvas || !this._zoomControlsEl) return false;

        this._stage.setAttribute('data-math-rendered', '1');
        this._bindEvents();
        this._applyModeClasses();
        this._mounted = true;
        return true;
    }

    async _ensureRenderer() {
        if (!isBrowser || !this._canvas) return null;
        if (this._renderer) return this._renderer;
        if (this._rendererPromise) return this._rendererPromise;

        this._rendererPromise = (async () => {
            const THREE = await _loadThree();
            if (THREE && this._canvas) {
                try {
                    const r = new ChapterThreeRenderer(this._canvas, THREE);
                    this._renderer = r;
                    this._rendererMode = 'three';
                    return r;
                } catch (_) {
                    // Replace canvas cleanly before creating 2D context fallback
                    const fresh = document.createElement('canvas');
                    fresh.className = 'cg-canvas';
                    fresh.setAttribute('aria-hidden', 'true');
                    if (this._canvas.parentNode) {
                        this._canvas.parentNode.replaceChild(fresh, this._canvas);
                        this._canvas = fresh;
                        this._bindCanvasPointerEvents(fresh);
                    }
                }
            }
            this._renderer = new Chapter2DFallback(this._canvas);
            this._rendererMode = '2d';
            return this._renderer;
        })();

        const r = await this._rendererPromise;
        this._rendererPromise = null;
        if (r && this._stageW && this._stageH) {
            r.resize(this._stageW, this._stageH, this._dpr);
            r.rebuild(this._rendererPayload());
            this._labelsDirty = true;
            this._requestStaticRedraw();
        }
        return r;
    }

    _rendererPayload() {
        return {
            nodes: this._nodes,
            layout3D: this._layout3D,
            constLayout: this._constLayout,
            orreryLayout: this._orreryLayout,
            subject: this._payload.subject,
            palette: this._palette,
        };
    }

    _bindCanvasPointerEvents(canvas) {
        if (!canvas || canvas.dataset.cgPtrBound) return;
        canvas.dataset.cgPtrBound = '1';
        canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
        canvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
        canvas.addEventListener('pointerup', (e) => this._onPointerUp(e));
        canvas.addEventListener('pointercancel', (e) => this._onPointerUp(e));
        canvas.addEventListener('pointerleave', (e) => {
            if (e.pointerType !== 'touch' && this._hoveredKey) {
                this._hoveredKey = null;
                this._labelsDirty = true;
                this._renderInspector();
                this._requestStaticRedraw();
            }
        });
        canvas.addEventListener('wheel', (e) => this._onWheel(e), { passive: false });
        canvas.addEventListener('contextmenu', (e) => {
            if (!this._active || !this.isGalaxyMode() || this._flowMode) return;
            const rect = this._stage.getBoundingClientRect();
            const hit = this._hitTest(e.clientX - rect.left, e.clientY - rect.top, false);
            if (!hit) return;
            e.preventDefault();
            this._lockedKey = hit.key;
            this._labelsDirty = true;
            this._renderInspector();
            this._requestStaticRedraw();
        });
    }

    _bindEvents() {
        const viewToggle = document.getElementById('cg-view-toggle');
        if (viewToggle && !viewToggle.dataset.cgBound) {
            viewToggle.dataset.cgBound = '1';
            viewToggle.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-cg-view]');
                if (btn) this.setViewMode(btn.dataset.cgView);
            });
        }
        const lensSeg = document.getElementById('cg-lens-seg');
        if (lensSeg && !lensSeg.dataset.cgBound) {
            lensSeg.dataset.cgBound = '1';
            lensSeg.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-cg-lens]');
                if (btn) this.setLens(btn.dataset.cgLens);
            });
        }

        this._zoomControlsEl.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-cg-zoom]');
            if (!btn) return;
            const act = btn.dataset.cgZoom;
            if (act === 'in') this._zoomAroundCenter(1.28);
            else if (act === 'out') this._zoomAroundCenter(1 / 1.28);
            else if (act === 'reset') this._focusSector('all');
        });

        const emptyAdd = this._emptyEl.querySelector('.cg-empty-add');
        if (emptyAdd) {
            emptyAdd.addEventListener('click', () => {
                if (typeof window.openModal === 'function') window.openModal('add-chapter-modal');
            });
        }

        this._ghostPillEl.addEventListener('click', () => {
            if (typeof window.purgeGhostChapterQuestions === 'function') window.purgeGhostChapterQuestions();
        });

        this._searchInput.addEventListener('input', () => {
            this._setSearchQuery(this._searchInput.value);
        });
        this._searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (this._topSearchKey) {
                    const nd = this._nodeByKey.get(this._topSearchKey);
                    if (nd) this._openStar(nd);
                }
            } else if (e.key === 'Escape') {
                e.preventDefault();
                this._setSearchQuery('');
                this._searchInput.blur();
            }
        });
        this._searchClearBtn.addEventListener('click', () => {
            this._setSearchQuery('');
            this._searchInput.focus();
        });

        this._sectorBar.addEventListener('click', (e) => {
            const pill = e.target.closest('[data-cg-sector]');
            if (!pill) return;
            const sid = pill.dataset.cgSector;
            if (sid === this._activeSectorId && sid !== 'all') this._focusSector('all');
            else this._focusSector(sid);
        });

        this._bindCanvasPointerEvents(this._canvas);

        this._labelsLayer.addEventListener('click', (e) => {
            const btn = e.target.closest('.cg-label');
            if (!btn) return;
            const nd = this._nodeByKey.get(btn.dataset.cgKey);
            if (!nd) return;
            this._handleStarActivate(nd, e.shiftKey, this._lastPointerType === 'touch');
        });
        this._labelsLayer.addEventListener('contextmenu', (e) => {
            const btn = e.target.closest('.cg-label');
            if (!btn || this._flowMode) return;
            const nd = this._nodeByKey.get(btn.dataset.cgKey);
            if (!nd) return;
            e.preventDefault();
            this._lockedKey = nd.key;
            this._labelsDirty = true;
            this._renderInspector();
            this._requestStaticRedraw();
        });
        this._labelsLayer.addEventListener('pointerenter', (e) => {
            const btn = e.target.closest('.cg-label');
            if (!btn || e.pointerType === 'touch') return;
            this._setHoveredKey(btn.dataset.cgKey);
        }, true);
        this._labelsLayer.addEventListener('pointerleave', (e) => {
            const btn = e.target.closest('.cg-label');
            if (!btn || e.pointerType === 'touch') return;
            if (this._hoveredKey === btn.dataset.cgKey) this._setHoveredKey(null);
        }, true);

        this._inspectorEl.addEventListener('click', (e) => {
            const actBtn = e.target.closest('[data-cg-act]');
            if (!actBtn) return;
            const key = this._lockedKey || this._hoveredKey;
            const nd = key ? this._nodeByKey.get(key) : null;
            if (!nd) return;
            const act = actBtn.dataset.cgAct;
            if (act === 'open') {
                this._openStar(nd);
            } else if (act === 'deck') {
                if (typeof this._payload.callbacks?.onOpenFlashcards === 'function') {
                    this._payload.callbacks.onOpenFlashcards(nd.name);
                }
            } else if (act === 'flow') {
                if (!this._flowMode) this.toggleFlowMode(true);
                this._toggleFlowChapter(nd.key);
            } else if (act === 'rename') {
                if (!nd.isMock && typeof this._payload.callbacks?.onRenameChapter === 'function') {
                    this._payload.callbacks.onRenameChapter(nd.name);
                }
            } else if (act === 'purge') {
                if (typeof this._payload.callbacks?.onDeleteChapter === 'function') {
                    this._payload.callbacks.onDeleteChapter(nd.name);
                }
            } else if (act === 'close') {
                this._lockedKey = null;
                this._labelsDirty = true;
                this._renderInspector();
                this._requestStaticRedraw();
            }
        });

        this._flowDockEl.addEventListener('click', (e) => {
            const rm = e.target.closest('[data-cg-flow-remove]');
            if (rm) {
                this._toggleFlowChapter(rm.dataset.cgFlowRemove);
                return;
            }
            const act = e.target.closest('[data-cg-flow-act]');
            if (!act) return;
            const cmd = act.dataset.cgFlowAct;
            if (cmd === 'launch') {
                const names = this._flowPath
                    .map(k => this._nodeByKey.get(k)?.name)
                    .filter(Boolean);
                if (names.length && typeof this._payload.callbacks?.onLaunchFlow === 'function') {
                    this._payload.callbacks.onLaunchFlow(names);
                }
            } else if (cmd === 'all') {
                this._flowPath = this._nodes.filter(n => n.flowCount > 0).map(n => n.key);
                this._labelsDirty = true;
                this._renderFlowDock();
                this._requestStaticRedraw();
            } else if (cmd === 'clear') {
                this._flowPath = [];
                this._labelsDirty = true;
                this._renderFlowDock();
                this._requestStaticRedraw();
            } else if (cmd === 'list') {
                if (typeof this._payload.callbacks?.onOpenMultiModal === 'function') {
                    this._payload.callbacks.onOpenMultiModal();
                }
            } else if (cmd === 'done') {
                this.toggleFlowMode(false);
            }
        });

        if (!this._observersWired) {
            this._observersWired = true;
            window.addEventListener('keydown', (e) => this._onKeyDown(e));
            document.addEventListener('jeemax:vibechange', () => {
                this._palette = this._readPalette();
                this._syncVibeCss();
                if (this._renderer) this._renderer.rebuild(this._rendererPayload());
                if (this._active && this.isGalaxyMode()) this._requestStaticRedraw();
            });
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) this._stopLoop();
                else if (this._active && this.isGalaxyMode() && !this._modalPaused) this._startLoop();
            });

            if (typeof ResizeObserver !== 'undefined') {
                this._ro = new ResizeObserver(() => {
                    if (this._active && this.isGalaxyMode()) {
                        this._resizeCanvas();
                        this._requestStaticRedraw();
                    }
                });
                this._ro.observe(this._stage);
            }

            if (typeof MutationObserver !== 'undefined') {
                this._htmlObs = new MutationObserver(() => {
                    this._palette = this._readPalette();
                    if (this._active && this.isGalaxyMode()) {
                        if (this.isReducedMotion()) this._stopLoop();
                        else this._startLoop();
                        this._requestStaticRedraw();
                    }
                });
                this._htmlObs.observe(document.documentElement, {
                    attributes: true,
                    attributeFilter: ['data-ink', 'data-mode', 'class'],
                });

                this._modalObs = new MutationObserver((records) => {
                    let relevant = false;
                    for (let i = 0; i < records.length; i++) {
                        const t = records[i].target;
                        if (t && t.classList && t.classList.contains('modal-overlay')) {
                            relevant = true;
                            break;
                        }
                    }
                    if (!relevant) return;
                    const hasModal = !!document.querySelector('.modal-overlay.active');
                    this._modalPaused = hasModal;
                    if (hasModal) this._stopLoop();
                    else if (this._active && this.isGalaxyMode()) this._startLoop();
                });
                this._modalObs.observe(document.body, {
                    attributes: true,
                    subtree: true,
                    attributeFilter: ['class'],
                });
            }
        }
    }

    _onKeyDown(e) {
        if (!this._active || !this.isGalaxyMode()) return;
        if (document.querySelector('.modal-overlay.active')) return;
        const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
        const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable);

        if (e.key === '/' && !isTyping) {
            e.preventDefault();
            if (this._searchInput) this._searchInput.focus();
            return;
        }
        if (e.key === 'Escape' && !isTyping) {
            if (this._warpTimers.length) {
                this.cancelWarp();
                return;
            }
            if (this._searchQuery) {
                this._setSearchQuery('');
                return;
            }
            if (this._flowMode) {
                this.toggleFlowMode(false);
                return;
            }
            if (this._lockedKey) {
                this._lockedKey = null;
                this._labelsDirty = true;
                this._renderInspector();
                this._requestStaticRedraw();
                return;
            }
            if (typeof window !== 'undefined' && window.Heartbeat && typeof window.Heartbeat.returnToVoid === 'function') {
                window.Heartbeat.returnToVoid();
            }
        }
    }

    _syncVibeCss() {
        if (!isBrowser || !this._root) return;
        const pal = this._palette || this._readPalette();
        const vibe = pal.vibe || 'aperture';
        this._root.setAttribute('data-vibe', vibe);
        if (this._root.style) {
            this._root.style.setProperty('--cg-vibe-accent', `rgb(${pal.ink[0]}, ${pal.ink[1]}, ${pal.ink[2]})`);
        }
    }

    setViewMode(mode) {
        if (mode !== 'galaxy' && mode !== 'ledger') return;
        if (this._viewMode === mode) return;
        this._viewMode = mode;
        _writePref(VIEW_STORAGE_KEY, mode);
        if (mode === 'ledger' && this._flowMode) {
            this.toggleFlowMode(false);
        }
        this._applyModeClasses();
        if (mode === 'galaxy' && this._active) {
            this._resizeCanvas();
            this._recomputeLayouts();
            void this._ensureRenderer();
            this._startLoop();
            this._requestStaticRedraw();
        } else {
            this._stopLoop();
        }
    }

    setLens(lens) {
        if (lens !== 'constellations' && lens !== 'orrery') return;
        if (this._lens === lens) return;
        this._lens = lens;
        _writePref(LENS_STORAGE_KEY, lens);
        this._morphTarget = lens === 'orrery' ? 1 : 0;
        if (this.isReducedMotion()) {
            this._morphPos = this._morphTarget;
        }
        this._lastInteractMs = performance.now();
        this._labelsDirty = true;
        this._activeSectorId = 'all';
        this._focusSector('all');
        this._applyModeClasses();
        this._renderObsTitle();
        this._renderSectorBar();
        this._requestStaticRedraw();
    }

    toggleFlowMode(forceState) {
        const next = typeof forceState === 'boolean' ? forceState : !this._flowMode;
        if (this._flowMode === next) return;
        this._flowMode = next;
        this._lastInteractMs = performance.now();
        this._labelsDirty = true;
        if (next) {
            this._lockedKey = null;
            this._renderInspector();
        }
        this._applyModeClasses();
        this._renderSectorBar();
        this._renderFlowDock();
        this._requestStaticRedraw();
    }

    _applyModeClasses() {
        if (!this._root || !this._stage) return;
        const isGalaxy = this.isGalaxyMode();
        this._root.classList.toggle('cg-mode-galaxy', isGalaxy);
        this._root.classList.toggle('cg-mode-ledger', !isGalaxy);
        this._stage.hidden = !isGalaxy;

        const viewToggle = document.getElementById('cg-view-toggle');
        if (viewToggle) {
            viewToggle.querySelectorAll('[data-cg-view]').forEach(b => {
                const on = b.dataset.cgView === this._viewMode;
                b.classList.toggle('is-active', on);
                b.setAttribute('aria-pressed', String(on));
            });
        }
        const lensSeg = document.getElementById('cg-lens-seg');
        if (lensSeg) {
            lensSeg.hidden = !isGalaxy;
            lensSeg.querySelectorAll('[data-cg-lens]').forEach(b => {
                const on = b.dataset.cgLens === this._lens;
                b.classList.toggle('is-active', on);
                b.setAttribute('aria-pressed', String(on));
            });
        }
        const flowBtn = document.getElementById('chapters-mode-flow');
        if (flowBtn) {
            flowBtn.classList.toggle('is-cg-flow-active', isGalaxy && this._flowMode);
            flowBtn.setAttribute('aria-pressed', String(isGalaxy && this._flowMode));
        }
        this._stage.classList.toggle('is-flow-mode', this._flowMode);
    }

    sync(payload) {
        if (!payload || !isBrowser) return;
        this._payload = payload;
        if (!this._ensureDom()) return;

        if (payload.justAddedChapter) {
            this._birthKey = String(payload.justAddedChapter).trim().toLowerCase();
            this._birthEndMs = performance.now() + 650;
        }

        const prevSubj = this._lastSubject;
        const subjChanged = prevSubj !== payload.subject;
        if (prevSubj && subjChanged) {
            this._lockedKey = null;
            this._hoveredKey = null;
            this._activeSectorId = 'all';
            this._flowPath = [];
            this._setSearchQuery('');
            this._resetCameraTargets(true);
        } else if (payload.renamedChapter && payload.renamedChapter.from && payload.renamedChapter.to) {
            const oldKey = String(payload.renamedChapter.from).trim().toLowerCase();
            const newKey = String(payload.renamedChapter.to).trim().toLowerCase();
            if (oldKey && newKey && oldKey !== newKey) {
                if (this._lockedKey === oldKey) this._lockedKey = newKey;
                if (this._hoveredKey === oldKey) this._hoveredKey = newKey;
                if (Array.isArray(this._flowPath) && this._flowPath.length) {
                    const seen = new Set();
                    this._flowPath = this._flowPath
                        .map(k => (k === oldKey ? newKey : k))
                        .filter(k => (seen.has(k) ? false : (seen.add(k), true)));
                }
            }
        }
        this._lastSubject = payload.subject;

        this._buildNodes();
        this._recomputeLayouts();
        this._syncLabelPool();
        this._labelsDirty = true;
        this._renderObsTitle();
        this._renderSectorBar();
        this._renderGhostPill();
        this._renderEmptyState();
        this._renderInspector();
        this._renderFlowDock();
        this._applyModeClasses();

        if (this._renderer) {
            this._renderer.rebuild(this._rendererPayload());
        } else {
            void this._ensureRenderer();
        }

        if (this._active && this.isGalaxyMode()) {
            this._resizeCanvas();
            this._requestStaticRedraw();
        }
    }

    _buildNodes() {
        const subj = this._payload.subject;
        const list = Array.isArray(this._payload.chapters) ? this._payload.chapters : [];
        const nodes = [];
        const byKey = new Map();

        for (const raw of list) {
            const key = String(raw.name || '').trim().toLowerCase();
            if (!key || byKey.has(key)) continue;
            let weight = 0.5;
            try {
                weight = resolveChapterWeight(raw.name, raw.weightMaps || undefined).weight;
            } catch (_) {}
            const unit = classifyChapterUnit(subj, raw.name, !!raw.isMock, raw.weightMaps);
            const qCount = raw.qCount || 0;
            const starR = 5.0 + _clamp(weight, 0.2, 1.2) * 3.9 + Math.min(2.0, Math.log2(qCount + 1) * 0.38);
            const h = _hashStr(`${subj}::${key}`);

            const node = {
                key,
                name: raw.name,
                shortName: abbreviateChapterName(raw.name, 14),
                qCount,
                solved: raw.solved || 0,
                attempted: raw.attempted || 0,
                correct: raw.correct || 0,
                hitPct: raw.hitPct || 0,
                doneFrac: _clamp(raw.doneFrac || 0, 0, 1),
                health: Number.isFinite(raw.health) ? raw.health : 50,
                dueErrors: raw.dueErrors || 0,
                dueFlashcards: raw.dueFlashcards || 0,
                flashcardCount: raw.flashcardCount || 0,
                flashcardRecall: raw.flashcardRecall ?? null,
                flowCount: raw.flowCount || 0,
                isMock: !!raw.isMock,
                weight,
                weightMaps: raw.weightMaps || null,
                unit,
                starR,
                phase: (h % 6283) / 1000,
                ringTilt: ((h >> 8) % 60 - 30) * (Math.PI / 180),
                cx: 0, cy: 0,
                ox: 0, oy: 0,
                x: 0, y: 0,
                c3: [0, 0, 0],
                o3: [0, 0, 0],
                x3: 0, y3: 0, z3: 0,
                spireH: 0.35,
                sx: 0, sy: 0,
                hoverSpring: 0,
            };
            nodes.push(node);
            byKey.set(key, node);
        }

        this._nodes = nodes;
        this._nodeByKey = byKey;
        this._flowPath = this._flowPath.filter(k => byKey.has(k));
        if (this._lockedKey && !byKey.has(this._lockedKey)) this._lockedKey = null;
        if (this._hoveredKey && !byKey.has(this._hoveredKey)) this._hoveredKey = null;
        if (this._searchQuery) this._recomputeSearchMatches();
    }

    _recomputeLayouts() {
        const aspect = (this._stageW > 0 && this._stageH > 0)
            ? _clamp((this._stageW / this._stageH) * 0.88, 0.82, 1.32)
            : 1.15;

        this._constLayout = computeConstellationLayout(this._nodes, this._payload.subject, { aspect, radius: WORLD_RADIUS });
        this._orreryLayout = computeOrreryLayout(this._nodes, this._payload.subject, { aspect });
        this._layout3D = computeChapter3DLayouts(this._nodes, this._payload.subject, this._constLayout, this._orreryLayout);

        for (const nd of this._nodes) {
            const cp = this._constLayout.positions.get(nd.key);
            const op = this._orreryLayout.positions.get(nd.key);
            const d3 = this._layout3D.byKey.get(nd.key);
            nd.cx = cp ? cp.x : 0;
            nd.cy = cp ? cp.y : 0;
            nd.ox = op ? op.x : nd.cx;
            nd.oy = op ? op.y : nd.cy;
            nd.x = _lerp(nd.cx, nd.ox, this._morphPos);
            nd.y = _lerp(nd.cy, nd.oy, this._morphPos);
            if (d3) {
                nd.c3 = d3.constPos;
                nd.o3 = d3.orreryPos;
                nd.spireH = d3.spireH;
                nd.x3 = _lerp(nd.c3[0], nd.o3[0], this._morphPos);
                nd.y3 = _lerp(nd.c3[1], nd.o3[1], this._morphPos);
                nd.z3 = _lerp(nd.c3[2], nd.o3[2], this._morphPos);
            }
        }
        this._updateBaseDist();
    }

    _updateBaseDist() {
        if (!this._stageW || !this._stageH || !this._layout3D) return;
        const b = this._layout3D.bounds3D;
        const aspect = Math.max(0.4, this._stageW / this._stageH);
        const tanHalfY = Math.tan((FOV_DEG * Math.PI) / 360);
        const tanHalfX = tanHalfY * aspect;
        const pitch = this._lens === 'orrery' ? 0.90 : 0.96;
        const distW = b.rx / (tanHalfX * 0.72);
        const distH = (b.rz * Math.sin(pitch) + 0.65) / (tanHalfY * 0.76);
        const prevBase = this._baseDist || 11.2;
        const nextBase = _clamp(Math.max(distW, distH), 6.2, 17.5);
        this._baseDist = nextBase;
        if (this._activeSectorId === 'all' && Math.abs(this._cam.targetDist - prevBase) < 0.15) {
            this._cam.targetDist = nextBase;
            this._cam.dist = nextBase;
        }
        this._syncCamDebugFields();
    }

    _resetCameraTargets(immediate = false) {
        const pitch = this._lens === 'orrery' ? 0.90 : 0.96;
        const dist = this._baseDist || 11.2;
        this._cam.targetYaw = 0.08;
        this._cam.targetPitch = pitch;
        this._cam.targetDist = dist;
        this._cam.targetPanX = 0;
        this._cam.targetPanY = 0;
        this._cam.targetPanZ = 0;
        this._cam.velYaw = 0;
        this._cam.velPitch = 0;
        if (immediate || this.isReducedMotion()) {
            this._cam.yaw = 0.08;
            this._cam.pitch = pitch;
            this._cam.dist = dist;
            this._cam.panX = 0;
            this._cam.panY = 0;
            this._cam.panZ = 0;
            this._camSpringing = false;
        } else {
            this._camSpringing = true;
        }
        this._syncCamDebugFields();
    }

    _syncCamDebugFields() {
        this._cam.zoom = Number((this._baseDist / Math.max(0.5, this._cam.dist)).toFixed(3));
        this._cam.x = this._cam.panX * WORLD_TO_3D;
        this._cam.y = this._cam.panZ * WORLD_TO_3D;
    }

    _resizeCanvas() {
        if (!this._stage || !this._canvas) return;
        const rect = this._stage.getBoundingClientRect();
        const w = Math.max(1, Math.round(rect.width));
        const h = Math.max(1, Math.round(rect.height));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const changed = w !== this._stageW || h !== this._stageH || dpr !== this._dpr;
        this._stageW = w;
        this._stageH = h;
        this._dpr = dpr;
        if (changed) {
            this._recomputeLayouts();
            if (this._renderer) {
                this._renderer.resize(w, h, dpr);
                this._renderer.rebuild(this._rendererPayload());
            }
            this._labelsDirty = true;
        }
    }

    _renderObsTitle() {
        if (!this._obsTitleEl) return;
        const subj = String(this._payload.subject || 'physics').toUpperCase();
        const lensName = this._lens === 'orrery' ? 'URGENCY ORRERY' : 'CONSTELLATION ATLAS';
        const chCount = this._nodes.length;
        let totalQ = 0, attempted = 0, correct = 0;
        for (const nd of this._nodes) {
            totalQ += nd.qCount;
            attempted += nd.attempted;
            correct += nd.correct;
        }
        const hitPct = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
        this._obsTitleEl.innerHTML = `
            <span class="cg-obs-rule" aria-hidden="true"></span>
            <span class="cg-obs-kicker">${_escHtml(subj)} // ${lensName}</span>
            <span class="cg-obs-sep" aria-hidden="true">·</span>
            <span class="cg-obs-stat">${chCount} CH · ${totalQ} Q · ${hitPct}% HIT</span>
            <span class="cg-obs-rule" aria-hidden="true"></span>
        `;
    }

    _syncLabelPool() {
        if (!this._labelsLayer) return;
        const existing = this._labelEls;
        const nextKeys = new Set(this._nodes.map(n => n.key));

        for (const [k, el] of existing.entries()) {
            if (!nextKeys.has(k)) {
                el.remove();
                existing.delete(k);
            }
        }

        for (const nd of this._nodes) {
            let el = existing.get(nd.key);
            if (!el) {
                el = document.createElement('button');
                el.type = 'button';
                el.className = 'cg-label';
                el.dataset.cgKey = nd.key;
                el.innerHTML = `<span class="cg-lbl-name"></span><span class="cg-lbl-meta"></span>`;
                el._nameEl = el.querySelector('.cg-lbl-name');
                el._metaEl = el.querySelector('.cg-lbl-meta');
                el._tx = null;
                el._tier = null;
                el._dim = null;
                el._hov = null;
                el._lck = null;
                el._flw = null;
                el._flwOrd = null;
                el._txt = null;
                this._labelsLayer.appendChild(el);
                existing.set(nd.key, el);
            }
            el._fullText = nd.name;
            el._shortText = nd.shortName;
            const nameEl = el._nameEl;
            const metaEl = el._metaEl;
            if (nameEl && nameEl.textContent !== nd.name) nameEl.textContent = nd.name;
            if (metaEl) {
                const fcMeta = nd.dueFlashcards > 0 ? `${nd.dueFlashcards} FC` : '';
                const baseMeta = nd.dueErrors > 0 ? `${nd.dueErrors} DUE` : (nd.qCount > 0 ? `${nd.hitPct}%` : '');
                const nextMeta = [baseMeta, fcMeta].filter(Boolean).join(' · ');
                if (metaEl.textContent !== nextMeta) metaEl.textContent = nextMeta;
            }
            el.setAttribute('aria-label', `${nd.name}, ${nd.qCount} questions, ${nd.hitPct}% hit rate, health ${Math.round(nd.health)}%`);
            el.classList.toggle('is-mock', nd.isMock);
            el.classList.toggle('is-crit', nd.qCount > 0 && (nd.dueErrors > 0 || (nd.health < 45 && nd.hitPct < 60)));
            el.classList.toggle('is-untouched', nd.qCount === 0);

            if (nameEl) nameEl.textContent = nd.shortName;
            const shortMeasured = el.offsetWidth;
            if (nameEl) nameEl.textContent = nd.name;
            const fullMeasured = el.offsetWidth;
            const hMeasured = el.offsetHeight;
            el._shortW = Math.max(36, shortMeasured || Math.min(148, (nd.shortName.length * 7.2) + 32));
            el._fullW = Math.max(el._shortW, fullMeasured || Math.min(220, (nd.name.length * 7.2) + 36));
            el._labelH = Math.max(20, hMeasured || 22);
            el._txt = nd.name;
        }
        this._labelsDirty = true;
    }

    _remeasureLabels() {
        if (!this._labelsLayer || !this._stage || this._stage.hidden) return;
        for (const nd of this._nodes) {
            const el = this._labelEls.get(nd.key);
            if (!el || !el._nameEl) continue;
            const prevTxt = el._nameEl.textContent;
            el._nameEl.textContent = nd.shortName;
            const shortMeasured = el.offsetWidth;
            el._nameEl.textContent = nd.name;
            const fullMeasured = el.offsetWidth;
            const hMeasured = el.offsetHeight;
            if (prevTxt !== nd.name) el._nameEl.textContent = prevTxt;
            if (shortMeasured > 0) el._shortW = Math.max(36, shortMeasured + 4);
            if (fullMeasured > 0) el._fullW = Math.max(el._shortW, fullMeasured + 4);
            if (hMeasured > 0) el._labelH = Math.max(20, hMeasured);
        }
        this._labelsDirty = true;
    }

    _renderSectorBar() {
        if (!this._sectorBar) return;
        const show = this.isGalaxyMode() && this._lens === 'constellations' && !this._flowMode && this._nodes.length > 0;
        this._sectorBar.hidden = !show;
        if (!show) return;

        const sectors = (this._constLayout && this._constLayout.sectors) || [];
        let html = `<button type="button" class="cg-sector-pill${this._activeSectorId === 'all' ? ' is-active' : ''}" data-cg-sector="all">All <span class="cg-sector-cnt">${this._nodes.length}</span></button>`;
        for (const s of sectors) {
            const on = this._activeSectorId === s.id;
            html += `<button type="button" class="cg-sector-pill${on ? ' is-active' : ''}" data-cg-sector="${_escHtml(s.id)}">${_escHtml(s.label)} <span class="cg-sector-cnt">${s.count}</span></button>`;
        }
        this._sectorBar.innerHTML = html;
    }

    _renderGhostPill() {
        if (!this._ghostPillEl) return;
        const g = this._payload.ghostCount || 0;
        this._ghostPillEl.hidden = g <= 0;
        if (g > 0) {
            this._ghostPillEl.textContent = `👻 ${g} GHOST · PURGE`;
        }
    }

    _renderEmptyState() {
        if (!this._emptyEl) return;
        this._emptyEl.hidden = this._nodes.length > 0;
    }

    _renderInspector() {
        if (!this._inspectorEl) return;
        if (this._flowMode || !this._nodes.length) {
            this._inspectorEl.hidden = true;
            return;
        }
        const key = this._lockedKey || this._hoveredKey;
        const nd = key ? this._nodeByKey.get(key) : null;
        if (!nd) {
            this._inspectorEl.hidden = true;
            return;
        }
        const isLocked = key === this._lockedKey;
        this._inspectorEl.hidden = false;
        this._inspectorEl.classList.toggle('is-locked', isLocked);
        const healthRounded = Math.round(nd.health);
        const untouched = nd.qCount === 0 || (nd.attempted === 0 && nd.solved === 0);
        const critical = !untouched && (nd.dueErrors > 0 || (nd.health < 45 && nd.hitPct < 60));
        const mastered = !untouched && !critical && nd.health >= 75 && (nd.doneFrac >= 0.7 || nd.hitPct >= 80);
        const statusLabel = untouched ? 'UNCHARTED' : (critical ? 'CRITICAL' : (mastered ? 'READY' : 'ACTIVE'));
        const statusCls = untouched ? 'is-rest' : (critical ? 'is-crit' : (mastered ? 'is-ok' : 'is-active'));
        const compPct = Math.round(_clamp(nd.doneFrac, 0, 1) * 100);
        const dueCol = nd.dueErrors > 0
            ? `<div class="cg-ins-metric is-crit"><span class="cg-ins-m-lbl">DUE</span><span class="cg-ins-m-val">${nd.dueErrors}</span></div>`
            : '';
        const fcCol = nd.flashcardCount > 0
            ? `<div class="cg-ins-metric ${nd.dueFlashcards > 0 ? 'is-crit' : 'is-active'}"><span class="cg-ins-m-lbl">CARDS</span><span class="cg-ins-m-val">${nd.dueFlashcards > 0 ? `${nd.dueFlashcards} DUE` : nd.flashcardCount}</span></div>`
            : '';
        const renameActionHtml = nd.isMock
            ? ''
            : `<button type="button" class="cg-ins-btn" data-cg-act="rename" aria-label="Rename ${_escHtml(nd.name)}">Rename</button>`;
        const actionsHtml = isLocked ? `
            <div class="cg-ins-actions">
                <button type="button" class="cg-ins-btn is-primary" data-cg-act="open">Enter Chapter →</button>
                <button type="button" class="cg-ins-btn" data-cg-act="deck">Deck${nd.dueFlashcards > 0 ? ` (${nd.dueFlashcards})` : ''}</button>
                <button type="button" class="cg-ins-btn" data-cg-act="flow">+ Flow</button>
                ${renameActionHtml}
                <button type="button" class="cg-ins-btn is-danger" data-cg-act="purge" aria-label="Purge ${_escHtml(nd.name)}">Purge</button>
                <button type="button" class="cg-ins-close" data-cg-act="close" aria-label="Deselect">&times;</button>
            </div>` : '';

        this._inspectorEl.innerHTML = `
            <div class="cg-ins-top">
                <span class="cg-ins-wt">WT ${nd.weight.toFixed(1)}</span>
                <span class="cg-ins-unit">${_escHtml(nd.unit.label.toUpperCase())}</span>
                <span class="cg-ins-tag ${statusCls}">${statusLabel}</span>
            </div>
            <div class="cg-ins-name">${_escHtml(nd.name)}</div>
            <div class="cg-ins-metrics${nd.dueErrors > 0 ? ' has-due' : ''}">
                <div class="cg-ins-metric"><span class="cg-ins-m-lbl">QUESTIONS</span><span class="cg-ins-m-val">${nd.qCount}</span></div>
                <div class="cg-ins-metric"><span class="cg-ins-m-lbl">HIT RATE</span><span class="cg-ins-m-val">${nd.hitPct}%</span></div>
                <div class="cg-ins-metric"><span class="cg-ins-m-lbl">RESOLVED</span><span class="cg-ins-m-val">${nd.solved}/${nd.qCount}</span></div>
                <div class="cg-ins-metric ${statusCls}"><span class="cg-ins-m-lbl">HEALTH</span><span class="cg-ins-m-val">${healthRounded}%</span></div>
                ${dueCol}
                ${fcCol}
            </div>
            <div class="cg-ins-bar"><div class="cg-ins-bar-fill ${statusCls}" style="width:${compPct}%"></div></div>
            ${actionsHtml}
        `;
    }

    _renderFlowDock() {
        if (!this._flowDockEl) return;
        if (!this._flowMode || !this.isGalaxyMode()) {
            this._flowDockEl.hidden = true;
            return;
        }
        this._flowDockEl.hidden = false;

        let totalQ = 0;
        const chipsHtml = this._flowPath.map((k, idx) => {
            const nd = this._nodeByKey.get(k);
            if (!nd) return '';
            totalQ += nd.flowCount;
            const num = String(idx + 1).padStart(2, '0');
            return `<button type="button" class="cg-flow-chip" data-cg-flow-remove="${_escHtml(k)}" title="Remove ${_escHtml(nd.name)}">
                <span class="cg-flow-idx">${num}</span>
                <span>${_escHtml(nd.shortName)}</span>
                <span class="cg-flow-q">${nd.flowCount}</span>
                <span aria-hidden="true">&times;</span>
            </button>`;
        }).join('');

        const emptyMsg = `<span class="cg-flow-hint">Tap crystal spires to plot your Flow trajectory</span>`;
        this._flowDockEl.innerHTML = `
            <div class="cg-flow-head">
                <span class="cg-flow-kicker">FLOW TRAJECTORY · ${this._flowPath.length} SELECTED · ${totalQ} ELIGIBLE Q</span>
                <div class="cg-flow-tools">
                    <button type="button" class="cg-flow-tool" data-cg-flow-act="all">All Eligible</button>
                    <button type="button" class="cg-flow-tool" data-cg-flow-act="clear">Clear</button>
                    <button type="button" class="cg-flow-tool" data-cg-flow-act="list">List</button>
                    <button type="button" class="cg-flow-tool" data-cg-flow-act="done">Done</button>
                </div>
            </div>
            <div class="cg-flow-row">
                <div class="cg-flow-chips">${chipsHtml || emptyMsg}</div>
                <button type="button" class="cg-flow-launch" data-cg-flow-act="launch"${totalQ === 0 ? ' disabled' : ''}>Launch Flow →</button>
            </div>
        `;
    }

    _setSearchQuery(q) {
        this._searchQuery = String(q || '');
        if (this._searchInput && this._searchInput.value !== this._searchQuery) {
            this._searchInput.value = this._searchQuery;
        }
        if (this._searchClearBtn) this._searchClearBtn.hidden = !this._searchQuery.trim();
        this._recomputeSearchMatches();
        this._lastInteractMs = performance.now();
        this._labelsDirty = true;
        this._requestStaticRedraw();
    }

    _recomputeSearchMatches() {
        this._searchMatches.clear();
        this._topSearchKey = null;
        const q = _normText(this._searchQuery);
        if (!q) {
            if (this._searchCountEl) this._searchCountEl.hidden = true;
            return;
        }
        let bestScore = -1;
        for (const nd of this._nodes) {
            const hay = _normText(`${nd.name} ${nd.shortName} ${nd.unit.label}`);
            let score = 0;
            if (hay.startsWith(q)) score = 3;
            else if (hay.includes(' ' + q)) score = 2;
            else if (hay.includes(q)) score = 1;
            if (score > 0) {
                this._searchMatches.add(nd.key);
                if (score > bestScore || (score === bestScore && nd.weight > (this._nodeByKey.get(this._topSearchKey)?.weight || 0))) {
                    bestScore = score;
                    this._topSearchKey = nd.key;
                }
            }
        }
        if (this._searchCountEl) {
            this._searchCountEl.hidden = false;
            this._searchCountEl.textContent = `${this._searchMatches.size}/${this._nodes.length}`;
        }
    }

    _focusSector(sectorId) {
        this._activeSectorId = sectorId || 'all';
        this._renderSectorBar();
        if (!sectorId || sectorId === 'all' || this._lens !== 'constellations') {
            this._resetCameraTargets(false);
        } else {
            const sec = (this._constLayout?.sectors || []).find(s => s.id === sectorId);
            if (sec) {
                const secNodes = this._nodes.filter(nd => nd.unit.id === sectorId);
                let sx = 0, sy = 0, sz = 0;
                for (const nd of secNodes) { sx += nd.c3[0]; sy += nd.c3[1]; sz += nd.c3[2]; }
                const cnt = Math.max(1, secNodes.length);
                this._cam.targetPanX = secNodes.length ? sx / cnt : (sec.cx / WORLD_TO_3D);
                this._cam.targetPanY = secNodes.length ? sy / cnt : 0;
                this._cam.targetPanZ = secNodes.length ? sz / cnt : (sec.cy / WORLD_TO_3D);
                this._cam.targetDist = _clamp(this._baseDist * 0.56, 3.8, this._baseDist * 0.78);
                this._cam.targetPitch = 0.78;
                this._cam.targetYaw = Math.atan2(this._cam.targetPanX, this._cam.targetPanZ) * 0.35;
                if (this.isReducedMotion()) {
                    this._cam.panX = this._cam.targetPanX;
                    this._cam.panY = this._cam.targetPanY;
                    this._cam.panZ = this._cam.targetPanZ;
                    this._cam.dist = this._cam.targetDist;
                    this._cam.pitch = this._cam.targetPitch;
                    this._cam.yaw = this._cam.targetYaw;
                    this._camSpringing = false;
                } else {
                    this._camSpringing = true;
                }
            }
        }
        this._syncCamDebugFields();
        this._lastInteractMs = performance.now();
        this._labelsDirty = true;
        this._requestStaticRedraw();
    }

    _zoomAroundCenter(factor) {
        const nextDist = _clamp(this._cam.targetDist / Math.max(0.25, factor), this._baseDist * 0.36, this._baseDist * 1.65);
        this._cam.targetDist = nextDist;
        if (this.isReducedMotion()) {
            this._cam.dist = nextDist;
        } else {
            this._camSpringing = true;
        }
        this._syncCamDebugFields();
        this._lastInteractMs = performance.now();
        this._labelsDirty = true;
        this._requestStaticRedraw();
    }

    _projectFallback(wx, wy, wz) {
        const cam = this._cam;
        const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
        const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
        const eyeX = cam.panX + cam.dist * cp * sy;
        const eyeY = cam.panY + cam.dist * sp;
        const eyeZ = cam.panZ + cam.dist * cp * cy;
        let fx = cam.panX - eyeX, fy = cam.panY - eyeY, fz = cam.panZ - eyeZ;
        const fl = Math.hypot(fx, fy, fz) || 1;
        fx /= fl; fy /= fl; fz /= fl;
        let rx = -fz, ry = 0, rz = fx;
        const rl = Math.hypot(rx, rz) || 1;
        rx /= rl; rz /= rl;
        const ux = ry * fz - rz * fy;
        const uy = rz * fx - rx * fz;
        const uz = rx * fy - ry * fx;
        const dx = wx - eyeX, dy = wy - eyeY, dz = wz - eyeZ;
        const cx = dx * rx + dy * ry + dz * rz;
        const cyCam = dx * ux + dy * uy + dz * uz;
        const cz = dx * fx + dy * fy + dz * fz;
        if (cz <= 0.15) return { x: this._stageW * 0.5, y: this._stageH * 0.5 };
        const focal = (Math.max(1, this._stageH) * 0.5) / Math.tan((FOV_DEG * Math.PI) / 360);
        return {
            x: (this._stageW || 800) * 0.5 + (cx / cz) * focal,
            y: (this._stageH || 600) * 0.5 - (cyCam / cz) * focal,
        };
    }

    _project3D(x3, y3, z3) {
        if (this._renderer && typeof this._renderer.projectToScreen === 'function') {
            this._renderer.updateCamera(this._cam);
            return this._renderer.projectToScreen(x3, y3, z3) || { x: -9999, y: -9999 };
        }
        return this._projectFallback(x3, y3, z3);
    }

    _worldToScreen(wx, wy, y3Opt = 0) {
        for (let i = 0; i < this._nodes.length; i++) {
            const nd = this._nodes[i];
            if (Math.abs(wx - nd.x) < 0.05 && Math.abs(wy - nd.y) < 0.05) {
                return this._project3D(nd.x3, nd.y3 + nd.spireH * 0.4, nd.z3);
            }
        }
        return this._project3D(wx / WORLD_TO_3D, y3Opt, wy / WORLD_TO_3D);
    }

    _hitTest(sx, sy, isTouch) {
        if (this._renderer && this._canvas && typeof this._renderer.pickAt === 'function') {
            const rect = this._canvas.getBoundingClientRect();
            const idx = this._renderer.pickAt(rect.left + sx, rect.top + sy);
            if (idx >= 0 && this._nodes[idx]) return this._nodes[idx];
        }
        const hitPad = isTouch ? 24 : 18;
        let best = null;
        let bestD = Infinity;
        for (const nd of this._nodes) {
            const p = this._project3D(nd.x3, nd.y3 + nd.spireH * 0.4, nd.z3);
            const d = Math.hypot(sx - p.x, sy - p.y);
            if (d <= hitPad && d < bestD) {
                bestD = d;
                best = nd;
            }
        }
        return best;
    }

    _setHoveredKey(key) {
        if (this._hoveredKey === key) return;
        this._hoveredKey = key;
        this._lastInteractMs = performance.now();
        this._labelsDirty = true;
        if (key && window.FX?.wantHoverSound?.()) {
            try { window.FX.sound('hover'); } catch (_) {}
        }
        this._renderInspector();
        this._requestStaticRedraw();
    }

    _toggleFlowChapter(key) {
        const idx = this._flowPath.indexOf(key);
        if (idx >= 0) this._flowPath.splice(idx, 1);
        else this._flowPath.push(key);
        this._lastInteractMs = performance.now();
        this._labelsDirty = true;
        if (window.FX?.wantHaptic?.()) {
            try { window.FX.haptic('tap'); } catch (_) {}
        }
        this._renderFlowDock();
        this._requestStaticRedraw();
    }

    _handleStarActivate(nd, shiftKey, isTouch) {
        if (!nd) return;
        this._lastInteractMs = performance.now();
        if (shiftKey && !this._flowMode) {
            this.toggleFlowMode(true);
        }
        if (this._flowMode) {
            this._toggleFlowChapter(nd.key);
            return;
        }
        if (isTouch) {
            if (this._lockedKey === nd.key) {
                this._openStar(nd);
            } else {
                this._lockedKey = nd.key;
                this._labelsDirty = true;
                if (window.FX?.wantHaptic?.()) {
                    try { window.FX.haptic('tap'); } catch (_) {}
                }
                this._renderInspector();
                this._requestStaticRedraw();
            }
            return;
        }
        this._openStar(nd);
    }

    _openStar(nd) {
        if (!nd) return;
        const onOpen = this._payload.callbacks?.onOpenChapter;
        if (typeof onOpen !== 'function') return;
        this.warpToChapter(nd.name, () => onOpen(nd.name));
    }

    // ── Pointer & Wheel Handlers (3D Orbit, Pinch Zoom, Tap Picking) ────────
    _onPointerDown(e) {
        this._lastPointerType = e.pointerType || 'mouse';
        if (e.button && e.button !== 0) return;
        try { this._canvas.setPointerCapture(e.pointerId); } catch (_) {}
        const rect = this._stage.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        this._pointers.set(e.pointerId, { sx, sy, t: performance.now() });
        this._lastInteractMs = performance.now();
        this._cam.velYaw = 0;
        this._cam.velPitch = 0;
        this._camSpringing = false;

        if (this._pointers.size === 1) {
            this._drag = {
                id: e.pointerId,
                startSx: sx,
                startSy: sy,
                lastSx: sx,
                lastSy: sy,
                moved: false,
                samples: [{ sx, sy, t: performance.now() }],
            };
            this._pinch = null;
        } else if (this._pointers.size === 2) {
            const pts = Array.from(this._pointers.values());
            const dist = Math.max(10, Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy));
            this._pinch = {
                startDist: dist,
                startCamDist: this._cam.dist,
            };
            this._drag = null;
        }
    }

    _onPointerMove(e) {
        this._lastPointerType = e.pointerType || 'mouse';
        const rect = this._stage.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;

        if (e.pointerType !== 'touch' && this._pointers.size === 0) {
            const hit = this._hitTest(sx, sy, false);
            this._canvas.style.cursor = hit ? 'pointer' : 'grab';
            this._setHoveredKey(hit ? hit.key : null);
            return;
        }

        if (!this._pointers.has(e.pointerId)) return;
        this._pointers.set(e.pointerId, { sx, sy, t: performance.now() });

        if (this._pinch && this._pointers.size >= 2) {
            const pts = Array.from(this._pointers.values());
            const dist = Math.max(10, Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy));
            const nextDist = _clamp(
                this._pinch.startCamDist * (this._pinch.startDist / dist),
                this._baseDist * 0.36,
                this._baseDist * 1.65
            );
            this._cam.dist = nextDist;
            this._cam.targetDist = nextDist;
            this._syncCamDebugFields();
            this._lastInteractMs = performance.now();
            this._labelsDirty = true;
            this._requestStaticRedraw();
            return;
        }

        if (this._drag && this._drag.id === e.pointerId) {
            const totalDx = sx - this._drag.startSx;
            const totalDy = sy - this._drag.startSy;
            if (!this._drag.moved && Math.hypot(totalDx, totalDy) > 8) {
                this._drag.moved = true;
                this._canvas.style.cursor = 'grabbing';
            }
            if (this._drag.moved) {
                const dx = sx - this._drag.lastSx;
                const dy = sy - this._drag.lastSy;
                this._drag.lastSx = sx;
                this._drag.lastSy = sy;
                this._cam.targetYaw -= dx * 0.0065;
                this._cam.targetPitch = _clamp(this._cam.targetPitch + dy * 0.0052, 0.24, 1.38);
                this._cam.yaw = this._cam.targetYaw;
                this._cam.pitch = this._cam.targetPitch;
                const now = performance.now();
                this._lastInteractMs = now;
                this._labelsDirty = true;
                this._drag.samples.push({ sx, sy, t: now });
                if (this._drag.samples.length > 5) this._drag.samples.shift();
                this._requestStaticRedraw();
            }
        }
    }

    _onPointerUp(e) {
        const rect = this._stage.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        this._pointers.delete(e.pointerId);
        try { this._canvas.releasePointerCapture(e.pointerId); } catch (_) {}

        if (this._pinch) {
            if (this._pointers.size < 2) this._pinch = null;
            return;
        }

        if (this._drag && this._drag.id === e.pointerId) {
            const drag = this._drag;
            this._drag = null;
            this._canvas.style.cursor = 'grab';
            this._lastInteractMs = performance.now();

            if (!drag.moved) {
                const isTouch = e.pointerType === 'touch';
                const hit = this._hitTest(sx, sy, isTouch);
                if (hit) {
                    this._handleStarActivate(hit, e.shiftKey, isTouch);
                } else if (this._lockedKey) {
                    this._lockedKey = null;
                    this._labelsDirty = true;
                    this._renderInspector();
                    this._requestStaticRedraw();
                }
            } else {
                const samples = drag.samples;
                if (samples.length >= 2 && !this.isReducedMotion()) {
                    const first = samples[0];
                    const last = samples[samples.length - 1];
                    const dt = Math.max(0.016, (last.t - first.t) / 1000);
                    this._cam.velYaw = _clamp(-((last.sx - first.sx) / dt) * 0.0065, -2.6, 2.6);
                    this._cam.velPitch = _clamp(((last.sy - first.sy) / dt) * 0.0052, -1.8, 1.8);
                    this._camSpringing = true;
                }
                this._labelsDirty = true;
                this._requestStaticRedraw();
            }
        }
    }

    _onWheel(e) {
        if (!this._active || !this.isGalaxyMode()) return;
        e.preventDefault();
        const factor = Math.exp(e.deltaY * 0.0012);
        const nextDist = _clamp(
            this._cam.targetDist * factor,
            this._baseDist * 0.36,
            this._baseDist * 1.65
        );
        this._cam.targetDist = nextDist;
        if (this.isReducedMotion()) {
            this._cam.dist = nextDist;
        } else {
            this._camSpringing = true;
        }
        this._syncCamDebugFields();
        this._lastInteractMs = performance.now();
        this._labelsDirty = true;
        this._requestStaticRedraw();
    }

    // ── View Lifecycle & Interruptible Warp ─────────────────────────────────
    onEnterView(opts = {}) {
        if (!this._ensureDom()) return;
        this._active = true;
        this.cancelWarp();
        this._palette = this._readPalette();
        this._syncVibeCss();
        this._applyModeClasses();

        if (!this.isGalaxyMode()) {
            this._stopLoop();
            return;
        }

        this._resizeCanvas();
        this._remeasureLabels();
        this._lastInteractMs = performance.now();
        this._labelsDirty = true;

        const retName = opts && opts.returnFromChapter;
        const retKey = retName ? String(retName).trim().toLowerCase() : null;
        const retNode = retKey ? this._nodeByKey.get(retKey) : null;
        const fromVoid = Boolean(opts && opts.fromVoid);

        if (fromVoid && !this.isReducedMotion()) {
            this._openMix = 0.08;
            this._targetOpenMix = 1.0;
        } else {
            this._openMix = 1.0;
            this._targetOpenMix = 1.0;
        }

        if (retNode && !this.isReducedMotion()) {
            this._arrivalKey = retKey;
            this._arrivalEndMs = performance.now() + 620;
            this._activeSectorId = 'all';
            this._resetCameraTargets(false);
            this._cam.panX = retNode.c3[0] * 0.38;
            this._cam.panZ = retNode.c3[2] * 0.38;
            this._cam.dist = this._baseDist * 0.78;
            this._camSpringing = true;
        } else {
            this._resetCameraTargets(true);
        }

        void this._ensureRenderer();
        this._renderObsTitle();
        this._renderSectorBar();
        this._startLoop();
        this._requestStaticRedraw();
    }

    onLeaveView() {
        this._active = false;
        if (this._warpPhase !== 'exiting') {
            this.cancelWarp();
        }
        this._stopLoop();
    }

    cancelWarp() {
        this._warpSeq++;
        this._warpPhase = 'idle';
        while (this._warpTimers.length) {
            clearTimeout(this._warpTimers.pop());
        }
        if (this._warpVeil) {
            this._warpVeil.classList.remove('is-diving', 'is-exiting');
            this._warpVeil.hidden = true;
        }
    }

    warpToChapter(chapterName, onComplete) {
        const key = String(chapterName || '').trim().toLowerCase();
        const nd = this._nodeByKey.get(key);
        const seq = ++this._warpSeq;
        while (this._warpTimers.length) clearTimeout(this._warpTimers.pop());

        if (!this.isGalaxyMode() || !this._active || this.isReducedMotion() || !this._warpVeil || !nd) {
            this._warpPhase = 'idle';
            if (typeof onComplete === 'function') onComplete();
            return;
        }

        const scr = this._project3D(nd.x3, nd.y3 + nd.spireH * 0.4, nd.z3);
        const rect = this._stage ? this._stage.getBoundingClientRect() : { left: 0, top: 0 };
        const vx = ((rect.left + scr.x) / Math.max(1, window.innerWidth)) * 100;
        const vy = ((rect.top + scr.y) / Math.max(1, window.innerHeight)) * 100;
        const rgb = this._subjectRgb();

        this._warpPhase = 'diving';
        this._warpVeil.style.setProperty('--warp-x', `${vx.toFixed(1)}%`);
        this._warpVeil.style.setProperty('--warp-y', `${vy.toFixed(1)}%`);
        this._warpVeil.style.setProperty('--warp-color', `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.28)`);
        this._warpVeil.hidden = false;
        this._warpVeil.classList.remove('is-exiting');
        void this._warpVeil.offsetWidth;
        this._warpVeil.classList.add('is-diving');

        this._cam.targetPanX = nd.x3 * 0.55;
        this._cam.targetPanZ = nd.z3 * 0.55;
        this._cam.targetDist = Math.max(this._baseDist * 0.45, this._cam.dist * 0.78);
        this._camSpringing = true;

        const t1 = setTimeout(() => {
            if (this._warpSeq !== seq) return;
            this._warpPhase = 'exiting';
            if (typeof onComplete === 'function') onComplete();
            if (!this._warpVeil) {
                this._warpPhase = 'idle';
                return;
            }
            this._warpVeil.classList.remove('is-diving');
            this._warpVeil.classList.add('is-exiting');
            const t2 = setTimeout(() => {
                if (this._warpSeq !== seq) return;
                this._warpPhase = 'idle';
                if (!this._warpVeil) return;
                this._warpVeil.classList.remove('is-exiting');
                this._warpVeil.hidden = true;
            }, 170);
            this._warpTimers.push(t2);
        }, 200);
        this._warpTimers.push(t1);
    }

    // ── Animation Loop & Rendering ──────────────────────────────────────────
    _isInteractive(now) {
        return this._camSpringing ||
            Math.abs(this._morphPos - this._morphTarget) > 0.001 ||
            Math.abs(this._openMix - this._targetOpenMix) > 0.002 ||
            this._pointers.size > 0 ||
            this._warpPhase !== 'idle' ||
            this._arrivalKey !== null ||
            this._birthKey !== null ||
            (now - this._lastInteractMs) < 450;
    }

    _startLoop() {
        if (!isBrowser || this._rafId || this.isReducedMotion() || !this._active || !this.isGalaxyMode() || this._modalPaused) {
            return;
        }
        this._lastFrameMs = performance.now();
        this._lastDrawAtMs = 0;
        const tick = (now) => {
            this._rafId = 0;
            if (!this._active || !this.isGalaxyMode() || this._modalPaused || this.isReducedMotion()) return;
            if (!this._isInteractive(now) && (now - this._lastDrawAtMs) < 31) {
                this._rafId = requestAnimationFrame(tick);
                return;
            }
            const dt = Math.min(0.05, Math.max(0.001, (now - this._lastFrameMs) / 1000));
            this._lastFrameMs = now;
            this._lastDrawAtMs = now;
            this._step(dt, now);
            this._draw(now);
            this._rafId = requestAnimationFrame(tick);
        };
        this._rafId = requestAnimationFrame(tick);
    }

    _stopLoop() {
        if (this._rafId) {
            cancelAnimationFrame(this._rafId);
            this._rafId = 0;
        }
    }

    _requestStaticRedraw() {
        if (!isBrowser || !this._active || !this.isGalaxyMode()) return;
        if (!this._rafId) {
            const now = performance.now();
            this._lastDrawAtMs = now;
            this._step(0.016, now);
            this._draw(now);
        }
    }

    _step(dt, now) {
        const reduced = this.isReducedMotion();

        // 1. Exponential lens morph between Constellations (0) and Orrery (1)
        if (reduced) {
            this._morphPos = this._morphTarget;
            this._openMix = this._targetOpenMix;
        } else {
            if (Math.abs(this._morphPos - this._morphTarget) > 0.0005) {
                this._morphPos = _lerp(this._morphPos, this._morphTarget, 1 - Math.exp(-dt * 7.4));
                if (Math.abs(this._morphPos - this._morphTarget) < 0.001) this._morphPos = this._morphTarget;
                this._labelsDirty = true;
            }
            if (Math.abs(this._openMix - this._targetOpenMix) > 0.001) {
                this._openMix = _lerp(this._openMix, this._targetOpenMix, 1 - Math.exp(-dt * 8.5));
                if (Math.abs(this._openMix - this._targetOpenMix) < 0.002) this._openMix = this._targetOpenMix;
                this._labelsDirty = true;
            }
        }

        for (const nd of this._nodes) {
            nd.x = _lerp(nd.cx, nd.ox, this._morphPos);
            nd.y = _lerp(nd.cy, nd.oy, this._morphPos);
            nd.x3 = _lerp(nd.c3[0], nd.o3[0], this._morphPos);
            nd.y3 = _lerp(nd.c3[1], nd.o3[1], this._morphPos);
            nd.z3 = _lerp(nd.c3[2], nd.o3[2], this._morphPos);
            const focused = nd.key === this._hoveredKey || nd.key === this._lockedKey;
            nd.hoverSpring = reduced
                ? (focused ? 1 : 0)
                : _lerp(nd.hoverSpring, focused ? 1 : 0, 1 - Math.exp(-dt * 14.0));
        }

        // 2. Framerate-independent 3D camera orbit & inertial coasting
        if (!this._drag && (this._camSpringing || Math.abs(this._cam.velYaw) > 0.001 || Math.abs(this._cam.velPitch) > 0.001)) {
            if (Math.abs(this._cam.velYaw) > 0.001 || Math.abs(this._cam.velPitch) > 0.001) {
                this._cam.targetYaw += this._cam.velYaw * dt;
                this._cam.targetPitch = _clamp(this._cam.targetPitch + this._cam.velPitch * dt, 0.24, 1.38);
                const damp = Math.exp(-dt * 3.4);
                this._cam.velYaw *= damp;
                this._cam.velPitch *= damp;
                if (Math.abs(this._cam.velYaw) < 0.002) this._cam.velYaw = 0;
                if (Math.abs(this._cam.velPitch) < 0.002) this._cam.velPitch = 0;
            }
            const k = 1 - Math.exp(-dt * 7.2);
            this._cam.yaw = _lerp(this._cam.yaw, this._cam.targetYaw, k);
            this._cam.pitch = _lerp(this._cam.pitch, this._cam.targetPitch, k);
            this._cam.dist = _lerp(this._cam.dist, this._cam.targetDist, k);
            this._cam.panX = _lerp(this._cam.panX, this._cam.targetPanX, k);
            this._cam.panY = _lerp(this._cam.panY, this._cam.targetPanY, k);
            this._cam.panZ = _lerp(this._cam.panZ, this._cam.targetPanZ, k);
            this._labelsDirty = true;

            const settled = Math.abs(this._cam.yaw - this._cam.targetYaw) < 0.0015
                && Math.abs(this._cam.pitch - this._cam.targetPitch) < 0.0015
                && Math.abs(this._cam.dist - this._cam.targetDist) < 0.015
                && Math.abs(this._cam.panX - this._cam.targetPanX) < 0.005
                && Math.abs(this._cam.panZ - this._cam.targetPanZ) < 0.005
                && this._cam.velYaw === 0 && this._cam.velPitch === 0;
            if (settled) {
                this._cam.yaw = this._cam.targetYaw;
                this._cam.pitch = this._cam.targetPitch;
                this._cam.dist = this._cam.targetDist;
                this._cam.panX = this._cam.targetPanX;
                this._cam.panY = this._cam.targetPanY;
                this._cam.panZ = this._cam.targetPanZ;
                this._camSpringing = false;
            }
            this._syncCamDebugFields();
        }

        if (this._arrivalKey && now > this._arrivalEndMs) this._arrivalKey = null;
        if (this._birthKey && now > this._birthEndMs) this._birthKey = null;
    }

    _syncHeadersAndObstacles(w, h, safeTop) {
        if (!this._headersLayer) return [];
        const obstacles = [];
        const headerRects = [];
        const specs = [];

        if (this._morphPos < 0.5 && this._constLayout && Array.isArray(this._constLayout.sectors)) {
            for (const sec of this._constLayout.sectors) {
                const secNodes = this._nodes.filter(nd => nd.unit.id === sec.id);
                let sx = 0, sy = 0, sz = 0, minZ = Infinity;
                for (const nd of secNodes) {
                    sx += nd.c3[0]; sy += nd.c3[1]; sz += nd.c3[2];
                    if (nd.c3[2] < minZ) minZ = nd.c3[2];
                }
                const cnt = Math.max(1, secNodes.length);
                const wx3 = secNodes.length ? sx / cnt : (sec.hx / WORLD_TO_3D);
                const wy3 = secNodes.length ? (sy / cnt) + 0.56 : 0.4;
                const wz3 = secNodes.length ? (minZ - 0.24) : (sec.hy / WORLD_TO_3D);
                const p = this._project3D(wx3, wy3, wz3);
                const hx = _clamp(p.x, 72, w - 72);
                const hy = _clamp(p.y, safeTop + 6, h - 86);
                specs.push({
                    key: `sec:${sec.id}`,
                    label: sec.label,
                    text: String(sec.label || '').toUpperCase(),
                    hx,
                    hy,
                    isPrio: false,
                    isActive: this._activeSectorId === sec.id || (this._hoveredKey && this._nodeByKey.get(this._hoveredKey)?.unit.id === sec.id),
                });
            }
        } else if (this._morphPos >= 0.5 && this._layout3D && Array.isArray(this._layout3D.orreryRings3D)) {
            for (const ring of this._layout3D.orreryRings3D) {
                const ringAng = ring.id === 'transits' ? Math.PI * 0.16 : -Math.PI * 0.5;
                const rx3 = Math.cos(ringAng) * ring.radius3 * (ring.aspect || 1.12);
                const rz3 = Math.sin(ringAng) * ring.radius3;
                const p = this._project3D(rx3, ring.y3 + 0.06, rz3);
                const hx = _clamp(p.x, 82, w - 82);
                const hy = _clamp(p.y, safeTop + 4, h - 86);
                specs.push({
                    key: `ring:${ring.id}`,
                    label: ring.label,
                    text: String(ring.label || '').toUpperCase(),
                    hx,
                    hy,
                    isPrio: ring.id === 'priority',
                    isActive: false,
                });
            }
            const cp = this._project3D(0, 0.06, 0);
            const coreBox = {
                label: String(this._payload.subject || '').toUpperCase(),
                x: cp.x - 48,
                y: cp.y - 36,
                w: 96,
                h: 72,
            };
            obstacles.push(coreBox);
            headerRects.push(coreBox);
        }

        const nextKeys = new Set(specs.map(s => s.key));
        for (const [k, el] of this._headerEls.entries()) {
            if (!nextKeys.has(k)) {
                el.remove();
                this._headerEls.delete(k);
            }
        }

        for (const sp of specs) {
            let el = this._headerEls.get(sp.key);
            if (!el) {
                el = document.createElement('div');
                el.className = 'cg-sector-hdr';
                this._headersLayer.appendChild(el);
                this._headerEls.set(sp.key, el);
            }
            if (el._txt !== sp.text) {
                el.textContent = sp.text;
                el._txt = sp.text;
                el._w = Math.max(54, el.offsetWidth || (sp.text.length * 7.4 + 14));
                el._h = Math.max(20, el.offsetHeight || 22);
            }
            el.classList.toggle('is-prio', sp.isPrio);
            el.classList.toggle('is-active', Boolean(sp.isActive));
            const hw = el._w || 74;
            const hh = el._h || 22;
            const left = sp.hx - hw * 0.5;
            const top = sp.hy - hh * 0.5;
            el.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;

            const box = { label: sp.label, x: left - 6, y: top - 4, w: hw + 12, h: hh + 8 };
            obstacles.push(box);
            headerRects.push(box);
        }

        this._unitHeaderRects = headerRects;
        return obstacles;
    }

    _draw(now) {
        const t0 = performance.now();
        const w = this._stageW;
        const h = this._stageH;
        if (!w || !h) return;

        this._frameCount++;
        const reduced = this.isReducedMotion();
        const searchActive = this._searchQuery.trim().length > 0;
        const arrProg = this._arrivalKey ? _clamp(1 - (this._arrivalEndMs - now) / 620, 0, 1) : 0;
        const brtProg = this._birthKey ? _clamp(1 - (this._birthEndMs - now) / 650, 0, 1) : 0;

        if (this._renderer) {
            this._renderer.render({
                nodes: this._nodes,
                cam: this._cam,
                openMix: this._openMix,
                lensMix: this._morphPos,
                hoveredKey: this._hoveredKey,
                lockedKey: this._lockedKey,
                flowMode: this._flowMode,
                flowPath: this._flowPath,
                searchActive,
                searchMatches: this._searchMatches,
                topSearchKey: this._topSearchKey,
                arrivalKey: this._arrivalKey,
                arrivalProg: arrProg,
                birthKey: this._birthKey,
                birthProg: brtProg,
                timeSec: now * 0.001,
                reducedMotion: reduced,
            });
        }

        // Dirty-flagged, diffed DOM header + label updates (zero idle DOM churn)
        if (this._labelsDirty) {
            const safeTop = w <= 860 ? 124 : (w <= 1120 ? 90 : 76);
            const safeInsets = {
                left: 16,
                right: 16,
                top: safeTop,
                bottom: this._flowMode ? 124 : (this._lockedKey ? 156 : 68),
            };
            const obstacles = this._syncHeadersAndObstacles(w, h, safeTop);
            const labelItems = [];
            for (let i = 0; i < this._nodes.length; i++) {
                const nd = this._nodes[i];
                const p = this._project3D(nd.x3, nd.y3 + nd.spireH * 0.4, nd.z3);
                nd.sx = p.x;
                nd.sy = p.y;
                const isMatched = !searchActive || this._searchMatches.has(nd.key);
                const isHovered = nd.key === this._hoveredKey;
                const isLocked = nd.key === this._lockedKey;
                const isFlowSelected = this._flowMode && this._flowPath.indexOf(nd.key) >= 0;
                const el = this._labelEls.get(nd.key);
                labelItems.push({
                    key: nd.key,
                    sx: p.x,
                    sy: p.y,
                    starR: nd.starR * 1.05,
                    fullW: el ? el._fullW : 100,
                    shortW: el ? el._shortW : 76,
                    labelH: el ? el._labelH : 22,
                    priority: nd.weight * 2 + (nd.dueErrors > 0 ? 0.4 : 0) + (nd.qCount > 0 ? 0.2 : 0),
                    forceVisible: isHovered || isLocked || isFlowSelected || (searchActive && isMatched),
                });
            }

            const placements = resolveLabelCollisions(labelItems, { width: w, height: h }, safeInsets, obstacles);
            for (const nd of this._nodes) {
                const el = this._labelEls.get(nd.key);
                const pl = placements.get(nd.key);
                if (!el || !pl) continue;
                const isMatched = !searchActive || this._searchMatches.has(nd.key);
                const flowIdx = this._flowMode ? this._flowPath.indexOf(nd.key) : -1;
                const targetText = pl.mode === 'short' ? el._shortText : el._fullText;
                if (el._nameEl && el._txt !== targetText) {
                    el._nameEl.textContent = targetText;
                    el._txt = targetText;
                }

                const nextTx = `translate3d(${pl.x.toFixed(1)}px, ${pl.y.toFixed(1)}px, 0)`;
                if (el._tx !== nextTx) {
                    el.style.transform = nextTx;
                    el._tx = nextTx;
                }
                const nextTier = pl.visible ? pl.mode : 'hidden';
                if (el._tier !== nextTier) {
                    el.dataset.tier = nextTier;
                    el.tabIndex = pl.visible ? 0 : -1;
                    el.setAttribute('aria-hidden', pl.visible ? 'false' : 'true');
                    el._tier = nextTier;
                }
                const nextDim = !isMatched;
                if (el._dim !== nextDim) {
                    el.classList.toggle('is-dimmed', nextDim);
                    el._dim = nextDim;
                }
                const nextHov = nd.key === this._hoveredKey;
                if (el._hov !== nextHov) {
                    el.classList.toggle('is-hovered', nextHov);
                    el._hov = nextHov;
                }
                const nextLck = nd.key === this._lockedKey;
                if (el._lck !== nextLck) {
                    el.classList.toggle('is-locked', nextLck);
                    el._lck = nextLck;
                }
                const nextFlw = flowIdx >= 0;
                const nextFlwOrd = nextFlw ? String(flowIdx + 1).padStart(2, '0') : null;
                if (el._flw !== nextFlw || el._flwOrd !== nextFlwOrd) {
                    el.classList.toggle('is-flow-picked', nextFlw);
                    if (nextFlw) el.dataset.flowOrder = nextFlwOrd;
                    else delete el.dataset.flowOrder;
                    el._flw = nextFlw;
                    el._flwOrd = nextFlwOrd;
                }
            }
            this._labelsDirty = false;
        }

        const elapsed = performance.now() - t0;
        this._lastDrawMs = elapsed;
        this._avgDrawMs = this._avgDrawMs ? this._avgDrawMs * 0.85 + elapsed * 0.15 : elapsed;
    }

    getDebugState() {
        return {
            viewMode: this._viewMode,
            lens: this._lens,
            rendererMode: this._rendererMode,
            active: this._active,
            flowMode: this._flowMode,
            flowPath: this._flowPath.slice(),
            nodeCount: this._nodes.length,
            frameCount: this._frameCount,
            rafRunning: !!this._rafId,
            lastDrawMs: Number(this._lastDrawMs.toFixed(3)),
            avgDrawMs: Number(this._avgDrawMs.toFixed(3)),
            morphPos: this._morphPos,
            cam: { ...this._cam },
            activeSectorId: this._activeSectorId,
            lockedKey: this._lockedKey,
            hoveredKey: this._hoveredKey,
            searchMatches: Array.from(this._searchMatches),
            vibe: this._palette ? this._palette.vibe : 'aperture',
            unitHeaderRects: (this._unitHeaderRects || []).map(r => ({ ...r })),
        };
    }
}

export const ChapterGalaxy = new AstrolabeGalaxyController();
if (isBrowser) {
    window.ChapterGalaxy = ChapterGalaxy;
}
