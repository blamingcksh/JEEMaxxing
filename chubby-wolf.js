/**
 * chubby-wolf.js — Smoothly Animated 3D Classic Pale Minecraft Wolf Companion for Chubby.
 *
 * Architecture:
 *   • 100% procedural Three.js voxel anatomy + crisp pixel-art CanvasTextures (zero external files/404s)
 *   • Classic Pale Wolf coat, iconic scarlet tamed collar + swinging brass collar tag,
 *     articulated spine (chest mane + hind torso), neck, head, hinged jaw, panting tongue,
 *     independent L/R ears, tracking pupils, animated eyelids + happy ^ ^ eyes, 4 legs, 2-segment tail
 *   • 18+ layered spring-damped animations (mood states, autonomous idle director, click-to-pet/tricks,
 *     3D cursor gaze tracking, 360° drag-to-orbit with inertial glide, pixel heart/Zzz/note/shake particles)
 *   • Software-WebGL guard + 2D Canvas Pixel-Wolf fallback + prefers-reduced-motion compliance
 */

const P = 0.08; // World units per Minecraft pixel (16px = 1.28 units)

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const damp = (cur, tgt, lambda, dt) => cur + (tgt - cur) * (1 - Math.exp(-lambda * dt));
const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
};

let _threePromise = null;
function loadThree() {
    if (!_threePromise) {
        _threePromise = import('./vendor/three/three.module.min.js').catch(() => null);
    }
    return _threePromise;
}

let _cachedSoftwareGl = null;
function detectSoftwareGl() {
    if (_cachedSoftwareGl !== null) return _cachedSoftwareGl;
    try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2') || probe.getContext('webgl');
        if (!gl) {
            _cachedSoftwareGl = true;
            return true;
        }
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) || '');
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
        _cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
        return _cachedSoftwareGl;
    } catch (_) {
        _cachedSoftwareGl = true;
        return true;
    }
}

// ── Seeded Pixel-Art Texture Generator (Classic Pale Minecraft Wolf) ─────────

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function makePixelCanvas(w, h, paintFn) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    paintFn(ctx, w, h);
    return c;
}

function toPixelTexture(THREE, canvas, disposables) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    disposables.push(tex);
    return tex;
}

function paintFurNoise(ctx, w, h, palette, seed, opts = {}) {
    const rng = mulberry32(seed);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let idx = Math.floor(rng() * palette.length);
            if (opts.topDarken && y < opts.topDarken) {
                idx = Math.min(palette.length - 1, idx + 1);
            }
            if (opts.bottomLighten && y >= h - opts.bottomLighten) {
                idx = Math.max(0, idx - 1);
            }
            ctx.fillStyle = palette[idx];
            ctx.fillRect(x, y, 1, 1);
        }
    }
    if (opts.custom) opts.custom(ctx, w, h);
}

// Authentic Classic Pale Wolf Palette (from lightest highlight to darkest dorsal gray)
const FUR_LIGHT = ['#F1EFEA', '#E6E3DD', '#DBD7D0', '#CFCAC1'];
const FUR_BASE  = ['#E4E1DA', '#DAD6CE', '#CDC8BF', '#C0BAB0'];
const FUR_MANE  = ['#EAE7E1', '#DEDAD2', '#CFCAC0', '#BFB8AD', '#AEA79C'];
const FUR_BACK  = ['#CBC6BC', '#BCB6AB', '#ADA69B', '#9D968A'];
const FUR_PAW   = ['#D6D2CA', '#C7C2B8', '#B8B2A7', '#A59E93'];
const COLLAR_PX = ['#D32F2F', '#C62828', '#B71C1C', '#E53935'];

function createBoxMaterials(THREE, faceCanvases, matOpts, disposables) {
    // BoxGeometry face order: [+X (left), -X (right), +Y (top), -Y (bottom), +Z (front), -Z (back)]
    return faceCanvases.map((cv) => {
        const tex = toPixelTexture(THREE, cv, disposables);
        const mat = new THREE.MeshStandardMaterial({
            map: tex,
            roughness: matOpts.roughness ?? 0.88,
            metalness: matOpts.metalness ?? 0.02,
            envMapIntensity: matOpts.envMapIntensity ?? 0.45,
        });
        disposables.push(mat);
        return mat;
    });
}

function buildStudioEnvironment(THREE, renderer, disposables) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x0b0f18);

    const addPanel = (color, intensity, pos, rot, size) => {
        const geo = new THREE.PlaneGeometry(size[0], size[1]);
        const mat = new THREE.MeshBasicMaterial({
            color: new THREE.Color(color).multiplyScalar(intensity),
            side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(pos[0], pos[1], pos[2]);
        mesh.rotation.set(rot[0], rot[1], rot[2]);
        envScene.add(mesh);
        return { geo, mat };
    };

    const temp = [
        addPanel(0xfff6ea, 2.2, [0, 6, 1], [Math.PI / 2, 0, 0], [8, 8]),
        addPanel(0xffe7cc, 1.8, [6, 3, 4], [0, -Math.PI / 2.6, 0], [6, 5]),
        addPanel(0xb8dcff, 1.4, [-6, 2.5, 2], [0, Math.PI / 2.2, 0], [6, 5]),
        addPanel(0x9fc4ff, 1.2, [0, 3, -6], [0, 0, 0], [7, 4]),
    ];

    const rt = pmrem.fromScene(envScene, 0.04);
    temp.forEach(({ geo, mat }) => { geo.dispose(); mat.dispose(); });
    pmrem.dispose();
    disposables.push(rt);
    return rt.texture;
}

function makeContactShadowTexture(THREE, disposables) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
    g.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
    g.addColorStop(0.45, 'rgba(0, 0, 0, 0.34)');
    g.addColorStop(0.78, 'rgba(0, 0, 0, 0.08)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    disposables.push(tex);
    return tex;
}

function makePixelHeartTexture(THREE, disposables) {
    // Classic 9x8 Minecraft heart pixel art
    const grid = [
        '.RR...RR.',
        'RPPPRRPRR',
        'RPWRRRRRR',
        'RRRRRRRRR',
        '.RRRRRRR.',
        '..RRRRR..',
        '...RRR...',
        '....R....',
    ];
    const c = makePixelCanvas(9, 8, (ctx) => {
        for (let y = 0; y < grid.length; y++) {
            for (let x = 0; x < grid[y].length; x++) {
                const ch = grid[y][x];
                if (ch === '.') continue;
                ctx.fillStyle = ch === 'W' ? '#FFE6EA' : (ch === 'P' ? '#FF7A90' : '#E5253F');
                ctx.fillRect(x, y, 1, 1);
            }
        }
    });
    return toPixelTexture(THREE, c, disposables);
}

function makePixelZzzTexture(THREE, disposables) {
    const grid = [
        'ZZZZZZ',
        '....ZZ',
        '...ZZ.',
        '..ZZ..',
        '.ZZ...',
        'ZZZZZZ',
    ];
    const c = makePixelCanvas(6, 6, (ctx) => {
        for (let y = 0; y < grid.length; y++) {
            for (let x = 0; x < grid[y].length; x++) {
                if (grid[y][x] === 'Z') {
                    ctx.fillStyle = y < 2 ? '#E8F2FF' : '#9CC4FF';
                    ctx.fillRect(x, y, 1, 1);
                }
            }
        }
    });
    return toPixelTexture(THREE, c, disposables);
}

function makePixelNoteTexture(THREE, disposables) {
    const grid = [
        '..NNNNN',
        '..N...N',
        '..N...N',
        '..N..NN',
        '.NN..NN',
        'NNN....',
        '.N.....',
    ];
    const c = makePixelCanvas(7, 7, (ctx) => {
        for (let y = 0; y < grid.length; y++) {
            for (let x = 0; x < grid[y].length; x++) {
                if (grid[y][x] === 'N') {
                    ctx.fillStyle = y < 3 ? '#7CE8FF' : '#B794FF';
                    ctx.fillRect(x, y, 1, 1);
                }
            }
        }
    });
    return toPixelTexture(THREE, c, disposables);
}

function makePixelDropletTexture(THREE, disposables) {
    const grid = [
        '.D.',
        'DWD',
        'DDD',
    ];
    const c = makePixelCanvas(3, 3, (ctx) => {
        for (let y = 0; y < 3; y++) {
            for (let x = 0; x < 3; x++) {
                const ch = grid[y][x];
                if (ch === '.') continue;
                ctx.fillStyle = ch === 'W' ? '#FFFFFF' : '#BCE8FF';
                ctx.fillRect(x, y, 1, 1);
            }
        }
    });
    return toPixelTexture(THREE, c, disposables);
}

function makeHappyEyeTexture(THREE, disposables) {
    // Cute curved ^ voxel eye for blissful petting / happy hops
    const grid = [
        '..DD..',
        '.D..D.',
        'D....D',
        '......',
    ];
    const c = makePixelCanvas(6, 4, (ctx) => {
        for (let y = 0; y < 4; y++) {
            for (let x = 0; x < 6; x++) {
                if (grid[y][x] === 'D') {
                    ctx.fillStyle = '#1E1A18';
                    ctx.fillRect(x, y, 1, 1);
                }
            }
        }
    });
    return toPixelTexture(THREE, c, disposables);
}

// ── Procedural Minecraft Wolf 3D Rig Builder ─────────────────────────────────

function buildMinecraftWolfRig(THREE, disposables) {
    const root = new THREE.Group();
    root.name = 'MinecraftWolfRoot';

    // Body anchor inside root (controls height, crouch, sit drop, play-bow dip, hop)
    const bodyCore = new THREE.Group();
    bodyCore.position.set(0, 9.0 * P, 0);
    root.add(bodyCore);

    // ── 1. Hind Torso (6w × 6h × 8l px) ──
    const hindPivot = new THREE.Group();
    hindPivot.position.set(0, 0, -2.6 * P);
    bodyCore.add(hindPivot);

    const hindSide = makePixelCanvas(8, 6, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, FUR_BASE, 101, { topDarken: 2, bottomLighten: 2 });
    });
    const hindTop = makePixelCanvas(6, 8, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, FUR_BACK, 102, {
            custom: (c) => {
                // Classic pale-wolf darker dorsal stripe
                c.fillStyle = '#A8A196';
                c.fillRect(2, 1, 2, 6);
                c.fillStyle = '#9A9387';
                c.fillRect(2, 3, 2, 3);
            },
        });
    });
    const hindBottom = makePixelCanvas(6, 8, (ctx, w, h) => paintFurNoise(ctx, w, h, FUR_LIGHT, 103));
    const hindBack = makePixelCanvas(6, 6, (ctx, w, h) => paintFurNoise(ctx, w, h, FUR_BASE, 104, { topDarken: 2 }));

    const hindGeo = new THREE.BoxGeometry(6 * P, 6 * P, 8 * P);
    disposables.push(hindGeo);
    const hindMats = createBoxMaterials(THREE, [hindSide, hindSide, hindTop, hindBottom, hindBack, hindBack], { roughness: 0.9 }, disposables);
    const hindMesh = new THREE.Mesh(hindGeo, hindMats);
    hindMesh.castShadow = true;
    hindMesh.receiveShadow = true;
    hindPivot.add(hindMesh);

    // ── 2. Fluffy Chest Mane / Upper Body (8w × 7h × 6l px) ──
    const manePivot = new THREE.Group();
    manePivot.position.set(0, 0.1 * P, 3.3 * P);
    bodyCore.add(manePivot);

    const maneSide = makePixelCanvas(6, 7, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, FUR_MANE, 201, {
            topDarken: 2,
            bottomLighten: 2,
            custom: (c) => {
                // Fluffy layered fur tufts on lower mane edge
                c.fillStyle = '#ECE9E3';
                c.fillRect(1, 5, 2, 2);
                c.fillRect(4, 5, 1, 2);
            },
        });
    });
    const maneTop = makePixelCanvas(8, 6, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, FUR_BACK, 202, {
            custom: (c) => {
                c.fillStyle = '#9D968A';
                c.fillRect(2, 1, 4, 4);
                c.fillStyle = '#B4ADA2';
                c.fillRect(1, 2, 1, 3);
                c.fillRect(6, 2, 1, 3);
            },
        });
    });
    const maneFront = makePixelCanvas(8, 7, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, FUR_LIGHT, 203, {
            custom: (c) => {
                // Fluffy pale wolf chest bib
                c.fillStyle = '#F3F1EC';
                c.fillRect(2, 2, 4, 4);
                c.fillStyle = '#FFFFFF';
                c.fillRect(3, 3, 2, 2);
            },
        });
    });
    const maneBottom = makePixelCanvas(8, 6, (ctx, w, h) => paintFurNoise(ctx, w, h, FUR_LIGHT, 204));

    const maneGeo = new THREE.BoxGeometry(8 * P, 7 * P, 6 * P);
    disposables.push(maneGeo);
    const maneMats = createBoxMaterials(THREE, [maneSide, maneSide, maneTop, maneBottom, maneFront, maneFront], { roughness: 0.91 }, disposables);
    const maneMesh = new THREE.Mesh(maneGeo, maneMats);
    maneMesh.castShadow = true;
    maneMesh.receiveShadow = true;
    manePivot.add(maneMesh);

    // ── 3. Classic Tamed Red Collar + Swinging Brass Tag ──
    const collarBandTex = makePixelCanvas(8, 2, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, COLLAR_PX, 301, {
            custom: (c) => {
                // Subtle stitched darker trim along bottom
                c.fillStyle = '#8E1414';
                c.fillRect(0, 1, w, 1);
                c.fillStyle = '#EF5350';
                c.fillRect(2, 0, 1, 1);
                c.fillRect(5, 0, 1, 1);
            },
        });
    });
    const collarGeo = new THREE.BoxGeometry(8.35 * P, 7.35 * P, 1.45 * P);
    disposables.push(collarGeo);
    const collarMats = createBoxMaterials(THREE, [
        collarBandTex, collarBandTex, collarBandTex, collarBandTex, collarBandTex, collarBandTex,
    ], { roughness: 0.44, metalness: 0.08, envMapIntensity: 0.7 }, disposables);
    const collarMesh = new THREE.Mesh(collarGeo, collarMats);
    collarMesh.position.set(0, 0.02 * P, 2.38 * P);
    collarMesh.castShadow = true;
    manePivot.add(collarMesh);

    // Swinging metallic gold/brass collar tag hanging under chin
    const collarTagPivot = new THREE.Group();
    collarTagPivot.position.set(0, -3.65 * P, 2.85 * P);
    manePivot.add(collarTagPivot);

    const tagMat = new THREE.MeshStandardMaterial({
        color: 0xf0c45c,
        roughness: 0.22,
        metalness: 0.88,
        envMapIntensity: 1.35,
    });
    disposables.push(tagMat);
    const tagRingGeo = new THREE.BoxGeometry(0.6 * P, 0.5 * P, 0.35 * P);
    const tagDiscGeo = new THREE.BoxGeometry(1.3 * P, 1.35 * P, 0.42 * P);
    disposables.push(tagRingGeo, tagDiscGeo);
    const tagRing = new THREE.Mesh(tagRingGeo, tagMat);
    tagRing.position.set(0, -0.22 * P, 0);
    const tagDisc = new THREE.Mesh(tagDiscGeo, tagMat);
    tagDisc.position.set(0, -1.0 * P, 0);
    collarTagPivot.add(tagRing, tagDisc);

    // ── 4. Neck & Head Assembly ──
    const neckPivot = new THREE.Group();
    neckPivot.position.set(0, 0.65 * P, 3.05 * P);
    manePivot.add(neckPivot);

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0, 0);
    neckPivot.add(headPivot);

    const headFront = makePixelCanvas(6, 6, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, FUR_BASE, 401, {
            custom: (c) => {
                // Classic pale wolf darker forehead mask + lighter cheeks
                c.fillStyle = '#B8B1A6';
                c.fillRect(0, 0, 6, 2);
                c.fillStyle = '#A7A094';
                c.fillRect(1, 0, 4, 1);
                c.fillRect(2, 1, 2, 1);
                // Soft pale cheek fur below eye row
                c.fillStyle = '#EAE7E1';
                c.fillRect(0, 3, 2, 3);
                c.fillRect(4, 3, 2, 3);
                c.fillStyle = '#F2F0EB';
                c.fillRect(0, 4, 1, 2);
                c.fillRect(5, 4, 1, 2);
            },
        });
    });
    const headSide = makePixelCanvas(5, 6, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, FUR_BASE, 402, {
            topDarken: 2,
            bottomLighten: 2,
            custom: (c) => {
                c.fillStyle = '#EAE7E1';
                c.fillRect(2, 4, 3, 2);
            },
        });
    });
    const headTop = makePixelCanvas(6, 5, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, FUR_BACK, 403, {
            custom: (c) => {
                c.fillStyle = '#9D968A';
                c.fillRect(1, 1, 4, 3);
            },
        });
    });
    const headBottom = makePixelCanvas(6, 5, (ctx, w, h) => paintFurNoise(ctx, w, h, FUR_LIGHT, 404));
    const headBack = makePixelCanvas(6, 6, (ctx, w, h) => paintFurNoise(ctx, w, h, FUR_BASE, 405, { topDarken: 2 }));

    const headGeo = new THREE.BoxGeometry(6 * P, 6 * P, 4.6 * P);
    disposables.push(headGeo);
    const headMats = createBoxMaterials(THREE, [headSide, headSide, headTop, headBottom, headFront, headBack], { roughness: 0.88 }, disposables);
    const headMesh = new THREE.Mesh(headGeo, headMats);
    headMesh.position.set(0, 0.2 * P, 2.0 * P);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    headPivot.add(headMesh);

    // ── 4b. Expressive Eyes (Sclera + Tracking Pupils + Specular Catch + Eyelids + Happy ^ ^) ──
    const eyes = { left: {}, right: {} };
    const scleraMat = new THREE.MeshBasicMaterial({ color: 0xf7f6f2 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x1a1716 });
    const catchMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const lidMat = new THREE.MeshStandardMaterial({ color: 0xd0cbc2, roughness: 0.9, metalness: 0 });
    const happyEyeTex = makeHappyEyeTexture(THREE, disposables);
    const happyEyeMat = new THREE.MeshBasicMaterial({
        map: happyEyeTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
    });
    disposables.push(scleraMat, pupilMat, catchMat, lidMat, happyEyeMat);

    const scleraGeo = new THREE.PlaneGeometry(1.78 * P, 1.02 * P);
    const pupilGeo = new THREE.PlaneGeometry(0.92 * P, 1.02 * P);
    const catchGeo = new THREE.PlaneGeometry(0.28 * P, 0.28 * P);
    const lidGeo = new THREE.PlaneGeometry(1.88 * P, 1.12 * P);
    const happyGeo = new THREE.PlaneGeometry(1.82 * P, 1.12 * P);
    disposables.push(scleraGeo, pupilGeo, catchGeo, lidGeo, happyGeo);

    [
        { key: 'left', sx: 1 },
        { key: 'right', sx: -1 },
    ].forEach(({ key, sx }) => {
        const eyeGroup = new THREE.Group();
        // Classic Minecraft wolf eye placement (outer-side white sclera, inner dark pupil)
        eyeGroup.position.set(sx * 1.92 * P, 0.55 * P, 4.33 * P);
        headPivot.add(eyeGroup);

        const sclera = new THREE.Mesh(scleraGeo, scleraMat);
        eyeGroup.add(sclera);

        const pupilGroup = new THREE.Group();
        const basePupilX = -sx * 0.34 * P; // Classic inward-set Minecraft wolf pupils
        pupilGroup.position.set(basePupilX, 0, 0.015 * P);
        const pupil = new THREE.Mesh(pupilGeo, pupilMat);
        const catchDot = new THREE.Mesh(catchGeo, catchMat);
        catchDot.position.set(-0.22 * P, 0.24 * P, 0.01 * P);
        pupilGroup.add(pupil, catchDot);
        eyeGroup.add(pupilGroup);

        // Top eyelid slides downward over eye
        const upperLid = new THREE.Mesh(lidGeo, lidMat);
        upperLid.position.set(0, 0.56 * P, 0.03 * P);
        upperLid.scale.y = 0.01;
        eyeGroup.add(upperLid);

        // Happy curved ^ eye overlay
        const happyMesh = new THREE.Mesh(happyGeo, happyEyeMat);
        happyMesh.position.set(0, 0.02 * P, 0.045 * P);
        eyeGroup.add(happyMesh);

        eyes[key] = { eyeGroup, pupilGroup, basePupilX, upperLid, happyMesh, sx };
    });

    // ── 4c. Snout + Glossy Dark Nose + Hinged Lower Jaw + Pink Tongue ──
    const snoutTop = makePixelCanvas(3, 3, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, FUR_BASE, 420, {
            custom: (c) => {
                c.fillStyle = '#383330';
                c.fillRect(0, 2, 3, 1);
            },
        });
    });
    const snoutFront = makePixelCanvas(3, 2, (ctx) => {
        ctx.fillStyle = '#D8D3CA';
        ctx.fillRect(0, 0, 3, 2);
        ctx.fillStyle = '#26211F';
        ctx.fillRect(0, 0, 3, 1);
        ctx.fillStyle = '#3B3431';
        ctx.fillRect(1, 0, 1, 1);
    });
    const snoutSide = makePixelCanvas(3, 2, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, FUR_LIGHT, 421, {
            custom: (c) => {
                c.fillStyle = '#9D9589';
                c.fillRect(1, 1, 1, 1);
            },
        });
    });
    const snoutGeo = new THREE.BoxGeometry(3.0 * P, 2.05 * P, 3.1 * P);
    disposables.push(snoutGeo);
    const snoutMats = createBoxMaterials(THREE, [snoutSide, snoutSide, snoutTop, snoutSide, snoutFront, snoutSide], { roughness: 0.85 }, disposables);
    const snoutMesh = new THREE.Mesh(snoutGeo, snoutMats);
    snoutMesh.position.set(0, -0.78 * P, 5.65 * P);
    snoutMesh.castShadow = true;
    headPivot.add(snoutMesh);

    // Subtle 3D wet nose tip cap
    const noseGeo = new THREE.BoxGeometry(1.55 * P, 0.92 * P, 0.55 * P);
    const noseMat = new THREE.MeshStandardMaterial({
        color: 0x201c1a,
        roughness: 0.22,
        metalness: 0.12,
        envMapIntensity: 1.0,
    });
    disposables.push(noseGeo, noseMat);
    const noseMesh = new THREE.Mesh(noseGeo, noseMat);
    noseMesh.position.set(0, -0.15 * P, 7.12 * P);
    headPivot.add(noseMesh);

    // Hinged lower jaw (rotates around X for panting, barking, howling, yawning)
    const jawPivot = new THREE.Group();
    jawPivot.position.set(0, -1.85 * P, 4.1 * P);
    headPivot.add(jawPivot);

    const jawCanvas = makePixelCanvas(3, 2, (ctx, w, h) => paintFurNoise(ctx, w, h, FUR_LIGHT, 430));
    const jawInnerCanvas = makePixelCanvas(3, 3, (ctx) => {
        ctx.fillStyle = '#5E383C';
        ctx.fillRect(0, 0, 3, 3);
    });
    const jawGeo = new THREE.BoxGeometry(2.65 * P, 0.95 * P, 2.75 * P);
    disposables.push(jawGeo);
    const jawMats = createBoxMaterials(THREE, [jawCanvas, jawCanvas, jawInnerCanvas, jawCanvas, jawCanvas, jawCanvas], { roughness: 0.86 }, disposables);
    const jawMesh = new THREE.Mesh(jawGeo, jawMats);
    jawMesh.position.set(0, -0.36 * P, 1.32 * P);
    jawPivot.add(jawMesh);

    // Cute voxel pink tongue tucked inside jaw
    const tonguePivot = new THREE.Group();
    tonguePivot.position.set(0, 0.12 * P, 1.65 * P);
    jawPivot.add(tonguePivot);
    const tongueGeo = new THREE.BoxGeometry(1.22 * P, 0.34 * P, 1.95 * P);
    const tongueMat = new THREE.MeshStandardMaterial({ color: 0xe97b93, roughness: 0.36, metalness: 0.02 });
    disposables.push(tongueGeo, tongueMat);
    const tongueMesh = new THREE.Mesh(tongueGeo, tongueMat);
    tongueMesh.position.set(0, -0.02 * P, 0.72 * P);
    tonguePivot.add(tongueMesh);

    // ── 4d. Independent Articulated Ears (Left & Right) ──
    const earFront = makePixelCanvas(2, 3, (ctx) => {
        ctx.fillStyle = '#A8A196';
        ctx.fillRect(0, 0, 2, 3);
        ctx.fillStyle = '#C9B3AE'; // Soft inner ear tint
        ctx.fillRect(0, 1, 1, 2);
        ctx.fillStyle = '#8F887D';
        ctx.fillRect(1, 0, 1, 1);
    });
    const earBack = makePixelCanvas(2, 3, (ctx, w, h) => paintFurNoise(ctx, w, h, FUR_BACK, 440));
    const earGeo = new THREE.BoxGeometry(2.0 * P, 2.35 * P, 1.1 * P);
    earGeo.translate(0, 1.12 * P, 0); // Pivot cleanly at base of ear!
    disposables.push(earGeo);
    const earMats = createBoxMaterials(THREE, [earBack, earBack, earBack, earBack, earFront, earBack], { roughness: 0.9 }, disposables);

    const earLPivot = new THREE.Group();
    earLPivot.position.set(1.98 * P, 3.12 * P, 1.25 * P);
    const earLMesh = new THREE.Mesh(earGeo, earMats);
    earLMesh.castShadow = true;
    earLPivot.add(earLMesh);
    headPivot.add(earLPivot);

    const earRPivot = new THREE.Group();
    earRPivot.position.set(-1.98 * P, 3.12 * P, 1.25 * P);
    const earRMesh = new THREE.Mesh(earGeo, earMats);
    earRMesh.scale.x = -1; // Mirror inner ear notch
    earRMesh.castShadow = true;
    earRPivot.add(earRMesh);
    headPivot.add(earRPivot);

    // ── 5. Four Articulated Legs (2w × 8h × 2l px, hip/shoulder pivoted) ──
    const legSide = makePixelCanvas(2, 8, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, FUR_PAW, 501, {
            custom: (c) => {
                // Lighter fur at thigh, slightly warmer/darker paws at bottom
                c.fillStyle = '#DFDCD5';
                c.fillRect(0, 0, 2, 3);
                c.fillStyle = '#A7A095';
                c.fillRect(0, 6, 2, 2);
                c.fillStyle = '#928B80';
                c.fillRect(0, 7, 1, 1);
            },
        });
    });
    const legCap = makePixelCanvas(2, 2, (ctx, w, h) => paintFurNoise(ctx, w, h, FUR_BACK, 502));
    const legBottom = makePixelCanvas(2, 2, (ctx) => {
        ctx.fillStyle = '#736C63';
        ctx.fillRect(0, 0, 2, 2);
    });
    const legGeo = new THREE.BoxGeometry(2.05 * P, 8.0 * P, 2.05 * P);
    legGeo.translate(0, -3.5 * P, 0); // Pivot near top (+0.5P above pivot, -7.5P below -> flush at y=0 when pivot at 7.5*P)
    disposables.push(legGeo);
    const legMats = createBoxMaterials(THREE, [legSide, legSide, legCap, legBottom, legSide, legSide], { roughness: 0.9 }, disposables);

    const makeLeg = (name, x, y, z) => {
        const piv = new THREE.Group();
        piv.name = name;
        piv.position.set(x, y, z);
        const mesh = new THREE.Mesh(legGeo, legMats);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        piv.add(mesh);
        root.add(piv);
        return piv;
    };

    const legFL = makeLeg('legFL',  1.75 * P, 7.5 * P,  3.7 * P);
    const legFR = makeLeg('legFR', -1.75 * P, 7.5 * P,  3.7 * P);
    const legBL = makeLeg('legBL',  1.55 * P, 7.5 * P, -5.0 * P);
    const legBR = makeLeg('legBR', -1.55 * P, 7.5 * P, -5.0 * P);

    // ── 6. Two-Segment Fluffy Tail (Wave Follow-Through Wagging!) ──
    const tailBasePivot = new THREE.Group();
    tailBasePivot.position.set(0, 1.55 * P, -3.75 * P);
    hindPivot.add(tailBasePivot);

    const tailBaseSide = makePixelCanvas(2, 5, (ctx, w, h) => paintFurNoise(ctx, w, h, FUR_BASE, 601, { topDarken: 2 }));
    const tailBaseGeo = new THREE.BoxGeometry(2.05 * P, 2.05 * P, 4.6 * P);
    tailBaseGeo.translate(0, 0, -2.15 * P);
    disposables.push(tailBaseGeo);
    const tailBaseMats = createBoxMaterials(THREE, [tailBaseSide, tailBaseSide, tailBaseSide, tailBaseSide, tailBaseSide, tailBaseSide], { roughness: 0.92 }, disposables);
    const tailBaseMesh = new THREE.Mesh(tailBaseGeo, tailBaseMats);
    tailBaseMesh.castShadow = true;
    tailBasePivot.add(tailBaseMesh);

    const tailTipPivot = new THREE.Group();
    tailTipPivot.position.set(0, 0, -4.35 * P);
    tailBasePivot.add(tailTipPivot);

    const tailTipSide = makePixelCanvas(2, 4, (ctx, w, h) => {
        paintFurNoise(ctx, w, h, FUR_LIGHT, 602, {
            custom: (c) => {
                // Iconic pale creamy tail tip!
                c.fillStyle = '#F2F0EC';
                c.fillRect(0, 2, 2, 2);
            },
        });
    });
    const tailTipGeo = new THREE.BoxGeometry(1.95 * P, 1.95 * P, 4.1 * P);
    tailTipGeo.translate(0, 0, -1.9 * P);
    disposables.push(tailTipGeo);
    const tailTipMats = createBoxMaterials(THREE, [tailTipSide, tailTipSide, tailTipSide, tailTipSide, tailTipSide, tailTipSide], { roughness: 0.92 }, disposables);
    const tailTipMesh = new THREE.Mesh(tailTipGeo, tailTipMats);
    tailTipMesh.castShadow = true;
    tailTipPivot.add(tailTipMesh);

    return {
        root,
        bodyCore,
        hindPivot,
        manePivot,
        collarTagPivot,
        neckPivot,
        headPivot,
        jawPivot,
        tonguePivot,
        earLPivot,
        earRPivot,
        legFL,
        legFR,
        legBL,
        legBR,
        tailBasePivot,
        tailTipPivot,
        eyes,
        happyEyeMat,
    };
}

// ── 2D Canvas Pixel-Wolf Fallback (if WebGL is unavailable / context lost) ───

function drawFallbackWolf2D(ctx, w, h, state, t) {
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h * 0.56;
    const s = Math.min(w, h) / 160;
    const breath = Math.sin(t * 2.4) * 1.8 * s;
    const bob = state.mood === 'happy' ? Math.abs(Math.sin(t * 6.5)) * 7 * s : 0;

    ctx.save();
    ctx.translate(cx, cy - bob + breath * 0.4);

    // Contact shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 44 * s + bob * 0.6, 40 * s, 9 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    // Wagging tail behind
    const wag = Math.sin(t * (state.mood === 'happy' ? 14 : 4.2)) * 0.35;
    ctx.save();
    ctx.translate(28 * s, 16 * s);
    ctx.rotate(-0.4 + wag);
    ctx.fillStyle = '#D5D1C9';
    ctx.fillRect(-5 * s, -24 * s, 10 * s, 26 * s);
    ctx.fillStyle = '#F2F0EB';
    ctx.fillRect(-5 * s, -24 * s, 10 * s, 10 * s);
    ctx.restore();

    // Fluffy Mane
    ctx.fillStyle = '#DFDCD4';
    ctx.fillRect(-30 * s, -6 * s, 60 * s, 40 * s);
    ctx.fillStyle = '#F1EFEA';
    ctx.fillRect(-18 * s, 4 * s, 36 * s, 26 * s);

    // Classic Red Collar + Brass Tag
    ctx.fillStyle = '#C62828';
    ctx.fillRect(-31 * s, -8 * s, 62 * s, 10 * s);
    ctx.fillStyle = '#F0C45C';
    ctx.fillRect(-5 * s, 1 * s, 10 * s, 10 * s);

    // Head with curious tilt
    const tilt = state.mood === 'think' ? 0.24 * Math.sin(t * 1.1) : state.gazeX * 0.08;
    ctx.save();
    ctx.translate(0, -26 * s);
    ctx.rotate(tilt);

    // Ears
    ctx.fillStyle = '#A8A196';
    ctx.fillRect(-24 * s, -36 * s, 14 * s, 16 * s);
    ctx.fillRect(10 * s, -36 * s, 14 * s, 16 * s);
    ctx.fillStyle = '#C9B3AE';
    ctx.fillRect(-20 * s, -31 * s, 6 * s, 9 * s);
    ctx.fillRect(14 * s, -31 * s, 6 * s, 9 * s);

    // Cranium
    ctx.fillStyle = '#DCD8D0';
    ctx.fillRect(-26 * s, -22 * s, 52 * s, 44 * s);
    ctx.fillStyle = '#B8B1A6';
    ctx.fillRect(-26 * s, -22 * s, 52 * s, 14 * s);

    // Eyes
    const blinkScale = state.offline ? 0.1 : state.blink;
    const gx = clamp(state.gazeX, -1, 1) * 2.5 * s;
    const gy = clamp(state.gazeY, -1, 1) * 1.5 * s;
    for (const side of [-1, 1]) {
        const ex = side * 14 * s;
        const ey = -4 * s;
        if (state.mood === 'happy' || state.petGlow > 0.2) {
            ctx.strokeStyle = '#1E1A18';
            ctx.lineWidth = 2.6 * s;
            ctx.beginPath();
            ctx.moveTo(ex - 5 * s, ey + 2 * s);
            ctx.lineTo(ex, ey - 3 * s);
            ctx.lineTo(ex + 5 * s, ey + 2 * s);
            ctx.stroke();
        } else {
            const eh = Math.max(1.5 * s, 8 * s * blinkScale);
            ctx.fillStyle = '#F7F6F2';
            ctx.fillRect(ex - 7 * s, ey - eh / 2, 14 * s, eh);
            if (blinkScale > 0.25) {
                ctx.fillStyle = '#1A1716';
                ctx.fillRect(ex - side * 2 * s - 3.5 * s + gx, ey - eh / 2 + gy * 0.4, 7 * s, eh);
            }
        }
    }

    // Snout & Nose
    ctx.fillStyle = '#EAE7E1';
    ctx.fillRect(-13 * s, 5 * s, 26 * s, 19 * s);
    ctx.fillStyle = '#221E1C';
    ctx.fillRect(-8 * s, 5 * s, 16 * s, 8 * s);
    if (state.mood === 'happy' || state.petGlow > 0.15) {
        ctx.fillStyle = '#E97B93';
        ctx.fillRect(-5 * s, 18 * s, 10 * s, 8 * s);
    }
    ctx.restore();
    ctx.restore();
}

// ── Main ChubbyWolfCompanion Controller ──────────────────────────────────────

const TRICK_CYCLE = [
    'pet_lean',
    'double_hop',
    'spin',
    'sit_toggle',
    'play_bow',
    'wet_shake',
    'howl',
];

const AUTONOMOUS_IDLE_ACTS = [
    'head_tilt_curious',
    'wet_shake',
    'play_bow',
    'sniff',
    'yawn',
    'sit_rest',
    'look_around',
];

const TRICK_DURATIONS = {
    pet_lean: 1.45,
    double_hop: 1.25,
    spin: 1.25,
    play_bow: 1.85,
    wet_shake: 1.25,
    howl: 1.95,
    sniff: 2.1,
    yawn: 1.85,
    head_tilt_curious: 2.2,
    look_around: 2.1,
    startle: 0.95,
};

const MOOD_RIM_HEX = {
    idle: 0xd0e9ff,
    routing: 0xb37aff,
    synthesizing: 0xaa70ff,
    exact: 0xffd28a,
    synthesized: 0xffd28a,
    listening: 0x4be2ff,
    offline: 0xffb357,
    error: 0xff6b78,
};

export class ChubbyWolfCompanion {
    constructor(canvas, opts = {}) {
        this.canvas = canvas;
        this.isReducedMotionFn = opts.isReducedMotion || (() => false);
        this.onTrickFeedback = opts.onTrickFeedback || null;

        this.isSoftwareGl = detectSoftwareGl();
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.rig = null;
        this.disposables = [];
        this.mode = 'pending'; // 'pending' | 'three' | 'fallback2d'
        this.contextLost = false;
        this.disposed = false;

        this.running = false;
        this.frameId = 0;
        this.lastMs = 0;
        this.elapsed = 0;

        this.compact = false;
        this.compactMix = 0;

        // Pointer & Orbit State
        this.gazePtr = null; // { x, y } in client coords
        this.hoveringCanvas = false;
        this.dragging = false;
        this.dragMoved = false;
        this.dragStartX = 0;
        this.dragStartY = 0;
        this.lastDragX = 0;
        this.lastDragY = 0;
        this.orbitYaw = 0.44;
        this.orbitPitch = 0.25;
        this.orbitVelYaw = 0;
        this.orbitVelPitch = 0;
        this.lastOrbitInteractAt = -99;
        this.defaultYaw = 0.44;
        this.defaultPitch = 0.25;

        // Mood & Animation Brain State
        this.rawMood = 'idle';
        this.mood = 'idle'; // idle | think | happy | listen | sleep | error
        this.moodSince = 0;
        this.offline = false;
        this.dictating = false;

        this.sitting = false;
        this.sitMix = 0;
        this.sleepMix = 0;
        this.thinkMix = 0;
        this.happyMix = 0;
        this.listenMix = 0;
        this.petGlow = 0;

        // Smooth gaze spring state
        this.gazeX = 0;
        this.gazeY = 0;
        this.gazeVx = 0;
        this.gazeVy = 0;

        // Blinking
        this.blink = 1;
        this.blinkAt = -10;
        this.nextBlink = 1.6;

        // Tail & collar follow-through springs
        this.tailWagPhase = 0;
        this.tailBaseYaw = 0;
        this.tailTipYaw = 0;
        this.tailTipVel = 0;
        this.collarAngleX = 0;
        this.collarVelX = 0;
        this.collarAngleZ = 0;
        this.collarVelZ = 0;
        this.prevRootY = 0;
        this.prevBodyYaw = 0;

        // Active one-shot trick / autonomous act
        this.activeTrick = null; // { name, start, duration, dir }
        this.trickCycleIndex = 0;
        this.nextAutoActAt = 4.2;
        this.lastAutoActName = '';
        this.shakeDropTimer = 0;
        this.sleepZTimer = 0;

        // Smoothed joint targets (damped per frame so transitions between ANY two tricks never snap!)
        this.j = {
            rootY: 0,
            rootZ: 0,
            rootYaw: 0,
            rootRoll: 0,
            bodyY: 9.0 * P,
            bodyPitch: 0,
            bodyYaw: 0,
            bodyRoll: 0,
            hindPitch: 0,
            hindRoll: 0,
            manePitch: 0,
            maneRoll: 0,
            maneY: 0.1 * P,
            neckPitch: 0,
            neckYaw: 0,
            headPitch: 0,
            headYaw: 0,
            headRoll: 0,
            jawOpen: 0,
            tongueOut: 0,
            earLPitch: 0,
            earLRoll: 0,
            earLYaw: 0,
            earRPitch: 0,
            earRRoll: 0,
            earRYaw: 0,
            flX: 0, flY: 7.5 * P, flZ: 3.7 * P, flRotX: 0, flRotZ: 0,
            frX: 0, frY: 7.5 * P, frZ: 3.7 * P, frRotX: 0, frRotZ: 0,
            blX: 0, blY: 7.5 * P, blZ: -5.0 * P, blRotX: 0, blRotZ: 0,
            brX: 0, brY: 7.5 * P, brZ: -5.0 * P, brRotX: 0, brRotZ: 0,
            tailBasePitch: -0.42,
            tailTipPitch: 0.18,
            tailYawBase: 0,
            happyEyes: 0,
            squint: 0,
            squashY: 1,
        };

        // Pre-allocated scratch helpers (zero GC inside render loop)
        this._rimColorTarget = null;
        this._particles = [];
        this._particleTex = {};
        this._contactShadow = null;
        this._listenRings = [];
        this._rimLight = null;
        this._keyLight = null;

        this._boundPointerDown = this._onPointerDown.bind(this);
        this._boundPointerMove = this._onPointerMove.bind(this);
        this._boundPointerUp = this._onPointerUp.bind(this);
        this._boundPointerEnter = () => { this.hoveringCanvas = true; };
        this._boundPointerLeave = () => { this.hoveringCanvas = false; };
        this._boundContextLost = this._onContextLost.bind(this);
        this._boundContextRestored = this._onContextRestored.bind(this);

        this._resizeObserver = null;
        this._initPromise = null;

        this._bindCanvasEvents();
    }

    _bindCanvasEvents() {
        const c = this.canvas;
        if (!c) return;
        c.style.touchAction = 'none';
        c.addEventListener('pointerdown', this._boundPointerDown);
        c.addEventListener('pointermove', this._boundPointerMove);
        c.addEventListener('pointerup', this._boundPointerUp);
        c.addEventListener('pointercancel', this._boundPointerUp);
        c.addEventListener('pointerenter', this._boundPointerEnter);
        c.addEventListener('pointerleave', this._boundPointerLeave);
        c.addEventListener('webglcontextlost', this._boundContextLost, false);
        c.addEventListener('webglcontextrestored', this._boundContextRestored, false);

        if (typeof ResizeObserver !== 'undefined') {
            this._resizeObserver = new ResizeObserver(() => this.resize());
            this._resizeObserver.observe(c);
        }
    }

    _onContextLost(e) {
        e.preventDefault();
        this.contextLost = true;
    }

    _onContextRestored() {
        this.contextLost = false;
        this.resize();
        this.renderOnce();
    }

    _onPointerDown(e) {
        if (e.button !== undefined && e.button !== 0) return;
        e.stopPropagation();
        this.dragging = true;
        this.dragMoved = false;
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
        this.orbitVelYaw = 0;
        this.orbitVelPitch = 0;
        try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
    }

    _onPointerMove(e) {
        this.gazePtr = { x: e.clientX, y: e.clientY };
        if (!this.dragging) return;
        const dx = e.clientX - this.lastDragX;
        const dy = e.clientY - this.lastDragY;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
        if (!this.dragMoved && Math.hypot(e.clientX - this.dragStartX, e.clientY - this.dragStartY) > 6) {
            this.dragMoved = true;
            this.canvas.classList.add('is-orbiting');
        }
        if (this.dragMoved) {
            const sens = 0.0125;
            this.orbitYaw -= dx * sens;
            this.orbitPitch = clamp(this.orbitPitch + dy * sens * 0.85, -0.2, 0.84);
            this.orbitVelYaw = clamp(-dx * sens * 14, -8, 8);
            this.orbitVelPitch = clamp(dy * sens * 10, -5, 5);
            this.lastOrbitInteractAt = this.elapsed;
        }
    }

    _onPointerUp(e) {
        if (!this.dragging) return;
        const wasDrag = this.dragMoved;
        this.dragging = false;
        this.dragMoved = false;
        this.canvas.classList.remove('is-orbiting');
        try { this.canvas.releasePointerCapture(e.pointerId); } catch (_) {}
        if (!wasDrag) {
            this.poke();
        } else {
            this.lastOrbitInteractAt = this.elapsed;
        }
    }

    setGlobalPointer(ptr) {
        this.gazePtr = ptr;
    }

    setCompact(isCompact) {
        this.compact = Boolean(isCompact);
        this.resize();
    }

    setDictating(isDictating) {
        this.dictating = Boolean(isDictating);
    }

    setMood(rawMood) {
        const nextRaw = rawMood || 'idle';
        const prevMood = this.mood;
        this.rawMood = nextRaw;
        this.offline = nextRaw === 'offline';

        let mapped = 'idle';
        if (nextRaw === 'routing' || nextRaw === 'synthesizing') mapped = 'think';
        else if (nextRaw === 'exact' || nextRaw === 'synthesized') mapped = 'happy';
        else if (nextRaw === 'listening') mapped = 'listen';
        else if (nextRaw === 'offline') mapped = 'sleep';
        else if (nextRaw === 'error') mapped = 'error';
        else mapped = 'idle';

        if (mapped !== prevMood) {
            this.mood = mapped;
            this.moodSince = this.elapsed;

            if (mapped === 'happy') {
                this.sitting = false;
                this.triggerTrick('double_hop');
                this.spawnHearts(5);
            } else if (mapped === 'error') {
                this.sitting = false;
                this.triggerTrick('startle');
            } else if (mapped === 'think') {
                this.activeTrick = null;
                this.sitting = true;
            } else if (mapped === 'listen') {
                this.activeTrick = null;
                this.sitting = false;
            } else if (mapped === 'sleep') {
                this.activeTrick = null;
            }
        }

        if (this.isReducedMotionFn()) {
            this.renderOnce();
        }
    }

    poke() {
        this.petGlow = 1.0;
        if (this.offline) {
            // Wake briefly with a cute yawn/head lift when tapped while offline
            this.triggerTrick('yawn');
            this.spawnHearts(2);
            return 'yawn';
        }
        const pick = TRICK_CYCLE[this.trickCycleIndex % TRICK_CYCLE.length];
        this.trickCycleIndex++;
        if (pick === 'sit_toggle') {
            this.sitting = !this.sitting;
            this.activeTrick = null;
            this.spawnHearts(3);
            if (this.onTrickFeedback) this.onTrickFeedback(this.sitting ? 'sit' : 'stand');
            if (this.isReducedMotionFn()) this.renderOnce();
            return this.sitting ? 'sit' : 'stand';
        }
        this.triggerTrick(pick);
        if (this.isReducedMotionFn()) this.renderOnce();
        return pick;
    }

    triggerTrick(name) {
        const dur = TRICK_DURATIONS[name];
        if (!dur) return false;
        this.activeTrick = {
            name,
            start: this.elapsed,
            duration: dur,
            dir: Math.random() < 0.5 ? 1 : -1,
        };
        if (name === 'pet_lean' || name === 'double_hop' || name === 'play_bow' || name === 'spin') {
            this.sitting = false;
            this.spawnHearts(name === 'pet_lean' ? 6 : 4);
        } else if (name === 'howl') {
            this.sitting = true;
            this.spawnNotes(4);
        } else if (name === 'wet_shake') {
            this.sitting = false;
            this.shakeDropTimer = 0;
        }
        if (this.onTrickFeedback) this.onTrickFeedback(name);
        return true;
    }

    getState() {
        return {
            mode: this.mode,
            mood: this.rawMood,
            sitting: this.sitting,
            activeTrick: this.activeTrick ? this.activeTrick.name : null,
            orbitYaw: Number(this.orbitYaw.toFixed(3)),
            orbitPitch: Number(this.orbitPitch.toFixed(3)),
            compact: this.compact,
        };
    }

    async ensureInit() {
        if (this.mode !== 'pending' || this.disposed) return this.mode;
        if (this._initPromise) return this._initPromise;
        this._initPromise = (async () => {
            const THREE = await loadThree();
            if (this.disposed) return 'fallback2d';
            if (!THREE) {
                this.mode = 'fallback2d';
                return this.mode;
            }
            try {
                this.THREE = THREE;
                this._initThreeScene(THREE);
                this.mode = 'three';
                this.resize();
            } catch (_) {
                this.mode = 'fallback2d';
            }
            return this.mode;
        })();
        return this._initPromise;
    }

    _initThreeScene(THREE) {
        const renderer = new THREE.WebGLRenderer({
            canvas: this.canvas,
            alpha: true,
            antialias: !this.isSoftwareGl,
            powerPreference: 'high-performance',
            preserveDrawingBuffer: false,
        });
        renderer.setClearColor(0x000000, 0);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.12;
        renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
        renderer.shadowMap.enabled = !this.isSoftwareGl;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer = renderer;

        const scene = new THREE.Scene();
        scene.environment = buildStudioEnvironment(THREE, renderer, this.disposables);
        this.scene = scene;

        const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
        this.camera = camera;

        // 3-Point Warm/Cool Observatory Lighting Rig
        const hemi = new THREE.HemisphereLight(0xdcebff, 0x262a3d, 0.98);
        scene.add(hemi);

        const keyLight = new THREE.DirectionalLight(0xfff4e4, 1.85);
        keyLight.position.set(2.8, 4.6, 3.8);
        if (!this.isSoftwareGl) {
            keyLight.castShadow = true;
            keyLight.shadow.mapSize.width = 512;
            keyLight.shadow.mapSize.height = 512;
            keyLight.shadow.camera.near = 0.5;
            keyLight.shadow.camera.far = 14;
            const d = 1.65;
            keyLight.shadow.camera.left = -d;
            keyLight.shadow.camera.right = d;
            keyLight.shadow.camera.top = d;
            keyLight.shadow.camera.bottom = -d;
            keyLight.shadow.bias = -0.0008;
            keyLight.shadow.normalBias = 0.02;
        }
        scene.add(keyLight);
        this._keyLight = keyLight;

        const fillLight = new THREE.DirectionalLight(0xbcd8ff, 0.55);
        fillLight.position.set(-3.2, 2.2, 2.5);
        scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(0xd0e9ff, 1.15);
        rimLight.position.set(-2.2, 2.5, -3.4);
        scene.add(rimLight);
        this._rimLight = rimLight;
        this._rimColorTarget = new THREE.Color(0xd0e9ff);

        // Ground shadow receiver + soft radial contact shadow disc
        const shadowFloorGeo = new THREE.PlaneGeometry(4.0, 4.0);
        shadowFloorGeo.rotateX(-Math.PI / 2);
        const shadowFloorMat = new THREE.ShadowMaterial({ opacity: 0.28 });
        this.disposables.push(shadowFloorGeo, shadowFloorMat);
        const shadowFloor = new THREE.Mesh(shadowFloorGeo, shadowFloorMat);
        shadowFloor.position.y = 0.001;
        shadowFloor.receiveShadow = true;
        scene.add(shadowFloor);

        const contactTex = makeContactShadowTexture(THREE, this.disposables);
        const contactGeo = new THREE.PlaneGeometry(1.75, 2.05);
        contactGeo.rotateX(-Math.PI / 2);
        const contactMat = new THREE.MeshBasicMaterial({
            map: contactTex,
            transparent: true,
            opacity: 0.72,
            depthWrite: false,
        });
        this.disposables.push(contactGeo, contactMat);
        const contactMesh = new THREE.Mesh(contactGeo, contactMat);
        contactMesh.position.set(0, 0.004, -0.04);
        scene.add(contactMesh);
        this._contactShadow = contactMesh;

        // Subtle cyan floor pulse rings for listening mood
        for (let i = 0; i < 2; i++) {
            const rGeo = new THREE.RingGeometry(0.76, 0.79, 48);
            rGeo.rotateX(-Math.PI / 2);
            const rMat = new THREE.MeshBasicMaterial({
                color: 0x4be2ff,
                transparent: true,
                opacity: 0,
                depthWrite: false,
                side: THREE.DoubleSide,
            });
            this.disposables.push(rGeo, rMat);
            const rMesh = new THREE.Mesh(rGeo, rMat);
            rMesh.position.set(0, 0.008, 0);
            scene.add(rMesh);
            this._listenRings.push(rMesh);
        }

        // Build Minecraft Wolf Rig
        this.rig = buildMinecraftWolfRig(THREE, this.disposables);
        scene.add(this.rig.root);

        // Pre-allocate Pixel Particle Pool (zero GC per frame)
        this._particleTex = {
            heart: makePixelHeartTexture(THREE, this.disposables),
            zzz: makePixelZzzTexture(THREE, this.disposables),
            note: makePixelNoteTexture(THREE, this.disposables),
            drop: makePixelDropletTexture(THREE, this.disposables),
        };
        for (let i = 0; i < 20; i++) {
            const spMat = new THREE.SpriteMaterial({
                map: this._particleTex.heart,
                transparent: true,
                opacity: 0,
                depthWrite: false,
            });
            this.disposables.push(spMat);
            const sp = new THREE.Sprite(spMat);
            sp.visible = false;
            scene.add(sp);
            this._particles.push({
                sprite: sp,
                active: false,
                kind: 'heart',
                age: 0,
                life: 1,
                vx: 0, vy: 0, vz: 0,
                baseScale: 0.2,
                swayPhase: 0,
            });
        }

        if (!this.isSoftwareGl) {
            try { renderer.compile(scene, camera); } catch (_) {}
        }
    }

    _spawnParticle(kind, x, y, z, vx, vy, vz, life, scale) {
        if (this.mode !== 'three') return;
        const slot = this._particles.find(p => !p.active);
        if (!slot) return;
        slot.active = true;
        slot.kind = kind;
        slot.age = 0;
        slot.life = life;
        slot.vx = vx;
        slot.vy = vy;
        slot.vz = vz;
        slot.baseScale = scale;
        slot.swayPhase = Math.random() * Math.PI * 2;
        slot.sprite.material.map = this._particleTex[kind] || this._particleTex.heart;
        slot.sprite.material.opacity = 1;
        slot.sprite.position.set(x, y, z);
        slot.sprite.scale.set(scale, scale, 1);
        slot.sprite.visible = true;
    }

    spawnHearts(count = 5) {
        for (let i = 0; i < count; i++) {
            const ang = (Math.random() - 0.5) * Math.PI * 1.4;
            const r = 0.22 + Math.random() * 0.36;
            this._spawnParticle(
                'heart',
                Math.sin(ang) * r,
                0.98 + Math.random() * 0.28,
                0.32 + Math.cos(ang) * r * 0.6,
                (Math.random() - 0.5) * 0.22,
                0.52 + Math.random() * 0.34,
                (Math.random() - 0.5) * 0.18,
                0.95 + Math.random() * 0.45,
                0.20 + Math.random() * 0.08
            );
        }
    }

    spawnNotes(count = 3) {
        for (let i = 0; i < count; i++) {
            this._spawnParticle(
                'note',
                (Math.random() - 0.5) * 0.36,
                1.22 + i * 0.08,
                0.42 + (Math.random() - 0.5) * 0.16,
                (Math.random() - 0.5) * 0.28,
                0.45 + Math.random() * 0.25,
                (Math.random() - 0.5) * 0.14,
                1.1 + Math.random() * 0.35,
                0.18 + Math.random() * 0.05
            );
        }
    }

    spawnShakeDroplets(count = 4) {
        for (let i = 0; i < count; i++) {
            const a = Math.random() * Math.PI * 2;
            const spd = 0.9 + Math.random() * 0.7;
            this._spawnParticle(
                'drop',
                Math.cos(a) * 0.34,
                0.68 + Math.random() * 0.32,
                (Math.random() - 0.5) * 0.75,
                Math.cos(a) * spd,
                0.42 + Math.random() * 0.45,
                Math.sin(a) * spd,
                0.55 + Math.random() * 0.25,
                0.09 + Math.random() * 0.04
            );
        }
    }

    resize() {
        const c = this.canvas;
        if (!c) return;
        const rect = c.getBoundingClientRect();
        const cssW = Math.max(40, Math.round(rect.width || (this.compact ? 72 : 240)));
        const cssH = Math.max(40, Math.round(rect.height || (this.compact ? 72 : 240)));

        if (this.mode === 'three' && this.renderer && this.camera) {
            const dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
            this.renderer.setPixelRatio(dpr);
            this.renderer.setSize(cssW, cssH, false);
            this.camera.aspect = cssW / cssH;
            this.camera.updateProjectionMatrix();
        } else if (this.mode === 'fallback2d') {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const tw = Math.round(cssW * dpr);
            const th = Math.round(cssH * dpr);
            if (c.width !== tw || c.height !== th) {
                c.width = tw;
                c.height = th;
            }
        }
    }

    start() {
        if (this.running || this.disposed) return;
        this.running = true;
        this.lastMs = performance.now();

        this.ensureInit().then(() => {
            if (!this.running || this.disposed) return;
            this.resize();
            this.step(0.016);
            this.renderFrame();
            if (this.isReducedMotionFn()) {
                this.running = false;
                return;
            }
            const tick = (now) => {
                if (!this.running || this.disposed) {
                    this.frameId = 0;
                    return;
                }
                const dt = clamp((now - this.lastMs) / 1000, 0.0005, 0.05);
                this.lastMs = now;
                this.step(dt);
                this.renderFrame();
                if (this.isSoftwareGl && this.mode === 'three' && this.renderer) {
                    this._afterSoftwareDraw(() => tick(performance.now()));
                } else {
                    this.frameId = requestAnimationFrame(tick);
                }
            };
            this.frameId = requestAnimationFrame(tick);
        });
    }

    _afterSoftwareDraw(cb) {
        try {
            const gl = this.renderer.getContext();
            if (gl && typeof gl.fenceSync === 'function') {
                const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
                gl.flush();
                const poll = () => {
                    if (!this.running || this.disposed) {
                        if (sync) gl.deleteSync(sync);
                        return;
                    }
                    const st = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
                    if (st === gl.UNSIGNALED) {
                        this.frameId = window.setTimeout(poll, 5);
                    } else {
                        if (sync) gl.deleteSync(sync);
                        this.frameId = window.setTimeout(cb, 80);
                    }
                };
                this.frameId = window.setTimeout(poll, 5);
                return;
            }
        } catch (_) {}
        this.frameId = window.setTimeout(cb, 80);
    }

    stop() {
        this.running = false;
        this.dragging = false;
        this.dragMoved = false;
        if (this.frameId) {
            cancelAnimationFrame(this.frameId);
            clearTimeout(this.frameId);
            this.frameId = 0;
        }
    }

    renderOnce() {
        this.ensureInit().then(() => {
            if (this.disposed) return;
            this.resize();
            this.step(0.016);
            this.renderFrame();
        });
    }

    // ── Layered Spring-Damped Animation Brain (18+ Smooth Behaviors) ─────────

    step(dt) {
        this.elapsed += dt;
        const t = this.elapsed;

        // 1. Mood channel smooth blends
        this.compactMix = damp(this.compactMix, this.compact ? 1 : 0, 7.5, dt);
        this.thinkMix = damp(this.thinkMix, this.mood === 'think' ? 1 : 0, 5.2, dt);
        this.happyMix = damp(this.happyMix, this.mood === 'happy' ? 1 : 0, 6.0, dt);
        this.listenMix = damp(this.listenMix, (this.mood === 'listen' || this.dictating) ? 1 : 0, 6.2, dt);
        this.sleepMix = damp(this.sleepMix, this.mood === 'sleep' ? 1 : 0, 3.4, dt);
        this.petGlow = Math.max(0, this.petGlow - dt * 0.72);

        const wantsSit = (this.sitting || this.mood === 'think') && this.sleepMix < 0.35;
        this.sitMix = damp(this.sitMix, wantsSit ? 1 : 0, 5.5, dt);

        // 2. Blinking (natural single + occasional double blink)
        if (t >= this.nextBlink) {
            this.blinkAt = t;
            this.nextBlink = t + (Math.random() < 0.22 ? 0.26 : 2.3 + Math.random() * 3.4);
        }
        const bk = (t - this.blinkAt) / 0.14;
        this.blink = bk >= 0 && bk < 1 ? 1 - Math.sin(bk * Math.PI) : 1;

        // 3. Autonomous Idle Behavior Director (keeps idle stage genuinely alive!)
        if (this.activeTrick) {
            if (t - this.activeTrick.start >= this.activeTrick.duration) {
                this.activeTrick = null;
                this.nextAutoActAt = t + 4.8 + Math.random() * 5.2;
            }
        } else if (this.mood === 'idle' && !this.dragging && !this.compact && t >= this.nextAutoActAt) {
            let pick = AUTONOMOUS_IDLE_ACTS[Math.floor(Math.random() * AUTONOMOUS_IDLE_ACTS.length)];
            if (pick === this.lastAutoActName) {
                pick = AUTONOMOUS_IDLE_ACTS[(AUTONOMOUS_IDLE_ACTS.indexOf(pick) + 1) % AUTONOMOUS_IDLE_ACTS.length];
            }
            this.lastAutoActName = pick;
            if (pick === 'sit_rest') {
                this.sitting = !this.sitting;
                this.nextAutoActAt = t + 5.5 + Math.random() * 4.5;
            } else {
                if (pick === 'play_bow' || pick === 'wet_shake' || pick === 'sniff') {
                    this.sitting = false;
                }
                this.triggerTrick(pick);
            }
        }

        // 4. Cursor 3D Gaze Spring
        let tgx = Math.sin(t * 0.52) * 0.24;
        let tgy = Math.sin(t * 0.37) * 0.12;
        if (this.gazePtr && this.canvas) {
            const r = this.canvas.getBoundingClientRect();
            if (r.width > 0) {
                tgx = clamp((this.gazePtr.x - (r.left + r.width * 0.5)) / 280, -1, 1);
                tgy = clamp((this.gazePtr.y - (r.top + r.height * 0.45)) / 240, -1, 1);
            }
        }
        if (this.sleepMix > 0.5) {
            tgx = 0;
            tgy = 0.4;
        }
        // Second-order spring on gaze
        const gk = 72, gd = 13;
        this.gazeVx += (gk * (tgx - this.gazeX) - gd * this.gazeVx) * dt;
        this.gazeVy += (gk * (tgy - this.gazeY) - gd * this.gazeVy) * dt;
        this.gazeX += this.gazeVx * dt;
        this.gazeY += this.gazeVy * dt;

        // 5. Camera Orbit Inertia + Gentle Auto-Return
        if (!this.dragging) {
            this.orbitYaw += this.orbitVelYaw * dt;
            this.orbitPitch = clamp(this.orbitPitch + this.orbitVelPitch * dt, -0.2, 0.84);
            const decay = Math.exp(-5.4 * dt);
            this.orbitVelYaw *= decay;
            this.orbitVelPitch *= decay;

            // After 4.2s without orbiting, smoothly glide back to flattering 3/4 view
            if (t - this.lastOrbitInteractAt > 4.2) {
                // Shortest-angle wrap around 2*PI so orbiting 360° never unwinds backwards
                let diff = ((this.defaultYaw - this.orbitYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
                if (diff < -Math.PI) diff += Math.PI * 2;
                this.orbitYaw += diff * (1 - Math.exp(-1.8 * dt));
                this.orbitPitch = damp(this.orbitPitch, this.defaultPitch, 1.8, dt);
            }
        }

        // 6. Compute Target Pose across all Layers
        const breathFreq = lerp(2.15, 1.05, this.sleepMix);
        const breathAmp = lerp(0.14 * P, 0.24 * P, this.sleepMix);
        const breath = Math.sin(t * breathFreq);

        // Baseline Standing Pose
        let tgtRootY = 0;
        let tgtRootZ = 0;
        let tgtRootYaw = 0;
        let tgtRootRoll = 0;

        let tgtBodyY = 9.0 * P + breath * breathAmp;
        let tgtBodyPitch = 0;
        let tgtBodyYaw = 0;
        let tgtBodyRoll = 0;
        let tgtHindPitch = 0;
        let tgtHindRoll = 0;
        let tgtManePitch = 0;
        let tgtManeRoll = 0;
        let tgtManeY = 0.1 * P;

        let tgtNeckPitch = 0;
        let tgtNeckYaw = 0;
        let tgtHeadPitch = this.gazeY * 0.28 + Math.sin(t * 1.1) * 0.03;
        let tgtHeadYaw = this.gazeX * 0.46;
        let tgtHeadRoll = -this.gazeX * 0.07;

        let tgtJawOpen = 0.03;
        let tgtTongueOut = 0;

        // Subtle alive ear micro-twitches
        const earTwitchL = Math.pow(Math.max(0, Math.sin(t * 1.9 + 0.7) * Math.sin(t * 5.3)), 8) * 0.28;
        const earTwitchR = Math.pow(Math.max(0, Math.sin(t * 1.6 + 2.4) * Math.sin(t * 4.7)), 8) * 0.28;
        let tgtEarLPitch = 0.05 + earTwitchL * 0.4;
        let tgtEarLRoll = -0.06 - earTwitchL;
        let tgtEarLYaw = 0.08 + this.gazeX * 0.14;
        let tgtEarRPitch = 0.05 + earTwitchR * 0.4;
        let tgtEarRRoll = 0.06 + earTwitchR;
        let tgtEarRYaw = -0.08 + this.gazeX * 0.14;

        // Four legs baseline standing
        let tgtFlY = 7.5 * P, tgtFlZ = 3.7 * P, tgtFlRotX = 0, tgtFlRotZ = 0;
        let tgtFrY = 7.5 * P, tgtFrZ = 3.7 * P, tgtFrRotX = 0, tgtFrRotZ = 0;
        let tgtBlY = 7.5 * P, tgtBlZ = -5.0 * P, tgtBlRotX = 0, tgtBlRotZ = 0;
        let tgtBrY = 7.5 * P, tgtBrZ = -5.0 * P, tgtBrRotX = 0, tgtBrRotZ = 0;

        let tgtTailBasePitch = -0.44 + breath * 0.04;
        let tgtTailTipPitch = 0.22;
        let wagRate = this.hoveringCanvas ? 8.5 : 3.4;
        let wagAmp = this.hoveringCanvas ? 0.46 : 0.20;
        let tgtHappyEyes = 0;
        let tgtSquint = 0;
        let tgtSquashY = 1 + breath * 0.014;

        // ── Layer A: Sit Pose Blend ──
        if (this.sitMix > 0.001) {
            const s = this.sitMix;
            tgtBodyY = lerp(tgtBodyY, 6.2 * P + breath * 0.1 * P, s);
            tgtBodyPitch = lerp(tgtBodyPitch, -0.68, s);
            tgtManePitch = lerp(tgtManePitch, 0.22, s);
            tgtNeckPitch = lerp(tgtNeckPitch, 0.44, s);
            // Front legs stay vertical & planted under chest
            tgtFlY = lerp(tgtFlY, 7.5 * P, s);
            tgtFrY = lerp(tgtFrY, 7.5 * P, s);
            tgtFlZ = lerp(tgtFlZ, 3.6 * P, s);
            tgtFrZ = lerp(tgtFrZ, 3.6 * P, s);
            tgtFlRotX = lerp(tgtFlRotX, -0.10, s);
            tgtFrRotX = lerp(tgtFrRotX, -0.10, s);
            // Hind legs tuck cleanly forward onto the floor
            tgtBlY = lerp(tgtBlY, 1.35 * P, s);
            tgtBrY = lerp(tgtBrY, 1.35 * P, s);
            tgtBlZ = lerp(tgtBlZ, -3.2 * P, s);
            tgtBrZ = lerp(tgtBrZ, -3.2 * P, s);
            tgtBlRotX = lerp(tgtBlRotX, -1.48, s);
            tgtBrRotX = lerp(tgtBrRotX, -1.48, s);
            tgtBlRotZ = lerp(tgtBlRotZ, 0.14, s);
            tgtBrRotZ = lerp(tgtBrRotZ, -0.14, s);
            // Tail sweeps low behind
            tgtTailBasePitch = lerp(tgtTailBasePitch, 0.46, s);
            tgtTailTipPitch = lerp(tgtTailTipPitch, 0.26, s);
        }

        // ── Layer B: Sleep / Offline Curled Nap Pose ──
        if (this.sleepMix > 0.001) {
            const sl = this.sleepMix;
            tgtBodyY = lerp(tgtBodyY, 3.6 * P + breath * 0.18 * P, sl);
            tgtBodyPitch = lerp(tgtBodyPitch, 0.05, sl);
            tgtBodyYaw = lerp(tgtBodyYaw, 0.12, sl);
            tgtManePitch = lerp(tgtManePitch, 0.12, sl);
            tgtNeckPitch = lerp(tgtNeckPitch, 0.34, sl);
            tgtHeadPitch = lerp(tgtHeadPitch, 0.28, sl);
            tgtHeadYaw = lerp(tgtHeadYaw, 0.28, sl);
            tgtHeadRoll = lerp(tgtHeadRoll, 0.22, sl);
            tgtEarLPitch = lerp(tgtEarLPitch, -0.45, sl);
            tgtEarRPitch = lerp(tgtEarRPitch, -0.45, sl);
            tgtEarLRoll = lerp(tgtEarLRoll, -0.35, sl);
            tgtEarRRoll = lerp(tgtEarRRoll, 0.35, sl);
            // Tuck all 4 paws neatly flat
            tgtFlY = lerp(tgtFlY, 1.15 * P, sl);
            tgtFrY = lerp(tgtFrY, 1.15 * P, sl);
            tgtFlZ = lerp(tgtFlZ, 3.8 * P, sl);
            tgtFrZ = lerp(tgtFrZ, 3.8 * P, sl);
            tgtFlRotX = lerp(tgtFlRotX, -1.52, sl);
            tgtFrRotX = lerp(tgtFrRotX, -1.52, sl);
            tgtBlY = lerp(tgtBlY, 1.15 * P, sl);
            tgtBrY = lerp(tgtBrY, 1.15 * P, sl);
            tgtBlZ = lerp(tgtBlZ, -4.6 * P, sl);
            tgtBrZ = lerp(tgtBrZ, -4.6 * P, sl);
            tgtBlRotX = lerp(tgtBlRotX, -1.48, sl);
            tgtBrRotX = lerp(tgtBrRotX, -1.48, sl);
            tgtTailBasePitch = lerp(tgtTailBasePitch, -0.15, sl);
            wagRate = lerp(wagRate, 0.7, sl);
            wagAmp = lerp(wagAmp, 0.05, sl);
            tgtSquint = lerp(tgtSquint, 1.0, sl);

            // Emit gentle Zzz pixel sprites while sleeping
            if (sl > 0.7 && !this.activeTrick) {
                this.sleepZTimer -= dt;
                if (this.sleepZTimer <= 0) {
                    this.sleepZTimer = 1.35 + Math.random() * 0.55;
                    this._spawnParticle('zzz', 0.14, 0.76, 0.52, 0.08, 0.28, 0.02, 1.85, 0.15);
                }
            }
        }

        // ── Layer C: Thinking / Routing Mood ──
        if (this.thinkMix > 0.01) {
            const th = this.thinkMix;
            const tiltWave = Math.sin(t * 1.15);
            tgtHeadRoll += (0.44 * (tiltWave >= 0 ? 1 : -1) * smoothstep(0.1, 0.7, Math.abs(tiltWave))) * th;
            tgtHeadPitch += (-0.12 + Math.sin(t * 0.8) * 0.06) * th;
            tgtEarLPitch += 0.18 * th;
            tgtEarRPitch -= 0.14 * th;
            tgtEarLRoll -= 0.08 * th;
            tgtEarRRoll += 0.22 * th;
            wagRate = lerp(wagRate, 2.2, th);
            wagAmp = lerp(wagAmp, 0.16, th);
            tgtSquint = Math.max(tgtSquint, 0.26 * th);
        }

        // ── Layer D: Happy / Result Found Mood ──
        if (this.happyMix > 0.01 || this.petGlow > 0.01) {
            const hp = Math.max(this.happyMix, this.petGlow);
            wagRate = lerp(wagRate, 14.5, hp);
            wagAmp = lerp(wagAmp, 0.72, hp);
            tgtTailBasePitch = lerp(tgtTailBasePitch, 0.42, hp * 0.85);
            tgtJawOpen = Math.max(tgtJawOpen, (0.24 + Math.sin(t * 16) * 0.06) * hp);
            tgtTongueOut = Math.max(tgtTongueOut, (0.85 + Math.sin(t * 16) * 0.15) * hp);
            tgtEarLPitch += 0.15 * hp;
            tgtEarRPitch += 0.15 * hp;
        }

        // ── Layer E: Active Listening Mood ──
        if (this.listenMix > 0.01) {
            const ls = this.listenMix;
            tgtManePitch += 0.10 * ls;
            tgtNeckPitch -= 0.06 * ls;
            tgtEarLPitch += (0.26 + Math.sin(t * 4.2) * 0.08) * ls;
            tgtEarRPitch += (0.26 + Math.cos(t * 3.8) * 0.08) * ls;
            tgtEarLYaw += 0.22 * ls;
            tgtEarRYaw -= 0.22 * ls;
            tgtTailBasePitch = lerp(tgtTailBasePitch, 0.25, ls);
            wagRate = lerp(wagRate, 6.2, ls);
            wagAmp = lerp(wagAmp, 0.26, ls);
        }

        // ── Layer F: One-Shot Tricks & Autonomous Behaviors ──
        if (this.activeTrick) {
            const tr = this.activeTrick;
            const u = clamp((t - tr.start) / tr.duration, 0, 1);
            const env = Math.sin(u * Math.PI); // Clean 0 -> 1 -> 0 envelope

            if (tr.name === 'pet_lean') {
                // Blissful head-petting lean, ^ ^ eyes, panting, turbo wag
                const hold = smoothstep(0, 0.22, u) * (1 - smoothstep(0.75, 1, u));
                tgtHeadPitch -= 0.28 * hold;
                tgtHeadRoll += 0.26 * tr.dir * hold;
                tgtBodyY -= 0.55 * P * hold;
                tgtEarLPitch -= 0.34 * hold;
                tgtEarRPitch -= 0.34 * hold;
                tgtEarLRoll -= 0.36 * hold;
                tgtEarRRoll += 0.36 * hold;
                tgtHappyEyes = Math.max(tgtHappyEyes, hold);
                tgtJawOpen = Math.max(tgtJawOpen, 0.30 * hold);
                tgtTongueOut = Math.max(tgtTongueOut, 1.0 * hold);
                wagRate = 17.5;
                wagAmp = 0.84;
                tgtTailBasePitch = 0.52;
            } else if (tr.name === 'double_hop') {
                // Anticipation squash -> first joyful jump -> soft land -> mini second hop
                const hop1 = u > 0.12 && u < 0.56 ? Math.sin(((u - 0.12) / 0.44) * Math.PI) : 0;
                const hop2 = u > 0.58 && u < 0.90 ? Math.sin(((u - 0.58) / 0.32) * Math.PI) : 0;
                const sqPre = u < 0.14 ? Math.sin((u / 0.14) * Math.PI) : 0;
                const sqMid = u > 0.52 && u < 0.62 ? Math.sin(((u - 0.52) / 0.10) * Math.PI) : 0;
                const hVal = hop1 * 0.56 + hop2 * 0.28;
                tgtRootY += hVal;
                tgtSquashY = 1 - (sqPre * 0.14 + sqMid * 0.10) + (hop1 * 0.10 + hop2 * 0.06);
                tgtBodyPitch -= (hop1 * 0.18 + hop2 * 0.10);
                // Tuck paws cutely in midair
                const air = clamp(hVal * 2.2, 0, 1);
                tgtFlRotX += 0.55 * air;
                tgtFrRotX += 0.55 * air;
                tgtBlRotX -= 0.55 * air;
                tgtBrRotX -= 0.55 * air;
                tgtHappyEyes = Math.max(tgtHappyEyes, env);
                tgtJawOpen = Math.max(tgtJawOpen, 0.32 * env);
                tgtTongueOut = Math.max(tgtTongueOut, 1.0 * env);
                wagRate = 16;
                wagAmp = 0.78;
                tgtTailBasePitch = 0.58;
            } else if (tr.name === 'spin') {
                // Joyful 360° trotting spin with bank lean & flying tail
                const ease = smoothstep(0.05, 0.92, u);
                tgtRootYaw += ease * Math.PI * 2 * tr.dir;
                tgtRootY += Math.abs(Math.sin(u * Math.PI * 4)) * 0.12 * env;
                tgtRootRoll += -0.18 * tr.dir * env;
                tgtHeadYaw += 0.32 * tr.dir * env;
                // Synchronized 4-leg trot stride
                const stride = Math.sin(u * Math.PI * 8) * 0.62 * env;
                tgtFlRotX += stride;
                tgtBrRotX += stride;
                tgtFrRotX -= stride;
                tgtBlRotX -= stride;
                tgtHappyEyes = Math.max(tgtHappyEyes, env * 0.85);
                tgtJawOpen = Math.max(tgtJawOpen, 0.26 * env);
                tgtTongueOut = Math.max(tgtTongueOut, 0.95 * env);
                wagRate = 16;
                wagAmp = 0.75;
            } else if (tr.name === 'play_bow') {
                // Iconic dog Play Bow / Morning Stretch!
                const hold = smoothstep(0, 0.22, u) * (1 - smoothstep(0.76, 1, u));
                tgtBodyY = lerp(tgtBodyY, 6.2 * P, hold);
                tgtBodyPitch = lerp(tgtBodyPitch, 0.52, hold);
                tgtManePitch = lerp(tgtManePitch, 0.14, hold);
                tgtNeckPitch = lerp(tgtNeckPitch, -0.58, hold);
                tgtHeadPitch = lerp(tgtHeadPitch, -0.22, hold);
                // Stretch front legs forward flat on ground
                tgtFlY = lerp(tgtFlY, 1.35 * P, hold);
                tgtFrY = lerp(tgtFrY, 1.35 * P, hold);
                tgtFlZ = lerp(tgtFlZ, 4.6 * P, hold);
                tgtFrZ = lerp(tgtFrZ, 4.6 * P, hold);
                tgtFlRotX = lerp(tgtFlRotX, -1.48, hold);
                tgtFrRotX = lerp(tgtFrRotX, -1.48, hold);
                // Keep hind legs upright with rump high!
                tgtBlRotX = lerp(tgtBlRotX, 0.14, hold);
                tgtBrRotX = lerp(tgtBrRotX, 0.14, hold);
                tgtTailBasePitch = lerp(tgtTailBasePitch, 0.72, hold);
                wagRate = 15;
                wagAmp = 0.74;
                tgtJawOpen = Math.max(tgtJawOpen, 0.26 * hold);
                tgtTongueOut = Math.max(tgtTongueOut, 0.9 * hold);
            } else if (tr.name === 'wet_shake') {
                // Iconic Minecraft Wet-Wolf Helical Body Shake rippling front-to-back!
                const shakeEnv = smoothstep(0.05, 0.22, u) * (1 - smoothstep(0.74, 0.96, u));
                const phase = u * Math.PI * 15;
                tgtHeadRoll += Math.sin(phase) * 0.72 * shakeEnv;
                tgtManeRoll += Math.sin(phase - 0.55) * 0.58 * shakeEnv;
                tgtHindRoll += Math.sin(phase - 1.15) * 0.44 * shakeEnv;
                tgtEarLRoll -= (0.42 + Math.sin(phase - 0.3) * 0.35) * shakeEnv;
                tgtEarRRoll += (0.42 - Math.sin(phase - 0.3) * 0.35) * shakeEnv;
                tgtBodyY -= 0.45 * P * shakeEnv;
                tgtSquint = Math.max(tgtSquint, 0.85 * shakeEnv);
                wagRate = 18;
                wagAmp = 0.85;
                if (shakeEnv > 0.45) {
                    this.shakeDropTimer -= dt;
                    if (this.shakeDropTimer <= 0) {
                        this.shakeDropTimer = 0.09;
                        this.spawnShakeDroplets(2);
                    }
                }
            } else if (tr.name === 'howl') {
                // Adorable skyward mini-howl
                const hold = smoothstep(0.06, 0.28, u) * (1 - smoothstep(0.76, 1, u));
                tgtNeckPitch -= 0.42 * hold;
                tgtHeadPitch -= 0.54 * hold;
                tgtHeadYaw *= (1 - hold);
                tgtHeadRoll *= (1 - hold);
                tgtJawOpen = Math.max(tgtJawOpen, 0.46 * hold);
                tgtEarLPitch -= 0.35 * hold;
                tgtEarRPitch -= 0.35 * hold;
                tgtEarLRoll -= 0.22 * hold;
                tgtEarRRoll += 0.22 * hold;
                tgtSquint = Math.max(tgtSquint, 0.72 * hold);
                tgtTailBasePitch = lerp(tgtTailBasePitch, 0.52, hold);
                wagRate = 5.5;
                wagAmp = 0.24;
            } else if (tr.name === 'sniff') {
                // Curious ground sniff with rapid little nose bobs
                const hold = smoothstep(0, 0.2, u) * (1 - smoothstep(0.8, 1, u));
                tgtBodyPitch += 0.22 * hold;
                tgtNeckPitch += 0.44 * hold;
                tgtHeadPitch += (0.36 + Math.sin(u * Math.PI * 16) * 0.08) * hold;
                tgtHeadYaw += Math.sin(u * Math.PI * 4) * 0.38 * hold;
                tgtEarLPitch += 0.22 * hold;
                tgtEarRPitch += 0.22 * hold;
                tgtFlRotX += Math.sin(u * Math.PI * 2) * 0.16 * hold;
            } else if (tr.name === 'yawn') {
                // Big cozy yawn with jaw stretch & curling tongue
                const hold = smoothstep(0.08, 0.32, u) * (1 - smoothstep(0.72, 0.96, u));
                tgtHeadPitch -= 0.24 * hold;
                tgtJawOpen = Math.max(tgtJawOpen, 0.56 * hold);
                tgtTongueOut = Math.max(tgtTongueOut, 1.05 * hold);
                tgtSquint = Math.max(tgtSquint, 0.92 * hold);
                tgtEarLPitch -= 0.26 * hold;
                tgtEarRPitch -= 0.26 * hold;
            } else if (tr.name === 'head_tilt_curious') {
                const hold = smoothstep(0, 0.22, u) * (1 - smoothstep(0.76, 1, u));
                tgtHeadRoll += 0.46 * tr.dir * hold;
                tgtEarLPitch += (tr.dir > 0 ? 0.22 : -0.14) * hold;
                tgtEarRPitch += (tr.dir < 0 ? 0.22 : -0.14) * hold;
                wagRate = 6.5;
                wagAmp = 0.34;
            } else if (tr.name === 'look_around') {
                const sweep = Math.sin(u * Math.PI * 2);
                tgtHeadYaw += sweep * 0.58 * env;
                tgtNeckYaw += sweep * 0.18 * env;
                tgtEarLPitch += 0.15 * env;
                tgtEarRPitch += 0.15 * env;
            } else if (tr.name === 'startle') {
                // Quick startled recoil + flattened ears + brief head shake
                const hop = u < 0.38 ? Math.sin((u / 0.38) * Math.PI) : 0;
                const shake = u > 0.32 ? Math.sin((u - 0.32) * Math.PI * 10) * (1 - u) : 0;
                tgtRootY += hop * 0.26;
                tgtRootZ -= Math.sin(u * Math.PI) * 0.22;
                tgtEarLPitch -= 0.52 * env;
                tgtEarRPitch -= 0.52 * env;
                tgtEarLRoll -= 0.45 * env;
                tgtEarRRoll += 0.45 * env;
                tgtHeadYaw += shake * 0.45;
                tgtTailBasePitch = -0.95;
                wagAmp = 0.08;
            }
        }

        // 7. Continuous Tail Wag Phase + 2-Segment Wave Follow-Through
        this.tailWagPhase += dt * wagRate;
        const tailTargetYaw = Math.sin(this.tailWagPhase) * wagAmp;
        this.tailBaseYaw = damp(this.tailBaseYaw, tailTargetYaw, 15, dt);
        // Tip lags behind base with a spring so it whips fluidly!
        const tipTarget = Math.sin(this.tailWagPhase - 0.72) * (wagAmp * 0.65);
        this.tailTipVel += (140 * (tipTarget - this.tailTipYaw) - 13 * this.tailTipVel) * dt;
        this.tailTipYaw += this.tailTipVel * dt;

        // 8. Exponentially Damp ALL Joints (silky butter smoothness across every state change!)
        const j = this.j;
        const fast = 13.0;
        const med = 9.5;
        const soft = 7.0;

        j.rootY = damp(j.rootY, tgtRootY, fast, dt);
        j.rootZ = damp(j.rootZ, tgtRootZ, med, dt);
        // Handle spin yaw wrap cleanly
        if (this.activeTrick && this.activeTrick.name === 'spin') {
            j.rootYaw = damp(j.rootYaw, tgtRootYaw, 16, dt);
        } else {
            j.rootYaw = j.rootYaw % (Math.PI * 2);
            if (j.rootYaw > Math.PI) j.rootYaw -= Math.PI * 2;
            if (j.rootYaw < -Math.PI) j.rootYaw += Math.PI * 2;
            j.rootYaw = damp(j.rootYaw, tgtRootYaw, med, dt);
        }
        j.rootRoll = damp(j.rootRoll, tgtRootRoll, med, dt);

        j.bodyY = damp(j.bodyY, tgtBodyY, med, dt);
        j.bodyPitch = damp(j.bodyPitch, tgtBodyPitch, med, dt);
        j.bodyYaw = damp(j.bodyYaw, tgtBodyYaw, med, dt);
        j.bodyRoll = damp(j.bodyRoll, tgtBodyRoll, fast, dt);
        j.hindPitch = damp(j.hindPitch, tgtHindPitch, med, dt);
        j.hindRoll = damp(j.hindRoll, tgtHindRoll, 18, dt);
        j.manePitch = damp(j.manePitch, tgtManePitch, med, dt);
        j.maneRoll = damp(j.maneRoll, tgtManeRoll, 18, dt);
        j.maneY = damp(j.maneY, tgtManeY, med, dt);

        j.neckPitch = damp(j.neckPitch, tgtNeckPitch, med, dt);
        j.neckYaw = damp(j.neckYaw, tgtNeckYaw, med, dt);
        j.headPitch = damp(j.headPitch, tgtHeadPitch, fast, dt);
        j.headYaw = damp(j.headYaw, tgtHeadYaw, fast, dt);
        j.headRoll = damp(j.headRoll, tgtHeadRoll, 16, dt);

        j.jawOpen = damp(j.jawOpen, tgtJawOpen, 14, dt);
        j.tongueOut = damp(j.tongueOut, tgtTongueOut, 14, dt);

        j.earLPitch = damp(j.earLPitch, tgtEarLPitch, fast, dt);
        j.earLRoll = damp(j.earLRoll, tgtEarLRoll, fast, dt);
        j.earLYaw = damp(j.earLYaw, tgtEarLYaw, fast, dt);
        j.earRPitch = damp(j.earRPitch, tgtEarRPitch, fast, dt);
        j.earRRoll = damp(j.earRRoll, tgtEarRRoll, fast, dt);
        j.earRYaw = damp(j.earRYaw, tgtEarRYaw, fast, dt);

        j.flY = damp(j.flY, tgtFlY, med, dt);
        j.flZ = damp(j.flZ, tgtFlZ, med, dt);
        j.flRotX = damp(j.flRotX, tgtFlRotX, fast, dt);
        j.flRotZ = damp(j.flRotZ, tgtFlRotZ, med, dt);

        j.frY = damp(j.frY, tgtFrY, med, dt);
        j.frZ = damp(j.frZ, tgtFrZ, med, dt);
        j.frRotX = damp(j.frRotX, tgtFrRotX, fast, dt);
        j.frRotZ = damp(j.frRotZ, tgtFrRotZ, med, dt);

        j.blY = damp(j.blY, tgtBlY, med, dt);
        j.blZ = damp(j.blZ, tgtBlZ, med, dt);
        j.blRotX = damp(j.blRotX, tgtBlRotX, fast, dt);
        j.blRotZ = damp(j.blRotZ, tgtBlRotZ, med, dt);

        j.brY = damp(j.brY, tgtBrY, med, dt);
        j.brZ = damp(j.brZ, tgtBrZ, med, dt);
        j.brRotX = damp(j.brRotX, tgtBrRotX, fast, dt);
        j.brRotZ = damp(j.brRotZ, tgtBrRotZ, med, dt);

        j.tailBasePitch = damp(j.tailBasePitch, tgtTailBasePitch, soft, dt);
        j.tailTipPitch = damp(j.tailTipPitch, tgtTailTipPitch, soft, dt);
        j.happyEyes = damp(j.happyEyes, tgtHappyEyes, 12, dt);
        j.squint = damp(j.squint, tgtSquint, 10, dt);
        j.squashY = damp(j.squashY, tgtSquashY, 14, dt);

        // 9. Collar Tag Pendulum Spring (reacts physically to jumps, shakes & spins!)
        const vertAccel = (j.rootY - this.prevRootY) / Math.max(dt, 0.008);
        const yawVel = (j.rootYaw - this.prevBodyYaw) / Math.max(dt, 0.008);
        this.prevRootY = j.rootY;
        this.prevBodyYaw = j.rootYaw;

        const targetTagX = clamp(-j.bodyPitch * 0.55 - vertAccel * 0.25, -0.75, 0.85);
        const targetTagZ = clamp(-j.maneRoll * 0.85 - yawVel * 0.12, -0.85, 0.85);
        this.collarVelX += (95 * (targetTagX - this.collarAngleX) - 7.5 * this.collarVelX) * dt;
        this.collarAngleX += this.collarVelX * dt;
        this.collarVelZ += (95 * (targetTagZ - this.collarAngleZ) - 7.5 * this.collarVelZ) * dt;
        this.collarAngleZ += this.collarVelZ * dt;

        // 10. Apply to Three.js Rig & Particles
        if (this.mode === 'three' && this.rig) {
            this._applyRigTransforms(dt);
            this._updateParticles(dt);
            this._updateCameraAndLights(dt);
        }
    }

    _applyRigTransforms() {
        const r = this.rig;
        const j = this.j;

        const sxz = 1 / Math.sqrt(clamp(j.squashY, 0.78, 1.25));
        r.root.position.set(0, j.rootY, j.rootZ);
        r.root.rotation.set(0, j.rootYaw, j.rootRoll);
        r.root.scale.set(sxz, j.squashY, sxz);

        r.bodyCore.position.y = j.bodyY;
        r.bodyCore.rotation.set(j.bodyPitch, j.bodyYaw, j.bodyRoll);

        r.hindPivot.rotation.set(j.hindPitch, 0, j.hindRoll);
        r.manePivot.position.y = j.maneY;
        r.manePivot.rotation.set(j.manePitch, 0, j.maneRoll);

        r.collarTagPivot.rotation.set(this.collarAngleX, 0, this.collarAngleZ);

        r.neckPivot.rotation.set(j.neckPitch, j.neckYaw, 0);
        r.headPivot.rotation.set(j.headPitch, j.headYaw, j.headRoll);

        r.jawPivot.rotation.x = clamp(j.jawOpen, 0, 0.75);
        r.tonguePivot.visible = j.tongueOut > 0.05;
        r.tonguePivot.scale.set(1, 1, clamp(j.tongueOut, 0.01, 1.15));
        r.tonguePivot.rotation.x = 0.24 + Math.sin(this.elapsed * 16) * 0.08 * j.tongueOut;

        r.earLPivot.rotation.set(j.earLPitch, j.earLYaw, j.earLRoll);
        r.earRPivot.rotation.set(j.earRPitch, j.earRYaw, j.earRRoll);

        r.legFL.position.set(1.75 * P, j.flY, j.flZ);
        r.legFL.rotation.set(j.flRotX, 0, j.flRotZ);
        r.legFR.position.set(-1.75 * P, j.frY, j.frZ);
        r.legFR.rotation.set(j.frRotX, 0, j.frRotZ);

        r.legBL.position.set(1.55 * P, j.blY, j.blZ);
        r.legBL.rotation.set(j.blRotX, 0, j.blRotZ);
        r.legBR.position.set(-1.55 * P, j.brY, j.brZ);
        r.legBR.rotation.set(j.brRotX, 0, j.brRotZ);

        r.tailBasePivot.rotation.set(j.tailBasePitch, this.tailBaseYaw, 0);
        r.tailTipPivot.rotation.set(j.tailTipPitch, this.tailTipYaw, 0);

        // Eye pupils, eyelids & happy ^ ^ overlays
        const lidClose = clamp(Math.max(1 - this.blink, j.squint, j.happyEyes), 0, 1);
        r.happyEyeMat.opacity = j.happyEyes;
        for (const key of ['left', 'right']) {
            const e = r.eyes[key];
            e.pupilGroup.position.x = e.basePupilX + clamp(this.gazeX, -1, 1) * 0.26 * P;
            e.pupilGroup.position.y = -clamp(this.gazeY, -1, 1) * 0.14 * P;
            const lidScale = Math.max(0.001, lidClose);
            e.upperLid.scale.y = lidScale;
            e.upperLid.position.y = (0.56 - 0.56 * lidScale) * P;
            e.upperLid.visible = lidClose > 0.02;
        }

        // Dynamic grounded contact shadow (compresses when jumping, widens when sitting/sleeping)
        if (this._contactShadow) {
            const hopFactor = clamp(1 - j.rootY * 0.75, 0.35, 1);
            const restSpread = 1 + (this.sitMix * 0.08) + (this.sleepMix * 0.16);
            this._contactShadow.scale.set(hopFactor * restSpread, hopFactor * restSpread, 1);
            this._contactShadow.material.opacity = 0.72 * hopFactor;
            this._contactShadow.position.z = -0.04 + j.rootZ;
        }
    }

    _updateParticles(dt) {
        const t = this.elapsed;
        for (const p of this._particles) {
            if (!p.active) continue;
            p.age += dt;
            if (p.age >= p.life) {
                p.active = false;
                p.sprite.visible = false;
                continue;
            }
            const u = p.age / p.life;
            if (p.kind === 'drop') {
                p.vy -= 2.4 * dt; // Light gravity on shake droplets
            }
            p.sprite.position.x += (p.vx + (p.kind !== 'drop' ? Math.sin(t * 4.5 + p.swayPhase) * 0.12 : 0)) * dt;
            p.sprite.position.y += p.vy * dt;
            p.sprite.position.z += p.vz * dt;

            const fadeIn = smoothstep(0, 0.16, u);
            const fadeOut = 1 - smoothstep(0.62, 1, u);
            const sc = p.baseScale * (0.65 + 0.45 * fadeIn) * (p.kind === 'zzz' ? (0.8 + u * 0.5) : 1);
            p.sprite.scale.set(sc, sc, 1);
            p.sprite.material.opacity = fadeIn * fadeOut * 0.95;
        }
    }

    _updateCameraAndLights(dt) {
        // Smooth camera framing between Idle full-body stage (~240px) & Compact docked bust (~72px)
        const dist = lerp(3.12, 2.28, this.compactMix);
        const targetY = lerp(0.60, 0.74, this.compactMix);
        const targetZ = lerp(0.04, 0.24, this.compactMix);

        const yaw = this.orbitYaw;
        const pitch = this.orbitPitch;
        const cosP = Math.cos(pitch);
        this.camera.position.set(
            Math.sin(yaw) * cosP * dist,
            targetY + Math.sin(pitch) * dist,
            targetZ + Math.cos(yaw) * cosP * dist
        );
        this.camera.lookAt(0, targetY, targetZ);

        // Mood-reactive Observatory rim light
        if (this._rimLight && this._rimColorTarget) {
            const hex = MOOD_RIM_HEX[this.rawMood] || MOOD_RIM_HEX.idle;
            this._rimColorTarget.setHex(hex);
            this._rimLight.color.lerp(this._rimColorTarget, 1 - Math.exp(-4.5 * dt));
            const rimBoost = 1.05 + this.thinkMix * 0.45 + this.listenMix * 0.45 + this.petGlow * 0.35;
            this._rimLight.intensity = damp(this._rimLight.intensity, rimBoost, 5, dt);
        }

        // Subtle cyan floor pulse rings when listening
        for (let i = 0; i < this._listenRings.length; i++) {
            const ring = this._listenRings[i];
            if (this.listenMix > 0.03) {
                const ph = (this.elapsed * 0.85 + i * 0.5) % 1;
                const sc = 0.75 + ph * 1.15;
                ring.visible = true;
                ring.scale.set(sc, sc, 1);
                ring.material.opacity = (1 - ph) * 0.38 * this.listenMix;
            } else {
                ring.visible = false;
            }
        }
    }

    renderFrame() {
        if (this.disposed) return;
        if (this.mode === 'three' && this.renderer && this.scene && this.camera && !this.contextLost) {
            this.renderer.render(this.scene, this.camera);
        } else if (this.mode === 'fallback2d' && this.canvas) {
            const ctx = this.canvas.getContext('2d');
            if (!ctx) return;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const w = this.canvas.width / dpr;
            const h = this.canvas.height / dpr;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            drawFallbackWolf2D(ctx, w, h, this, this.elapsed);
        }
    }

    dispose() {
        this.disposed = true;
        this.stop();
        if (this._resizeObserver) {
            try { this._resizeObserver.disconnect(); } catch (_) {}
            this._resizeObserver = null;
        }
        const c = this.canvas;
        if (c) {
            c.removeEventListener('pointerdown', this._boundPointerDown);
            c.removeEventListener('pointermove', this._boundPointerMove);
            c.removeEventListener('pointerup', this._boundPointerUp);
            c.removeEventListener('pointercancel', this._boundPointerUp);
            c.removeEventListener('pointerenter', this._boundPointerEnter);
            c.removeEventListener('pointerleave', this._boundPointerLeave);
            c.removeEventListener('webglcontextlost', this._boundContextLost);
            c.removeEventListener('webglcontextrestored', this._boundContextRestored);
        }
        for (const item of this.disposables) {
            try { if (item && typeof item.dispose === 'function') item.dispose(); } catch (_) {}
        }
        this.disposables = [];
        if (this.renderer) {
            try { this.renderer.dispose(); } catch (_) {}
            this.renderer = null;
        }
    }
}
