import { playSmbJingle } from './smb-jingles.js';

const BLOCK_SIZE = 16;
const MEGA_BLOCK_SIZE = 26;
const BLOCK_SPACING = 38;
const JUMP_HEIGHT_GAP = 28;
const JUMP_TRIGGER_GAP = 15;

// ── Time-of-Day + Mode Biomes (SMB1 1-1 Day / Dusk / 3-1 Night / 1-4 Castle) ──
export function resolveBiome(mode = 'standard', date = new Date()) {
    if (mode === 'hardcore') {
        return {
            id: 'castle',
            skyTop: '#07080d',
            skyBot: '#11141f',
            hasStars: false,
            hasMoon: false,
            hasClouds: false,
            hasHills: false,
            hasBushes: false,
            isCastle: true,
            brickBase: '#5d6375',
            brickLight: '#9ca3b5',
            brickDark: '#2c303c',
            brickBorder: '#090b10',
            groundTop: '#7b8294',
            groundBase: '#4d5363',
            groundShadow: '#1e212b',
            lavaGlow: '#f97316',
        };
    }
    const hour = typeof date?.getHours === 'function' ? date.getHours() : new Date().getHours();
    if (hour >= 6 && hour < 17) {
        return {
            id: 'day',
            skyTop: '#4c84ec',
            skyBot: '#6ba0ff',
            hasStars: false,
            hasMoon: false,
            hasClouds: true,
            hasHills: true,
            hasBushes: true,
            isCastle: false,
            cloudFill: '#ffffff',
            cloudShade: '#bae6fd',
            cloudBorder: '#1e3a8a',
            hillFill: '#00a800',
            hillDark: '#006800',
            hillBorder: '#052e16',
            bushFill: '#22c55e',
            bushLight: '#86efac',
            bushBorder: '#052e16',
            brickBase: '#c84c0c',
            brickLight: '#fcbc88',
            brickDark: '#7c2d12',
            brickBorder: '#1a0b04',
            groundTop: '#e07038',
            groundBase: '#c84c0c',
            groundShadow: '#4a1804',
        };
    }
    if (hour >= 17 && hour < 20) {
        return {
            id: 'dusk',
            skyTop: '#241b44',
            skyMid: '#8a3c58',
            skyBot: '#e47c48',
            hasStars: true,
            starAlpha: 0.45,
            hasMoon: false,
            hasClouds: true,
            hasHills: true,
            hasBushes: true,
            isCastle: false,
            cloudFill: '#fde2d4',
            cloudShade: '#d88c7c',
            cloudBorder: '#3b1c32',
            hillFill: '#1f6f50',
            hillDark: '#124532',
            hillBorder: '#0a2018',
            bushFill: '#2f855a',
            bushLight: '#68d391',
            bushBorder: '#0d261a',
            brickBase: '#b84418',
            brickLight: '#f4a261',
            brickDark: '#6e2308',
            brickBorder: '#1b0b04',
            groundTop: '#d8682c',
            groundBase: '#b24014',
            groundShadow: '#3c1406',
        };
    }
    return {
        id: 'night',
        skyTop: '#05070e',
        skyBot: '#0b1020',
        hasStars: true,
        starAlpha: 0.85,
        hasMoon: true,
        hasClouds: true,
        hasHills: true,
        hasBushes: true,
        isCastle: false,
        cloudFill: '#4f6d9a',
        cloudShade: '#2b4063',
        cloudBorder: '#0f172a',
        hillFill: '#006868',
        hillDark: '#004242',
        hillBorder: '#021a1a',
        bushFill: '#008c8c',
        bushLight: '#38b2ac',
        bushBorder: '#021f1f',
        brickBase: '#28547e',
        brickLight: '#6ea6d4',
        brickDark: '#15324e',
        brickBorder: '#07111e',
        groundTop: '#4a7ba8',
        groundBase: '#28547e',
        groundShadow: '#0a1626',
    };
}

const PALETTE = {
    'R': '#ff2a2a',
    'r': '#b91c1c',
    'S': '#ffd1a3',
    's': '#e59866',
    'E': '#0f172a',
    'B': '#2563eb',
    'b': '#1d4ed8',
    'Y': '#fde047',
    'H': '#6b3410',
    'h': '#3b1a0b',
    'W': '#ffffff',
    'g': '#94a3b8'
};

const MARIO_SPRITES = {
    run1: [
        ".....rRRRRR.....",
        "....rRRRRWWWR...",
        "....HHHSSESH....",
        "...HSHSSSESSSS..",
        "...HSHHSSSHsSS..",
        "...HHSSSSHHHH...",
        ".....sSSSSSS....",
        "....rRBRRR......",
        "...rRRBRRBRRR...",
        "..rRRRBBBBBRRR..",
        "..WWRBYBBBYBRWW.",
        "..WgBBBBBBBBgW..",
        "..ggBBBBBBBBgg..",
        "....BBB..bbb....",
        "...HHh....HHh...",
        "..hhhh....hhhh.."
    ],
    run2: [
        ".....rRRRRR.....",
        "....rRRRRWWWR...",
        "....HHHSSESH....",
        "...HSHSSSESSSS..",
        "...HSHHSSSHsSS..",
        "...HHSSSSHHHH...",
        ".....sSSSSSS....",
        "...rRRRBRRR.....",
        "..rRRRRBRRBRW...",
        "..WWRRBBBBBRWW..",
        "..Wg.BYBBBYB....",
        ".....BBBBBBBB...",
        "....bBBBBBBBBB..",
        "...bBBB....bbb..",
        "..HHHh......HHh.",
        "..hhhh......hhhh"
    ],
    run3: [
        ".....rRRRRR.....",
        "....rRRRRWWWR...",
        "....HHHSSESH....",
        "...HSHSSSESSSS..",
        "...HSHHSSSHsSS..",
        "...HHSSSSHHHH...",
        ".....sSSSSSS....",
        ".....rRBRRR.....",
        "....rRRBRRBR....",
        "....rRBBBBBRR...",
        "....WWYBBBYWW...",
        "....WgBBBBBWg...",
        ".....bBBBBBB....",
        ".....bBBBBBB....",
        "....HHHh.HHh....",
        "....hhhh.hhhh..."
    ],
    jump: [
        "...........WWW..",
        ".....rRRRRRWWg..",
        "....rRRRRWWWR...",
        "....HHHSSESH....",
        "...HSHSSSESSSS..",
        "...HSHHSSSHsSS..",
        "...HHSSSSHHHH...",
        ".....sSSSSSSR...",
        "...rRRRBRRRRR...",
        "..rRRRRBRRBRR...",
        ".WWgRRBBBBBR....",
        ".gg..BYBBBYB....",
        "....bBBBBBBBBB..",
        "...bBBB....bbbb.",
        "..HHHh......HHh.",
        ".hhhh........hhh"
    ],
    fall: [
        ".....rRRRRR.....",
        "....rRRRRWWWR...",
        "....HHHSSESH....",
        "...HSHSSSESSSS..",
        "...HSHHSSSHsSS..",
        "...HHSSSSHHHH...",
        "..WW.sSSSSSS.WW.",
        ".WWgrRRRBRRRrgWW",
        "..g.rRRBRRBRR.g.",
        "....rRBBBBBRR...",
        ".....BYBBBYB....",
        "....bBBBBBBBB...",
        "...bBBBB..BBBB..",
        "...HHHh....HHHh.",
        "..hhhh......hhhh",
        "................"
    ],
    idle: [
        ".....rRRRRR.....",
        "....rRRRRWWWR...",
        "....HHHSSESH....",
        "...HSHSSSESSSS..",
        "...HSHHSSSHsSS..",
        "...HHSSSSHHHH...",
        ".....sSSSSSS....",
        "....rRRBRRR.....",
        "...rRRRBRRBRR...",
        "...rRRBBBBBRR...",
        "...WWBYBBBYBWW..",
        "...WgBBBBBBBgW..",
        "....bBBBBBBBB...",
        "....bBBB.bBBB...",
        "...HHHh...HHHh..",
        "...hhhh...hhhh.."
    ],
    shrug: [
        ".....rRRRRR.....",
        "....rRRRRWWWR...",
        "....HHHSSESH....",
        "...HSHSSSESSSS..",
        "...HSHHSSSHsSS..",
        "...HHSSSSHHHH...",
        "..WW.sSSSSSS.WW.",
        ".WWgrRRRBRRRrgWW",
        "..g..rRBRRBR..g.",
        "....rRRBBBBBR...",
        ".....BYBBBYB....",
        "....bBBBBBBBB...",
        "....bBBBBBBBB...",
        "....bBBB.bBBB...",
        "...HHHh...HHHh..",
        "...hhhh...hhhh.."
    ],
    sit1: [
        "................",
        "................",
        ".....rRRRRR.....",
        "....rRRRRWWWR...",
        "....HHHSSESH....",
        "...HSHSSSESSSS..",
        "...HSHHSSSHsSS..",
        "...HHSSSSHHHH...",
        ".....sSSSSSS....",
        "....rRRBRRR.....",
        "...rRRRBBBBBR...",
        "...WWBYBBBYBW...",
        "...WgBBBBBBBB...",
        "....bBBBBBBBBHh.",
        "....bbbbBBBBHHhh",
        ".....hhhh..hhhh."
    ],
    sit2: [
        "................",
        "................",
        "................",
        ".....rRRRRR.....",
        "....rRRRRWWWR...",
        "....rRRRRRRRRr..",
        "...HSHsSSsSSSS..",
        "...HSHHSSSHsSS..",
        "...HHSSSSHHHH...",
        "....rRRBRRR.....",
        "...rRRRBBBBBR...",
        "...WWBYBBBYBW...",
        "...WgBBBBBBBB...",
        "....bBBBBBBBBHh.",
        "....bbbbBBBBHHhh",
        ".....hhhh..hhhh."
    ],
    dead: [
        ".....rRRRRR.....",
        "....rRRRRWWWR...",
        "...WHHHSSSSHHW..",
        "..WgHSHSESSSESgW",
        "..WgHSHSSSSSHSgW",
        "...WHHSSSEEHHW..",
        ".....sSSSSSS....",
        "....rRRBRRR.....",
        "...rRRRBRRBRR...",
        "...rRRBBBBBRR...",
        "...WWBYBBBYBWW..",
        "...WgBBBBBBBgW..",
        "....bBBBBBBBB...",
        "....bBBB.bBBB...",
        "...HHHh...HHHh..",
        "...hhhh...hhhh.."
    ]
};

const PRINCESS_PALETTE = {
    'C': '#facc15',
    'G': '#38bdf8',
    'R': '#f43f5e',
    'Y': '#fde047',
    'y': '#eab308',
    'S': '#ffd1a3',
    's': '#e59866',
    'E': '#0f172a',
    'P': '#f472b6',
    'p': '#ec4899',
    'd': '#be185d',
    'W': '#ffffff'
};

const PRINCESS_SPRITES = {
    walk1: [
        "......CRGC......",
        ".....CCCCCC.....",
        "....YYYYYYYY....",
        "...YYySSSSYYy...",
        "...YYSSESSSYY...",
        "...YYSSSSsSYY...",
        "....yYSSSSYy....",
        "....yWWGGWWy....",
        "...yPPPPPPPPy...",
        "..WWPPPGGPPPWW..",
        "..SSpPPPPPPpSS..",
        "....PPPPPPPP....",
        "...PPPPddPPPP...",
        "..PPPPpddpPPPP..",
        "..PPPPPPPPPPPP..",
        ".pPPPPdWWdPPPPp.",
        ".pPPPddWWddPPPp.",
        ".ddddWWWWWWdddd.",
        "..WWWW....WWWW..",
        "................"
    ],
    walk2: [
        "......CRGC......",
        ".....CCCCCC.....",
        "....YYYYYYYY....",
        "...YYySSSSYYy...",
        "...YYSSESSSYY...",
        "...YYSSSSsSYY...",
        "....yYSSSSYy....",
        "....yWWGGWWy....",
        "...yPPPPPPPPy...",
        "..WWPPPGGPPPWW..",
        "..SSpPPPPPPpSS..",
        "....PPPPPPPP....",
        "...PPPPddPPPP...",
        "..PPPPpddpPPPP..",
        "..PPPPPPPPPPPP..",
        ".pPPPPdWWdPPPPp.",
        ".pPPPddWWddPPPp.",
        ".ddddWWWWWWdddd.",
        "...WWWW..WWWW...",
        "................"
    ],
    hop: [
        "......CRGC......",
        ".....CCCCCC.....",
        "....YYYYYYYY....",
        "...YYySSSSYYy...",
        "...YYSSESSSYY...",
        "...YYSSSSsSYY...",
        "..WWyYSSSSYyWW..",
        "..SSyWWGGWWySS..",
        "...yPPPPPPPPy...",
        "....PPPGGPPP....",
        "....pPPPPPPp....",
        "...PPPPPPPPPP...",
        "..PPPPpddpPPPP..",
        "..PPPPPPPPPPPP..",
        ".pPPPPdWWdPPPPp.",
        ".pPPPddWWddPPPp.",
        ".ddddWWWWWWdddd.",
        "..WWWW....WWWW..",
        "................",
        "................"
    ]
};

const HEART_MATRIX = [
    ".RR.RR.",
    "RRRRRRR",
    "RWRRRRR",
    "RRRRRRR",
    ".RRRRR.",
    "..RRR..",
    "...R..."
];

const HEART_PALETTE = {
    'R': '#fb7185',
    'W': '#ffe4e6'
};

const SLEEP_Z_SMALL = [
    "ZZZZZ",
    "...ZK",
    "..ZK.",
    ".ZK..",
    "ZZZZZ"
];

const SLEEP_Z_LARGE = [
    "ZZZZZZ.",
    "zzzzZZK",
    "....ZZK",
    "...ZZK.",
    "..ZZK..",
    ".ZZzzzz",
    "ZZZZZZK"
];

const SLEEP_Z_PALETTE = {
    'Z': '#e2e8f0',
    'z': '#94a3b8',
    'K': '#0f172a'
};

const GOOMBA_PALETTE = {
    'K': '#1e1b4b',
    'M': '#92400e',
    'm': '#78350f',
    'L': '#b45309',
    'S': '#fde68a',
    's': '#f59e0b',
    'W': '#ffffff',
    'F': '#292524'
};

const GOOMBA_SPRITES = {
    walk1: [
        ".....KKKKKK.....",
        "...KKLMMMMMKK...",
        "..KLLMMMMMMMMK..",
        ".KLMMMMMMMMMMMK.",
        ".KMMKKMMMMKKMMK.",
        "KMMMWKKKKKKWMMMK",
        "KMMMWKMMMMKWMMMK",
        "KmmWWWWMMWWWWmmK",
        ".KmmmmMMMMMMMMK.",
        "..KKKKSSSSKKKK..",
        "....KSSSSSSK....",
        "....KSSSSssK....",
        "...FFKssssKFF...",
        "..FFFFKKKKKFF...",
        "..FFFF.....FF...",
        "................"
    ],
    walk2: [
        ".....KKKKKK.....",
        "...KKLMMMMMKK...",
        "..KLLMMMMMMMMK..",
        ".KLMMMMMMMMMMMK.",
        ".KMMKKMMMMKKMMK.",
        "KMMMWKKKKKKWMMMK",
        "KMMMWKMMMMKWMMMK",
        "KmmWWWWMMWWWWmmK",
        ".KmmmmMMMMMMMMK.",
        "..KKKKSSSSKKKK..",
        "....KSSSSSSK....",
        "....KssSSSSK....",
        "...FFKssssKFF...",
        "...FFKKKKKFFFF..",
        "...FF.....FFFF..",
        "................"
    ]
};

const BOSS_PALETTE = {
    'K': '#0f172a',
    'G': '#22c55e',
    'g': '#15803d',
    'S': '#166534',
    'R': '#ef4444',
    'O': '#f97316',
    'Y': '#facc15',
    'y': '#ca8a04',
    'W': '#f8fafc',
    'w': '#cbd5e1',
    'D': '#1e293b',
    'E': '#fef08a'
};

const BOSS_SPRITES = {
    stand1: [
        "........................",
        ".....WW...WW............",
        "....KWwK.KWwKROO........",
        "....KGGKKGGGKRROK.......",
        "...KGGGGGGGKKRRRK.......",
        "..KGGGGWREGGKROKWW......",
        ".KGGGGGGGGGGGKKSWWwK....",
        "KGGKGGGGGGGGKKSSSWWK....",
        "KGGGGWKKWGGKDDSSSKWWwK..",
        ".KKKKGGGGKKWDWSSSKWWwK..",
        "....KGGKKDDWWKSSSKKK....",
        "...KYyGKKGKKKYSSSSKWWwK.",
        "..KYYyGGWWGGKYSSSSSKWWK.",
        "..KYYyGGGGKKKYSSSSSSKK..",
        "..KYYyKKKGGGGKYSSSSSK...",
        "..KYYyYKKGGGGKYSSSSSKWwK",
        "...KYYyYKKKKKKYSSSSSKwK.",
        "...KYYyYYGGGGKYSSSSSK...",
        "....KYYyGGGGGGKYSSSK....",
        "....KGGGKKKKGGKKSSKK....",
        "...KGGGGK..KGGGGKKKK....",
        "...KGGGgK..KGGGGgKKK....",
        "..KWWWGGK..KWWWGGgK.....",
        "..KKKKKKK..KKKKKKKK....."
    ],
    stand2: [
        "........................",
        ".....WW...WW............",
        "....KWwK.KWwKROO........",
        "....KGGKKGGGKRROK.......",
        "...KGGGGGGGKKRRRK.......",
        "..KGGGGWREGGKROKWW......",
        ".KGGGGGGGGGGGKKSWWwK....",
        "KGGKGGGGGGGGKKSSSWWK....",
        "KGGGGWKKWGGKDDSSSKWWwK..",
        ".KKKKGGGGKKWDWSSSKWWwK..",
        "....KGGKKDDWWKSSSKKK....",
        "...KYyGKKGKKKYSSSSKWWwK.",
        "..KYYyGGWWGGKYSSSSSKWWK.",
        "..KYYyGGGGKKKYSSSSSSKK..",
        "..KYYyKKKGGGGKYSSSSSK...",
        "..KYYyYKKGGGGKYSSSSSKWwK",
        "...KYYyYKKKKKKYSSSSSKwK.",
        "...KYYyYYGGGGKYSSSSSK...",
        "....KGGGKKKKGGKKSSKK....",
        "....KGGGGK..KGGGGKKK....",
        "...KGGGGgK...KGGGGKK....",
        "..KWWWGGK....KWWWGGK....",
        "..KKKKKKK....KKKKKKK....",
        "........................"
    ],
    fire: [
        "........................",
        ".....WW...WW............",
        "....KWwK.KWwKROO........",
        "...KGGGKKGGGKRROK.......",
        "..KGGGGGGGGKKRRRK.......",
        ".KGGGGGWREGGKROKWW......",
        "KGGKGGGGGGGGKKSSWWwK....",
        "KGGGGWGGGGGGKKSSSWWK....",
        ".KKKKOOYYGGGKKSSSKWWwK..",
        "...KKOOYYGKKDDSSSKWWwK..",
        "..KGGWWYYKKWDWSSSKKK....",
        ".KGGGGGGKKDDWKSSSSKWWwK.",
        "..KKKKYYyGKKKYSSSSSKWWK.",
        "..KYYyGGGGGGKYSSSSSSKK..",
        "..KYYyKKGGGGKKYSSSSSK...",
        "..KYYyYKKWWGGKYSSSSSKWwK",
        "...KYYyYKKKKKKYSSSSSKwK.",
        "...KYYyYYGGGGKYSSSSSK...",
        "....KYYyGGGGGGKYSSSK....",
        "....KGGGKKKKGGKKSSKK....",
        "...KGGGGK..KGGGGKKKK....",
        "...KGGGgK..KGGGGgKKK....",
        "..KWWWGGK..KWWWGGgK.....",
        "..KKKKKKK..KKKKKKKK....."
    ]
};

const FIRE_SHOT_PALETTE = {
    'K': '#450a0a',
    'R': '#ef4444',
    'O': '#f97316',
    'Y': '#fde047',
    'W': '#fffbeb'
};

const FIRE_SHOT_FRAMES = [
    [
        "...KKKKK........",
        ".KKRRRRRKK..RR..",
        "KROOOOOOORRKRRO.",
        "KROYYYYYYOORROOR",
        "KRYYWWWWYYOORRO.",
        "KRYYWWWWYYOORROR",
        "KROYYYYYYOORRO..",
        "KROOOOOOORRKRR..",
        ".KKRRRRRKK......",
        "...KKKKK........"
    ],
    [
        "...KKKKK........",
        ".KKRRRRRKK...RR.",
        "KROOOOOOORRRKRO.",
        "KROYYYYYYOORRRO.",
        "KRYYWWWWYYOORROR",
        "KRYYWWWWYYOORRO.",
        "KROYYYYYYOORRRO.",
        "KROOOOOOORRRKR..",
        ".KKRRRRRKK...R..",
        "...KKKKK........"
    ]
];

// Authentic SMB1 1-UP Green Mushroom for Fast/Under-Pace solves
const MUSHROOM_PALETTE = {
    'K': '#052e16',
    'P': '#16a34a',
    'p': '#15803d',
    'h': '#4ade80',
    'W': '#ffffff',
    'w': '#dcfce7',
    'C': '#fef3c7',
    'c': '#f59e0b',
    'E': '#0f172a',
    'L': '#ffffff'
};

const MUSHROOM_MATRIX_OPEN = [
    ".....KKKKKK.....",
    "...KKhPPPPPKK...",
    "..KPhWWWWWWPPK..",
    ".KPPWWWWWWWWPPK.",
    ".KPWWWWWWWWWWPK.",
    "KPPWWWWPPWWWWPPK",
    "KPPWWwPPPPwWWPPK",
    "KPPPPPPWWPPPPPPK",
    "KppPPPWWWWPPPppK",
    ".KpppPWWWWPpppK.",
    ".KKKKPPPPPPKKKK.",
    "...KCCCCCCCCK...",
    "..KCCCLCCCLCCK..",
    "..KCCCECCCECCK..",
    "...KccccccccK...",
    "....KKKKKKKK...."
];

const MUSHROOM_MATRIX_BLINK = [
    ".....KKKKKK.....",
    "...KKhPPPPPKK...",
    "..KPhWWWWWWPPK..",
    ".KPPWWWWWWWWPPK.",
    ".KPWWWWWWWWWWPK.",
    "KPPWWWWPPWWWWPPK",
    "KPPWWwPPPPwWWPPK",
    "KPPPPPPWWPPPPPPK",
    "KppPPPWWWWPPPppK",
    ".KpppPWWWWPpppK.",
    ".KKKKPPPPPPKKKK.",
    "...KCCCCCCCCK...",
    "..KCCCCCCCCCCK..",
    "..KCCEECCEECCK..",
    "...KccccccccK...",
    "....KKKKKKKK...."
];

// Authentic SMB1 Super Star sprite
const STAR_MATRIX = [
    "......KK......",
    ".....KYYK.....",
    ".....KYYK.....",
    "....KYYYYK....",
    "KKKKKYYYYKKKKK",
    "KYYYYYYYYYYYYK",
    ".KYYYECCEYYYK.",
    "..KYYECCEYYK..",
    "..KYYYYYYYYK..",
    "..KYYYYYYYYK..",
    ".KYYYYKKYYYYK.",
    ".KYYYK..KYYYK.",
    "KYYKK....KKYYK",
    "KKK........KKK"
];

const STAR_PALETTE_FRAMES = [
    { 'K': '#1e1b4b', 'Y': '#facc15', 'E': '#0f172a', 'C': '#fef9c3' },
    { 'K': '#1e1b4b', 'Y': '#fef08a', 'E': '#0f172a', 'C': '#ffffff' },
    { 'K': '#1e1b4b', 'Y': '#f97316', 'E': '#0f172a', 'C': '#fde047' },
    { 'K': '#1e1b4b', 'Y': '#38bdf8', 'E': '#0f172a', 'C': '#e0f2fe' }
];

const COIN_FRAMES = [
    [
        "...YYYY...",
        "..YYYYYY..",
        ".YYWWWWYY.",
        ".YYWddWYY.",
        ".YYWddWYY.",
        ".YYWddWYY.",
        ".YYWddWYY.",
        ".YYWddWYY.",
        ".YYWddWYY.",
        ".YYWddWYY.",
        ".YYWddWYY.",
        ".YYddddYY.",
        "..YYYYYY..",
        "...dddd..."
    ],
    [
        "...YYYY...",
        "..YYYYYY..",
        "..YYWWYY..",
        "..YYWdYY..",
        "..YYWdYY..",
        "..YYWdYY..",
        "..YYWdYY..",
        "..YYWdYY..",
        "..YYWdYY..",
        "..YYWdYY..",
        "..YYWdYY..",
        "..YYddYY..",
        "..YYYYYY..",
        "...dddd..."
    ],
    [
        "....YY....",
        "....YY....",
        "....WW....",
        "....WY....",
        "....WY....",
        "....WY....",
        "....WY....",
        "....WY....",
        "....WY....",
        "....WY....",
        "....WY....",
        "....Yd....",
        "....YY....",
        "....dd...."
    ],
    [
        "...YYYY...",
        "..YYYYYY..",
        "..YYYYYY..",
        "..YYdWYY..",
        "..YYdWYY..",
        "..YYdWYY..",
        "..YYdWYY..",
        "..YYdWYY..",
        "..YYdWYY..",
        "..YYdWYY..",
        "..YYdWYY..",
        "..YYddYY..",
        "..YYYYYY..",
        "...dddd..."
    ]
];

const COIN_PALETTE = {
    'Y': '#facc15',
    'W': '#fef9c3',
    'd': '#ca8a04'
};

const QUESTION_MARK_PIXELS = [
    "................",
    "................",
    "................",
    ".....WWWWWW.....",
    "....WWddddWW....",
    "....WWd..WWd....",
    "........WWWd....",
    ".......WWWd.....",
    ".......WWd......",
    "........dd......",
    ".......WW.......",
    ".......WWd......",
    "........dd......",
    "................",
    "................",
    "................"
];

// Authentic SMB1 Empty Used Block (warm bronze/brown steel) + outcome-preserving color metadata
const USED_BLOCK_THEME = {
    base: '#9c4a00',
    light: '#d97724',
    dark: '#582800',
    border: '#120802',
    rivet: '#1e1005'
};

const BLOCK_THEMES = {
    MYSTERY: {
        base: '#e79c21',
        pulseBase: ['#f8b800', '#e79c21', '#c86c10', '#e79c21'],
        light: '#fef08a',
        dark: '#92400e',
        border: '#180d04',
        rivet: '#3b1c06',
        glow: 'rgba(248, 184, 0, 0.25)',
        lightHex: '#f8b800',
        rgb: [248, 184, 0]
    },
    green: {
        base: '#9c4a00',
        light: '#d97724',
        dark: '#582800',
        border: '#120802',
        rivet: '#1e1005',
        innerSymbol: '#34d399',
        glow: 'rgba(16, 185, 129, 0.35)',
        lightHex: '#34d399',
        rgb: [52, 211, 153]
    },
    purple: {
        base: '#9c4a00',
        light: '#d97724',
        dark: '#582800',
        border: '#120802',
        rivet: '#1e1005',
        innerSymbol: '#c084fc',
        glow: 'rgba(168, 85, 247, 0.35)',
        lightHex: '#c084fc',
        rgb: [192, 132, 252]
    },
    red: {
        base: '#c84c0c',
        light: '#fcbc88',
        dark: '#7c2d12',
        border: '#1a0b04',
        rivet: '#4a1804',
        innerSymbol: '#fb7185',
        glow: 'rgba(244, 63, 94, 0.40)',
        lightHex: '#fb7185',
        rgb: [251, 113, 133]
    },
    grey: {
        base: '#64748b',
        light: '#cbd5e1',
        dark: '#334155',
        border: '#0f172a',
        rivet: '#1e293b',
        innerSymbol: '#e2e8f0',
        glow: 'rgba(148, 163, 184, 0.25)',
        lightHex: '#94a3b8',
        rgb: [148, 163, 184]
    }
};

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function formatEloDelta(delta) {
    const d = Math.round(Number(delta));
    if (!Number.isFinite(d)) return null;
    if (d > 0) return '+' + d;
    if (d < 0) return '\u2212' + Math.abs(d);
    return '\u00b10';
}

function eloDeltaColor(delta) {
    const d = Math.round(Number(delta));
    if (d > 0) return '#34d399';
    if (d < 0) return '#fb7185';
    return '#fbbf24';
}

function summarizeItems(items) {
    let green = 0;
    let purple = 0;
    let red = 0;
    let skipped = 0;
    let netElo = 0;
    let hasElo = false;
    for (const item of items) {
        if (item.outcome === 'green') green++;
        else if (item.outcome === 'purple') purple++;
        else if (item.outcome === 'red') red++;
        else if (item.outcome === 'grey') skipped++;
        if (item.outcome !== 'grey' && typeof item.eloDelta === 'number' && Number.isFinite(item.eloDelta)) {
            netElo += Math.round(item.eloDelta);
            hasElo = true;
        }
    }
    const total = green + purple + red;
    const correct = green + purple;
    return {
        total,
        green,
        purple,
        red,
        skipped,
        correct,
        accuracyPct: total ? Math.round((correct / total) * 100) : 0,
        netElo,
        hasElo
    };
}

export function resolveSessionVerdict(summary = {}) {
    const total = Number(summary.total) || 0;
    const skipped = Number(summary.skipped) || 0;
    if (total === 0 && skipped > 0) {
        return {
            megaOutcome: 'grey',
            hasVictory: false,
            castleMood: 'neutral',
            flagColor: 'grey',
            popText: 'SKIP',
            popColor: '#94a3b8'
        };
    }
    if (summary.hasElo) {
        const net = Math.round(Number(summary.netElo) || 0);
        const castleMood = net > 0 ? 'positive' : net < 0 ? 'negative' : 'neutral';
        return {
            megaOutcome: net >= 0 ? 'green' : 'red',
            hasVictory: net > 0,
            castleMood,
            flagColor: net > 0 ? 'green' : net < 0 ? 'red' : 'yellow',
            popText: formatEloDelta(net),
            popColor: eloDeltaColor(net)
        };
    }
    const netScore = (Number(summary.correct) || 0) - (Number(summary.red) || 0);
    const castleMood = netScore > 0 ? 'positive' : netScore < 0 ? 'negative' : 'neutral';
    return {
        megaOutcome: netScore >= 0 ? 'green' : 'red',
        hasVictory: netScore > 0,
        castleMood,
        flagColor: netScore > 0 ? 'green' : netScore < 0 ? 'red' : (total > 0 ? 'yellow' : 'grey'),
        popText: total > 0 ? formatEloDelta(netScore) : 'SKIP',
        popColor: eloDeltaColor(netScore)
    };
}

export function classify({ correct, secs, targetSecs } = {}) {
    if (!correct) return 'red';
    const s = Number(secs);
    const target = Number(targetSecs);
    const fast = Number.isFinite(s) && Number.isFinite(target) && s > 0 && target > 0 && s < target;
    return fast ? 'purple' : 'green';
}

const COMBO_SCALE = [0, 2, 4, 5, 7, 9, 11, 12];
const MEGA_ANTICIPATION_BASE_MS = 180;
const MEGA_ANTICIPATION_PER_COMBO_MS = 6;
const MEGA_SHAKE_PX = 2.5;
const MARIO_HIT_W = 16;
const DEATH_FREEZE_TICKS = 14;
const DEATH_FINISH_TICKS = 110;

export function comboSemitones(step) {
    const s = Math.max(0, Math.floor(Number(step) || 0));
    return COMBO_SCALE[Math.min(s, COMBO_SCALE.length - 1)];
}

export function comboRatio(step) {
    return Math.pow(2, comboSemitones(step) / 12);
}

export function megaAnticipationMs(combo) {
    return MEGA_ANTICIPATION_BASE_MS + Math.min(Math.max(0, combo | 0), 8) * MEGA_ANTICIPATION_PER_COMBO_MS;
}

function effectsOn() {
    if (typeof window === 'undefined') return true;
    if (window.FX && typeof window.FX.wantEffects === 'function') {
        return !!window.FX.wantEffects();
    }
    return true;
}

function itemKey(q) {
    return q.id != null ? 'id:' + q.id : q;
}

export const SessionRecap = {
    _items: [],
    _byKey: new Map(),

    reset() {
        this._items = [];
        this._byKey = new Map();
    },

    record(q, result) {
        if (!q || !result) return false;
        const key = itemKey(q);
        const secs = Number(result.secs);
        const targetSecs = Number(result.targetSecs);
        const rawElo = result.eloDelta !== undefined && result.eloDelta !== null ? Number(result.eloDelta) : NaN;
        const eloDelta = Number.isFinite(rawElo) ? Math.round(rawElo) : null;
        const mode = typeof result.mode === 'string' && result.mode ? result.mode : 'standard';
        const existing = this._byKey.get(key);
        if (existing) {
            if (existing.outcome !== 'grey') return false;
            existing.outcome = classify(result);
            existing.secs = Number.isFinite(secs) ? secs : 0;
            existing.targetSecs = Number.isFinite(targetSecs) ? targetSecs : 0;
            if (eloDelta !== null) existing.eloDelta = eloDelta;
            existing.mode = mode;
            return true;
        }
        const entry = {
            outcome: classify(result),
            secs: Number.isFinite(secs) ? secs : 0,
            targetSecs: Number.isFinite(targetSecs) ? targetSecs : 0,
            eloDelta,
            mode
        };
        this._byKey.set(key, entry);
        this._items.push(entry);
        return true;
    },

    recordSkip(q, options = {}) {
        if (!q) return false;
        const key = itemKey(q);
        if (this._byKey.has(key)) return false;
        const mode = options && typeof options.mode === 'string' && options.mode ? options.mode : 'standard';
        const entry = {
            outcome: 'grey',
            secs: 0,
            targetSecs: 0,
            eloDelta: null,
            mode
        };
        this._byKey.set(key, entry);
        this._items.push(entry);
        return true;
    },

    updateRecord(q, result) {
        if (!q || !result) return false;
        const key = itemKey(q);
        const existing = this._byKey.get(key);
        if (!existing) return this.record(q, result);
        existing.outcome = classify(result);
        if (Number.isFinite(Number(result.secs))) existing.secs = Number(result.secs);
        if (Number.isFinite(Number(result.targetSecs))) existing.targetSecs = Number(result.targetSecs);
        if (result.eloDelta !== undefined && result.eloDelta !== null && Number.isFinite(Number(result.eloDelta))) {
            existing.eloDelta = Math.round(Number(result.eloDelta));
        }
        if (typeof result.mode === 'string' && result.mode) existing.mode = result.mode;
        return true;
    },

    noteElo(q, delta) {
        if (!q) return false;
        const num = Number(delta);
        if (!Number.isFinite(num)) return false;
        const key = itemKey(q);
        const existing = this._byKey.get(key);
        if (!existing || existing.outcome === 'grey') return false;
        existing.eloDelta = Math.round(num);
        return true;
    },

    summarize() {
        return summarizeItems(this._items);
    },

    hasResults() {
        return this._items.length > 0;
    },

    setContextProvider(fn) {
        this._contextProvider = typeof fn === 'function' ? fn : null;
    },

    play(options = {}) {
        const items = this._items.slice();
        this.reset();
        let ctxOpts = null;
        if (typeof this._contextProvider === 'function') {
            const provider = this._contextProvider;
            this._contextProvider = null;
            try { ctxOpts = provider(options, items); } catch (_) {}
        }
        if (!items.length) return null;
        if (typeof document === 'undefined' || !document.body) return null;
        if (activeScene) {
            activeScene.destroy();
            activeScene = null;
        }
        const merged = ctxOpts ? Object.assign({}, ctxOpts, options) : options;
        const derivedMode = merged.mode || (items.some((i) => i && i.mode === 'hardcore') ? 'hardcore' : 'standard');
        const sceneOptions = Object.assign({ mode: derivedMode }, merged);
        try {
            if (typeof window !== 'undefined' && window.Metro && typeof window.Metro.pauseForInterruption === 'function') {
                window.Metro.pauseForInterruption();
            }
        } catch (_) {}
        return new Promise((resolve) => {
            const finishRecap = () => {
                try {
                    const pApi = typeof window !== 'undefined' ? window.POMO_API : null;
                    const sess = pApi && typeof pApi.getLockinSession === 'function' ? pApi.getLockinSession() : null;
                    if (!sess || sess.phase !== 'BREAK') {
                        if (typeof window !== 'undefined' && window.Metro && typeof window.Metro.resumeAfterInterruption === 'function') {
                            window.Metro.resumeAfterInterruption();
                        }
                    }
                } catch (_) {}
                resolve();
            };
            let scene = null;
            try {
                scene = new MarioRecapScene(items, finishRecap, sceneOptions);
                activeScene = scene;
                scene.mount();
            } catch (err) {
                console.error('Mario recap failed:', err);
                if (scene) {
                    try { scene.destroy(); } catch (_) {}
                }
                activeScene = null;
                finishRecap();
            }
        });
    }
};

let activeScene = null;

function wantMarioSound() {
    if (typeof window === 'undefined') return false;
    if (window.FX && typeof window.FX.wantMarioSound === 'function') {
        return !!window.FX.wantMarioSound();
    }
    try {
        const raw = window.localStorage && window.localStorage.getItem('jeemax_fx_prefs');
        if (raw) {
            const parsed = JSON.parse(raw);
            if (typeof parsed.marioSound === 'boolean') return parsed.marioSound;
        }
    } catch (_) {}
    return true;
}

class RetroSoundEngine {
    constructor() {
        this._jingle = null;
    }

    getCtx() {
        if (!wantMarioSound()) return null;
        try {
            if (window.FX && typeof window.FX.ctx === 'function') {
                return window.FX.ctx();
            }
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return null;
            if (!window.__jmaxSharedAudio) {
                window.__jmaxSharedAudio = new AudioCtx();
            }
            if (window.__jmaxSharedAudio.state === 'suspended') {
                window.__jmaxSharedAudio.resume().catch(() => {});
            }
            return window.__jmaxSharedAudio;
        } catch (_) {
            return null;
        }
    }

    vol() {
        if (typeof window !== 'undefined' && window.FX && typeof window.FX.vol === 'function') {
            return window.FX.vol();
        }
        return 0.7;
    }

    playPipe() {
        const ctx = this.getCtx();
        if (!ctx) return;
        const v = this.vol();
        if (v <= 0) return;
        try {
            const now = ctx.currentTime;
            [293.66, 392.0, 523.25].forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'square';
                const start = now + idx * 0.045;
                osc.frequency.setValueAtTime(freq, start);
                gain.gain.setValueAtTime(0.045 * v, start);
                gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.004 * v), start + 0.044);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(start);
                osc.stop(start + 0.046);
            });
        } catch (_) {}
    }

    playJump() {
        const ctx = this.getCtx();
        if (!ctx) return;
        const v = this.vol();
        if (v <= 0) return;
        try {
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'square';
            osc.frequency.setValueAtTime(155, now);
            osc.frequency.exponentialRampToValueAtTime(620, now + 0.15);
            gain.gain.setValueAtTime(0.07 * v, now);
            gain.gain.linearRampToValueAtTime(0.008 * v, now + 0.16);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.16);
        } catch (_) {}
    }

    playBump(ratio = 1) {
        const ctx = this.getCtx();
        if (!ctx) return;
        const v = this.vol();
        if (v <= 0) return;
        try {
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(165 * ratio, now);
            osc.frequency.exponentialRampToValueAtTime(48 * ratio, now + 0.095);
            gain.gain.setValueAtTime(0.18 * v, now);
            gain.gain.linearRampToValueAtTime(0.01 * v, now + 0.095);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.095);
        } catch (_) {}
    }

    playBrickBreak() {
        const ctx = this.getCtx();
        if (!ctx) return;
        const v = this.vol();
        if (v <= 0) return;
        try {
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(210, now);
            osc.frequency.exponentialRampToValueAtTime(52, now + 0.16);
            gain.gain.setValueAtTime(0.11 * v, now);
            gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.006 * v), now + 0.16);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.17);
        } catch (_) {}
    }

    playCoin(pitchStep = 0, ratio = 1, delaySec = 0) {
        const ctx = this.getCtx();
        if (!ctx) return;
        const v = this.vol();
        if (v <= 0) return;
        try {
            const now = ctx.currentTime + delaySec;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'square';
            const multiplier = Math.pow(1.12, pitchStep) * ratio;
            osc.frequency.setValueAtTime(987.77 * multiplier, now);
            osc.frequency.setValueAtTime(1318.51 * multiplier, now + 0.07);
            gain.gain.setValueAtTime(0.085 * v, now);
            gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.008 * v), now + 0.35);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.35);
        } catch (_) {}
    }

    playMushroom(ratio = 1) {
        const ctx = this.getCtx();
        if (!ctx) return;
        const v = this.vol();
        if (v <= 0) return;
        try {
            const now = ctx.currentTime;
            const notes = [330, 392, 659, 523, 587, 784, 659, 880];
            notes.forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'square';
                const start = now + idx * 0.042;
                osc.frequency.setValueAtTime(freq * ratio, start);
                gain.gain.setValueAtTime(0.065 * v, start);
                gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.008 * v), start + 0.04);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(start);
                osc.stop(start + 0.041);
            });
        } catch (_) {}
    }

    playRedNova() {
        this.playBrickBreak();
    }

    playNothing() {
        const ctx = this.getCtx();
        if (!ctx) return;
        const v = this.vol();
        if (v <= 0) return;
        try {
            const now = ctx.currentTime;
            const thud = ctx.createOscillator();
            const thudGain = ctx.createGain();
            thud.type = 'triangle';
            thud.frequency.setValueAtTime(145, now);
            thud.frequency.exponentialRampToValueAtTime(48, now + 0.085);
            thudGain.gain.setValueAtTime(0.08 * v, now);
            thudGain.gain.linearRampToValueAtTime(0.006 * v, now + 0.085);
            thud.connect(thudGain);
            thudGain.connect(ctx.destination);
            thud.start(now);
            thud.stop(now + 0.085);

            const notes = [330, 247];
            notes.forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'triangle';
                const start = now + 0.03 + idx * 0.06;
                osc.frequency.setValueAtTime(freq, start);
                gain.gain.setValueAtTime(0.055 * v, start);
                gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.006 * v), start + 0.058);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(start);
                osc.stop(start + 0.06);
            });
        } catch (_) {}
    }

    playMerge() {
        const ctx = this.getCtx();
        if (!ctx) return;
        const v = this.vol();
        if (v <= 0) return;
        try {
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(220, now);
            osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.28);
            gain.gain.setValueAtTime(0.07 * v, now);
            gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.008 * v), now + 0.30);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.30);
        } catch (_) {}
    }

    playMegaHit(outcome, comboStep = 0, coinCount = 2) {
        const ratio = comboRatio(comboStep);
        this.playBump(ratio);
        if (outcome === 'green') {
            const count = Math.max(2, coinCount | 0);
            for (let i = 0; i < count; i++) {
                this.playCoin(i, ratio, i * 0.058);
            }
            if (comboStep >= 3) {
                this.playCoin(0, ratio * 2, count * 0.058 + 0.03);
            }
        } else if (outcome === 'red') {
            this.playRedNova();
        } else {
            this.playNothing();
        }
    }

    stopJingle() {
        this._jingleEndAt = 0;
        if (this._jingle) {
            try { this._jingle.stop(); } catch (_) {}
            this._jingle = null;
        }
    }

    _playJingle(id) {
        const ctx = this.getCtx();
        if (!ctx) return;
        const v = this.vol();
        if (v <= 0) return;
        this.stopJingle();
        try {
            this._jingle = playSmbJingle(ctx, id, v);
            const dur = this._jingle && Number.isFinite(this._jingle.duration) ? this._jingle.duration : 0;
            this._jingleEndAt = dur > 0 ? (performance.now() + dur * 1000) : 0;
            if (typeof window !== 'undefined' && window.HeartbeatAudio && typeof window.HeartbeatAudio.duck === 'function') {
                window.HeartbeatAudio.duck(Math.min(3.0, Math.max(1.2, dur + 0.4)), 0.14);
            }
        } catch (_) {}
    }

    playWin(mode = 'standard') {
        this._playJingle(mode === 'hardcore' ? 'castle' : 'win');
    }

    playLoss(mode = 'standard') {
        this._playJingle(mode === 'hardcore' ? 'gameover' : 'death');
    }

    playBossFire() {
        const ctx = this.getCtx();
        if (!ctx) return;
        const v = this.vol();
        if (v <= 0) return;
        try {
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const sub = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sawtooth';
            sub.type = 'square';
            osc.frequency.setValueAtTime(420, now);
            osc.frequency.exponentialRampToValueAtTime(92, now + 0.19);
            sub.frequency.setValueAtTime(210, now);
            sub.frequency.exponentialRampToValueAtTime(54, now + 0.19);
            gain.gain.setValueAtTime(0.10 * v, now);
            gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.008 * v), now + 0.19);
            osc.connect(gain);
            sub.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            sub.start(now);
            osc.stop(now + 0.195);
            sub.stop(now + 0.195);
        } catch (_) {}
    }
}

class MarioRecapScene {
    constructor(items, resolve, options = {}) {
        this.items = items;
        this.resolve = resolve;
        this.parchment = options.tone === 'parchment';
        this.bounty = options.bounty || null;
        this.mock = options.mock || null;
        this.extras = options.extras || null;
        this.nonBlocking = options.nonBlocking !== false;
        this.sessionMode = (options.mode === 'hardcore' || this.bounty) ? 'hardcore' : 'standard';
        const isHardcore = this.sessionMode === 'hardcore';
        this.biome = resolveBiome(this.sessionMode, options.now ? new Date(options.now) : new Date());
        this.summary = summarizeItems(items);
        this.verdict = resolveSessionVerdict(this.summary);
        if (this.bounty) {
            const won = !!this.bounty.won;
            this.verdict = Object.assign({}, this.verdict, {
                hasVictory: won,
                castleMood: won ? 'positive' : 'negative',
                flagColor: won ? 'green' : 'red',
                megaOutcome: won ? 'green' : 'red',
                popText: won
                    ? (this.verdict.popText && this.verdict.popText !== '±0' ? this.verdict.popText : 'BOUNTY')
                    : (this.verdict.popText && this.verdict.popText !== '±0' ? this.verdict.popText : 'COOKED'),
                popColor: won ? '#34d399' : '#fb7185',
            });
        }
        this.destroyed = false;
        this.overlay = null;
        this.stageEl = null;
        this.closeBtn = null;
        this.canvas = null;
        this.ctx = null;
        this.extrasEl = null;
        this._hoverPaused = false;
        this._focusPaused = false;
        this.width = 640;
        this.height = 188;
        this.dpr = 1;
        this.pixel = 2;
        this.floorY = 160;
        this.raf = 0;
        this.finishTimer = 0;
        this.pillWidthTimer = 0;
        this.autoFadeTimer = 0;
        this.autoFadeStartedAt = 0;
        this.autoFadeRemaining = 0;
        this.lastTime = 0;
        this.createdThrough = -1;
        this.reducedMotion = false;
        this.sfx = new RetroSoundEngine();

        const lastBlockX = Math.max(0, items.length - 1) * BLOCK_SPACING;
        const megaX = lastBlockX + 44;
        const flagpoleX = megaX + 46;
        const castleX = flagpoleX + 26;
        const hardcoreMeetX = this.verdict.castleMood === 'positive'
            ? castleX + 6
            : (this.verdict.castleMood === 'negative' ? castleX - 24 : castleX + 4);

        this.startPipeX = -38;
        this.flagpole = {
            x: flagpoleX,
            height: 54,
            pennantDrop: 0,
            targetDrop: this.verdict.castleMood === 'positive'
                ? clamp(1 - (this.summary.accuracyPct || 50) / 100, 0.08, 0.72)
                : 0.55,
            triggered: false,
        };

        this.run = {
            speed: clamp(items.length / 8, 1, 2.8),
            globalTick: 0,
            cameraX: 0,
            hitStopFrames: 0,
            shakeX: 0,
            shakeY: 0,
            shakeIntensity: 0,
            counts: { total: 0, green: 0, purple: 0, red: 0, skipped: 0 },
            combo: 0,
            comboMax: 0,
            anticipationMs: 0,
            finished: false,
            summaryShown: false
        };

        this.intro = {
            active: true,
            phase: 'PIPE_RISE', // 'PIPE_RISE' | 'PIPE_HOP' | 'DONE'
            timer: 0,
            irisDuration: 13,
            riseDuration: 14,
            pipePlayed: false,
        };

        this.mario = {
            x: this.startPipeX,
            y: 12,
            vx: 1.48,
            vy: 0,
            facing: 1,
            state: 'PIPE_EMERGE',
            pose: 'idle',
            idleTimer: 0,
            zSpawnTimer: 0,
            zCount: 0,
            animTimer: 0,
            animFrame: 0,
            targetBlockIndex: 0,
            hasHitCurrentBlock: false,
            scaleX: 1,
            scaleY: 1,
            trailTimer: 0,
            starTimer: 0,
        };

        this.death = null;

        this.finale = {
            phase: 'NONE', // 'NONE' | 'MERGE' | 'MEGA_RUN' | 'MEGA_JUMP' | 'CASTLE_APPROACH' | 'BOSS_WINDUP' | 'BOSS_FIRE' | 'CASTLE_MEET' | 'DONE'
            timer: 0,
            mergeDuration: 22,
            mergeFragments: [],
            marioMeetX: isHardcore ? hardcoreMeetX : castleX - 13
        };

        this.megaBlock = {
            x: megaX,
            baseY: -JUMP_HEIGHT_GAP - MEGA_BLOCK_SIZE,
            size: MEGA_BLOCK_SIZE,
            bumpOffset: 0,
            bumpVelocity: 0,
            scaleX: 1,
            scaleY: 1,
            status: this.verdict.megaOutcome,
            hit: false,
            visible: false,
            glowIntensity: 0.35
        };

        this.castle = {
            x: castleX,
            variant: isHardcore ? 'big' : 'small',
            width: isHardcore ? 76 : 44,
            height: isHardcore ? 62 : 44,
            smokeX: isHardcore ? 59 : 31,
            smokeY: isHardcore ? -52 : -45,
            doorGlow: 0,
            flagRaise: 0.45,
            flagSettled: false,
            flagColor: 'yellow',
            flagWaveTimer: 0,
            smokeTimer: 0
        };

        this.princess = {
            x: isHardcore ? castleX + 30 : castleX + 14,
            targetX: isHardcore ? castleX + 26 : castleX + 2,
            y: 0,
            vy: 0,
            visible: false,
            alpha: 0,
            animTimer: 0,
            scaleX: 1,
            scaleY: 1
        };

        this.goomba = {
            x: castleX + 14,
            targetX: castleX + 3,
            y: 0,
            vy: 0,
            visible: false,
            alpha: 0,
            animTimer: 0,
            scaleX: 1,
            scaleY: 1
        };

        this.boss = {
            x: castleX + 26,
            targetX: castleX + 14,
            y: 0,
            vy: 0,
            visible: false,
            alpha: 0,
            pose: 'stand1',
            animTimer: 0,
            scaleX: 1,
            scaleY: 1
        };

        this.fireShot = null;
        this.fireworkTimers = [];

        this.blocks = [];
        this.coins = [];
        this.mushrooms = [];
        this.stars = [];
        this.brickDebris = [];
        this.particles = [];
        this.hearts = [];
        this.sleepZs = [];
        this.smokePuffs = [];
        this.floatingTexts = [];
        this.eloPops = [];
        this.popHistory = [];
        this.comboPitches = [];
        this.poseHistory = [];
        this.shockwaves = [];
        this.impactFlashes = [];
        this.marioTrails = [];

        this.onFrame = this.onFrame.bind(this);
        this.onClick = this.onClick.bind(this);
        this.onKeyDown = this.onKeyDown.bind(this);
        this.onResize = this.onResize.bind(this);
        this.onVisibility = this.onVisibility.bind(this);
        this.onPillEnter = this.onPillEnter.bind(this);
        this.onPillLeave = this.onPillLeave.bind(this);
        this.onPillFocusIn = this.onPillFocusIn.bind(this);
        this.onPillFocusOut = this.onPillFocusOut.bind(this);
    }

    mount() {
        this.buildDom();
        if (this.parchment) this.overlay.classList.add('is-parchment');
        if (this.nonBlocking) this.overlay.classList.add('is-nonblocking');
        document.body.appendChild(this.overlay);
        try {
            if (wantMarioSound() && typeof window !== 'undefined' && window.HeartbeatAudio && typeof window.HeartbeatAudio.setRecapDuck === 'function') {
                window.HeartbeatAudio.setRecapDuck(true);
            }
        } catch (_) {}
        this.resize();
        this.overlay.addEventListener('click', this.onClick);
        if (this.closeBtn) {
            this.closeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.dismiss();
            });
        }
        if (this.pillEl) {
            this.pillEl.addEventListener('mouseenter', this.onPillEnter);
            this.pillEl.addEventListener('mouseleave', this.onPillLeave);
            this.pillEl.addEventListener('focusin', this.onPillFocusIn);
            this.pillEl.addEventListener('focusout', this.onPillFocusOut);
        }
        window.addEventListener('keydown', this.onKeyDown, true);
        window.addEventListener('resize', this.onResize);
        document.addEventListener('visibilitychange', this.onVisibility);

        this.reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        if (this.reducedMotion) {
            this.intro.active = false;
            this.fillCountsAndBlocks();
            this.updateHud();
            this.drawStatic();
            this.showSummary();
            return;
        }

        this.ensureBlocksExist();
        this.mario.x = this.startPipeX;
        this.mario.y = 12;
        this.mario.state = 'PIPE_EMERGE';
        this.run.cameraX = 8;
        this.render();
        this.lastTime = performance.now();
        this.raf = requestAnimationFrame(this.onFrame);
    }

    buildDom() {
        const el = document.createElement('div');
        el.id = 'mario-recap';
        el.innerHTML = `
            <div class="mr-stage" id="mario-recap-stage">
                <canvas id="mario-recap-canvas" aria-hidden="true"></canvas>
                <button type="button" class="mr-close" id="mario-recap-close" aria-label="Close recap">×</button>
            </div>
            <div class="mr-pill" id="mario-recap-pill" role="status" aria-live="polite" aria-atomic="true">
                <span class="mr-pill-run" id="mario-recap-run">
                    <span class="mr-count is-green"><i></i><b id="mario-recap-count-green">0</b></span>
                    <span class="mr-count is-purple"><i></i><b id="mario-recap-count-purple">0</b></span>
                    <span class="mr-count is-red"><i></i><b id="mario-recap-count-red">0</b></span>
                    <span class="mr-count is-grey" id="mario-recap-wrap-grey" hidden><i></i><b id="mario-recap-count-grey">0</b></span>
                </span>
                <span class="mr-pill-summary" id="mario-recap-summary" hidden></span>
                <div class="mr-pill-extras" id="mario-recap-extras" hidden></div>
            </div>
        `;
        this.overlay = el;
        this.stageEl = el.querySelector('#mario-recap-stage');
        this.closeBtn = el.querySelector('#mario-recap-close');
        this.canvas = el.querySelector('#mario-recap-canvas');
        this.ctx = this.canvas.getContext('2d');
        if (!this.ctx) throw new Error('Canvas 2D is unavailable');
        this.pillEl = el.querySelector('#mario-recap-pill');
        this.runEl = el.querySelector('#mario-recap-run');
        this.summaryEl = el.querySelector('#mario-recap-summary');
        this.extrasEl = el.querySelector('#mario-recap-extras');
        this.hudGreen = el.querySelector('#mario-recap-count-green');
        this.hudPurple = el.querySelector('#mario-recap-count-purple');
        this.hudRed = el.querySelector('#mario-recap-count-red');
        this.hudGreyWrap = el.querySelector('#mario-recap-wrap-grey');
        this.hudGrey = el.querySelector('#mario-recap-count-grey');
        if (this.hudGreyWrap) this.hudGreyWrap.hidden = !(this.summary.skipped > 0);
        el.dataset.biome = this.biome.id;
        el.dataset.castleFlag = this.castle.flagColor;
        el.dataset.castleSize = this.castle.variant;
        el.dataset.sessionMode = this.sessionMode;
    }

    resize() {
        if (!this.ctx) return;
        const rect = this.stageEl ? this.stageEl.getBoundingClientRect() : null;
        const vw = Math.max(1, Math.floor(window.innerWidth || 640));
        const fallbackW = Math.min(640, Math.max(260, vw - 24));
        const fallbackH = vw <= 520 ? 164 : 188;
        this.width = rect && rect.width > 16 ? Math.floor(rect.width) : fallbackW;
        this.height = rect && rect.height > 16 ? Math.floor(rect.height) : fallbackH;
        this.dpr = clamp(window.devicePixelRatio || 1, 1, 2);
        this.canvas.width = Math.floor(this.width * this.dpr);
        this.canvas.height = Math.floor(this.height * this.dpr);
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.pixel = 2;
        this.floorY = this.height - 13 * this.pixel;
        this.overlay.style.setProperty('--mr-floor-y', this.floorY + 'px');
        if (this.reducedMotion) this.drawStatic();
    }

    onResize() {
        this.resize();
    }

    _pauseAutoFade() {
        if (this.autoFadeTimer) {
            this.autoFadeRemaining = Math.max(0, this.autoFadeRemaining - (performance.now() - this.autoFadeStartedAt));
            clearTimeout(this.autoFadeTimer);
            this.autoFadeTimer = 0;
        }
    }

    _resumeAutoFade() {
        if (!this.run.summaryShown || this.destroyed) return;
        if (document.hidden || this._hoverPaused || this._focusPaused) return;
        if (!this.autoFadeTimer && this.autoFadeRemaining > 0) {
            this.scheduleAutoFade(this.autoFadeRemaining);
        }
    }

    onPillEnter() {
        this._hoverPaused = true;
        if (this.run.summaryShown && !this.destroyed) this._pauseAutoFade();
    }

    onPillLeave() {
        this._hoverPaused = false;
        this._resumeAutoFade();
    }

    onPillFocusIn() {
        this._focusPaused = true;
        if (this.run.summaryShown && !this.destroyed) this._pauseAutoFade();
    }

    onPillFocusOut(e) {
        if (this.pillEl && e && e.relatedTarget && this.pillEl.contains(e.relatedTarget)) return;
        this._focusPaused = false;
        this._resumeAutoFade();
    }

    onVisibility() {
        if (document.hidden) {
            this._pauseAutoFade();
        } else {
            this.lastTime = performance.now();
            this._resumeAutoFade();
        }
    }

    onClick(e) {
        if (this.destroyed) return;
        if (e && e.target && e.target.closest && e.target.closest('[data-mr-interactive], .mr-close')) return;
        if (this.run.summaryShown) {
            this.dismiss();
            return;
        }
        this.skipToSummary();
    }

    onFrame(now) {
        if (this.destroyed) return;
        const elapsedMs = Math.min(48, Math.max(4, now - this.lastTime));
        this.lastTime = now;
        const dt = (elapsedMs / 16.6667) * this.run.speed;
        this.update(dt, elapsedMs);
        this.render();
        if (!this.destroyed) {
            this.raf = requestAnimationFrame(this.onFrame);
        }
    }

    ensureBlocksExist() {
        const needed = Math.min(
            this.items.length - 1,
            Math.max(this.mario.targetBlockIndex + 8, Math.floor((this.run.cameraX + 260) / BLOCK_SPACING))
        );
        for (let idx = this.createdThrough + 1; idx <= needed; idx++) {
            const item = this.items[idx];
            const outcome = item ? item.outcome : 'green';
            let kind = 'question';
            if (outcome === 'red') kind = 'brick';
            else if (outcome === 'grey') kind = 'hidden';
            this.blocks.push({
                index: idx,
                x: idx * BLOCK_SPACING,
                baseY: -JUMP_HEIGHT_GAP - BLOCK_SIZE,
                bumpOffset: 0,
                bumpVelocity: 0,
                scaleX: 1,
                scaleY: 1,
                kind,
                status: 'MYSTERY',
                used: false,
                shattered: false,
                glowIntensity: 0
            });
        }
        this.createdThrough = Math.max(this.createdThrough, needed);
        if (this.blocks.length > 48) {
            const cutoffX = this.run.cameraX - 240;
            this.blocks = this.blocks.filter(b => b.x > cutoffX || b.index >= this.mario.targetBlockIndex);
            this.mushrooms = this.mushrooms.filter(m => m.x > cutoffX);
            this.stars = this.stars.filter(s => s.x > cutoffX);
        }
    }

    findBlock(index) {
        return this.blocks.find(b => b.index === index);
    }

    startFinale() {
        if (this.finale.phase !== 'NONE') return;
        this.finale.phase = 'MERGE';
        this.finale.timer = 0;
        const leftClamp = this.run.cameraX - 95;
        this.finale.mergeFragments = this.items.map((it, idx) => ({
            startX: Math.max(leftClamp + (idx % 4) * 8, idx * BLOCK_SPACING),
            startY: -JUMP_HEIGHT_GAP - BLOCK_SIZE,
            outcome: it.outcome || 'green'
        }));
        this.blocks = [];
        this.mushrooms = [];
        this.stars = [];
        this.sfx.playMerge();
    }

    update(dt, elapsedMs = 16.6667) {
        if (this.run.anticipationMs > 0) {
            this.run.anticipationMs -= elapsedMs;
            this.megaBlock.glowIntensity = Math.min(
                1.4,
                this.megaBlock.glowIntensity + 0.012 * (elapsedMs / 16.67)
            );
            this.decayShake(dt);
            if (this.run.anticipationMs <= 0) {
                this.run.anticipationMs = 0;
                if (!this.run.finished && !this.destroyed) this.triggerMegaBlockHit();
            }
            return;
        }

        if (this.run.hitStopFrames > 0) {
            this.run.hitStopFrames -= dt;
            this.decayShake(dt);
            return;
        }

        this.decayShake(dt);
        this.run.globalTick += dt;
        this.ensureBlocksExist();

        this.mario.scaleX += (1 - this.mario.scaleX) * Math.min(1, 0.25 * dt);
        this.mario.scaleY += (1 - this.mario.scaleY) * Math.min(1, 0.25 * dt);
        if (this.mario.starTimer > 0) this.mario.starTimer = Math.max(0, this.mario.starTimer - dt);

        // Warp Pipe + NES Iris Wipe Entrance
        if (this.intro.active) {
            const idt = elapsedMs / 16.6667;
            this.intro.timer += idt;
            if (!this.intro.pipePlayed && this.intro.timer >= 2) {
                this.intro.pipePlayed = true;
                this.sfx.playPipe();
            }
            if (this.intro.phase === 'PIPE_RISE') {
                const p = clamp(this.intro.timer / this.intro.riseDuration, 0, 1);
                this.mario.x = this.startPipeX;
                this.mario.y = 12 - p * 32;
                this.mario.state = 'PIPE_EMERGE';
                if (p >= 1) {
                    this.intro.phase = 'PIPE_HOP';
                    this.mario.state = 'JUMPING';
                    this.mario.vy = -1.95;
                    this.mario.scaleX = 0.84;
                    this.mario.scaleY = 1.18;
                }
            } else if (this.intro.phase === 'PIPE_HOP') {
                this.mario.x += 1.25 * idt;
                this.mario.y += this.mario.vy * idt;
                this.mario.vy += 0.22 * idt;
                if (this.mario.y >= 0 && this.mario.vy > 0) {
                    this.mario.y = 0;
                    this.mario.vy = 0;
                    this.mario.state = 'RUNNING';
                    this.mario.scaleX = 1.18;
                    this.mario.scaleY = 0.84;
                    this.spawnFootDust(this.mario.x, 0, 4);
                    this.intro.phase = 'DONE';
                    this.intro.active = false;
                }
            }
            this.run.cameraX += (Math.max(0, this.mario.x + 18) - this.run.cameraX) * Math.min(1, 0.16 * idt);
            this.updateEffects(dt);
            return;
        }

        this.mario.trailTimer += dt;
        if (!this.run.finished
            && this.mario.state !== 'DYING'
            && this.mario.state !== 'GONE'
            && (this.mario.starTimer > 0 || this.mario.state === 'JUMPING' || this.run.speed > 1.35)
            && this.mario.trailTimer >= 2.2) {
            this.mario.trailTimer = 0;
            this.marioTrails.push({
                x: this.mario.x,
                y: this.mario.y,
                facing: this.mario.facing,
                scaleX: this.mario.scaleX,
                scaleY: this.mario.scaleY,
                sprite: this.mario.state === 'JUMPING'
                    ? (this.mario.vy < 0 ? MARIO_SPRITES.jump : MARIO_SPRITES.fall)
                    : MARIO_SPRITES.run2,
                tint: this.mario.starTimer > 0 ? '#fde047' : '#38bdf8',
                alpha: this.mario.starTimer > 0 ? 0.50 : 0.28
            });
        }

        if (!this.run.finished && this.finale.phase === 'NONE') {
            if (this.mario.state === 'RUNNING') {
                this.mario.x += this.mario.vx * dt;
                this.mario.y = 0;
                this.mario.animTimer += dt * 0.25;
                this.mario.animFrame = Math.floor(this.mario.animTimer) % 3;

                const targetBlock = this.findBlock(this.mario.targetBlockIndex);
                if (targetBlock) {
                    if (this.mario.x >= targetBlock.x - JUMP_TRIGGER_GAP) {
                        this.mario.state = 'JUMPING';
                        this.mario.vy = -3.02;
                        this.mario.hasHitCurrentBlock = false;
                        this.mario.scaleX = 0.78;
                        this.mario.scaleY = 1.24;
                        this.spawnFootDust(this.mario.x, 0, 4);
                        this.sfx.playJump();
                    }
                } else if (this.mario.targetBlockIndex >= this.items.length) {
                    this.startFinale();
                }
            } else if (this.mario.state === 'JUMPING') {
                this.mario.x += (this.mario.vx * 0.58) * dt;
                this.mario.y += this.mario.vy * dt;
                this.mario.vy += 0.22 * dt;

                const targetBlock = this.findBlock(this.mario.targetBlockIndex);
                const headTopY = this.mario.y - 16;
                if (targetBlock && !this.mario.hasHitCurrentBlock) {
                    const blockBottomY = targetBlock.baseY + BLOCK_SIZE;
                    if (headTopY <= blockBottomY && this.mario.vy < 0) {
                        this.mario.y = blockBottomY + 16;
                        this.mario.vy = 0.65;
                        this.mario.hasHitCurrentBlock = true;
                        this.mario.scaleX = 1.24;
                        this.mario.scaleY = 0.78;
                        this.triggerBlockHit(targetBlock);
                    }
                }

                if (this.mario.y >= 0 && this.mario.vy > 0) {
                    this.mario.y = 0;
                    this.mario.vy = 0;
                    this.mario.state = 'RUNNING';
                    this.mario.targetBlockIndex++;
                    this.mario.scaleX = 1.24;
                    this.mario.scaleY = 0.76;
                    this.spawnFootDust(this.mario.x, 0, 4);
                    if (this.mario.targetBlockIndex >= this.items.length) this.startFinale();
                }
            }
        } else if (this.finale.phase !== 'NONE') {
            const fdt = clamp(dt / this.run.speed, 0.2, 2.5);
            this.updateFinale(fdt);
        }

        let desiredCamX = this.mario.x;
        if (this.finale.phase === 'MERGE' || this.finale.phase === 'MEGA_RUN' || this.finale.phase === 'MEGA_JUMP') {
            desiredCamX = Math.max(this.mario.x, this.megaBlock.x + 8);
        } else if (
            this.finale.phase === 'CASTLE_APPROACH'
            || this.finale.phase === 'BOSS_WINDUP'
            || this.finale.phase === 'BOSS_FIRE'
            || this.finale.phase === 'CASTLE_MEET'
            || this.finale.phase === 'DONE'
        ) {
            desiredCamX = this.megaBlock.x + 48;
        }
        this.run.cameraX += (desiredCamX - this.run.cameraX) * Math.min(1, 0.14 * dt);

        this.updateEffects(dt);
    }

    updateFinale(fdt) {
        const prevTimer = this.finale.timer;
        this.finale.timer += fdt;

        if (this.finale.phase === 'MERGE') {
            this.mario.x += 0.22 * fdt;
            this.mario.animTimer += fdt * 0.18;
            this.mario.animFrame = Math.floor(this.mario.animTimer) % 3;
            if (this.finale.timer >= this.finale.mergeDuration) {
                this.finale.phase = 'MEGA_RUN';
                this.finale.timer = 0;
                this.megaBlock.visible = true;
                this.megaBlock.scaleX = 1.18;
                this.megaBlock.scaleY = 0.84;
                this.megaBlock.glowIntensity = 0.90;
                const theme = BLOCK_THEMES[this.megaBlock.status] || BLOCK_THEMES.green;
                this.spawnPixelParticles(
                    this.megaBlock.x + MEGA_BLOCK_SIZE / 2,
                    this.megaBlock.baseY + MEGA_BLOCK_SIZE / 2,
                    [theme.lightHex, '#facc15', '#ffffff'],
                    14,
                    1.5,
                    false
                );
            }
            return;
        }

        if (this.finale.phase === 'MEGA_RUN') {
            this.mario.state = 'RUNNING';
            this.mario.x += 1.55 * fdt;
            this.mario.y = 0;
            this.mario.animTimer += fdt * 0.26;
            this.mario.animFrame = Math.floor(this.mario.animTimer) % 3;
            const megaJumpTriggerX = (this.megaBlock.x + 6) - JUMP_TRIGGER_GAP;
            if (this.mario.x >= megaJumpTriggerX) {
                this.finale.phase = 'MEGA_JUMP';
                this.finale.timer = 0;
                this.mario.state = 'JUMPING';
                this.mario.vy = -3.12;
                this.mario.hasHitCurrentBlock = false;
                this.mario.scaleX = 0.78;
                this.mario.scaleY = 1.24;
                this.spawnFootDust(this.mario.x, 0, 5);
                this.sfx.playJump();
            }
            return;
        }

        if (this.finale.phase === 'MEGA_JUMP') {
            this.mario.x += (1.48 * 0.58) * fdt;
            this.mario.y += this.mario.vy * fdt;
            this.mario.vy += 0.22 * fdt;

            const headTopY = this.mario.y - 16;
            const megaBottomY = this.megaBlock.baseY + MEGA_BLOCK_SIZE;
            if (!this.mario.hasHitCurrentBlock && headTopY <= megaBottomY && this.mario.vy < 0) {
                this.mario.y = megaBottomY + 16;
                this.mario.vy = 0.68;
                this.mario.hasHitCurrentBlock = true;
                this.mario.scaleX = 1.24;
                this.mario.scaleY = 0.76;
                this.beginMegaAnticipation();
            }

            if (this.mario.y >= 0 && this.mario.vy > 0) {
                this.mario.y = 0;
                this.mario.vy = 0;
                this.mario.state = 'RUNNING';
                this.mario.scaleX = 1.22;
                this.mario.scaleY = 0.78;
                this.spawnFootDust(this.mario.x, 0, 4);
                this.finale.phase = 'CASTLE_APPROACH';
                this.finale.timer = 0;
            }
            return;
        }

        if (this.finale.phase === 'CASTLE_APPROACH') {
            this.settleCastleFlag();
            this.mario.state = 'RUNNING';
            this.mario.x += 1.65 * fdt;
            this.mario.y = 0;
            this.mario.animTimer += fdt * 0.26;
            this.mario.animFrame = Math.floor(this.mario.animTimer) % 3;
            this.castle.flagRaise = Math.min(1, this.castle.flagRaise + 0.05 * fdt);
            this.castle.flagWaveTimer += fdt * 0.16;

            // Slide flagpole pennant down as Mario crosses the goal pole on positive runs
            if (!this.flagpole.triggered && this.mario.x >= this.flagpole.x - 4) {
                this.flagpole.triggered = true;
                if (this.verdict.castleMood === 'positive') {
                    this.spawnPixelParticles(this.flagpole.x, -this.flagpole.height, ['#facc15', '#ffffff', '#34d399'], 12, 1.4, false);
                }
            }
            if (this.flagpole.triggered && this.verdict.castleMood === 'positive') {
                this.flagpole.pennantDrop += (this.flagpole.targetDrop - this.flagpole.pennantDrop) * Math.min(1, 0.14 * fdt);
            }

            const isHardcoreNegative = this.sessionMode === 'hardcore' && this.verdict.castleMood === 'negative';

            if (this.verdict.castleMood === 'positive') {
                this.princess.visible = true;
                this.princess.alpha = Math.min(1, this.princess.alpha + 0.065 * fdt);
                this.princess.x += (this.princess.targetX - this.princess.x) * Math.min(1, 0.14 * fdt);
                this.princess.animTimer += fdt * 0.22;
                this.castle.doorGlow = Math.min(1, this.castle.doorGlow + 0.06 * fdt);
            } else if (isHardcoreNegative) {
                this.boss.visible = true;
                this.boss.alpha = Math.min(1, this.boss.alpha + 0.08 * fdt);
                this.boss.x += (this.boss.targetX - this.boss.x) * Math.min(1, 0.15 * fdt);
                this.boss.animTimer += fdt * 0.18;
                this.boss.pose = 'stand1';
                this.tickChimneySmoke(fdt);
            } else if (this.verdict.castleMood === 'negative') {
                this.goomba.visible = true;
                this.goomba.alpha = Math.min(1, this.goomba.alpha + 0.065 * fdt);
                this.goomba.x += (this.goomba.targetX - this.goomba.x) * Math.min(1, 0.13 * fdt);
                this.goomba.animTimer += fdt * 0.20;
                this.tickChimneySmoke(fdt);
            }

            const touching = !isHardcoreNegative
                && this.verdict.castleMood === 'negative'
                && this.goomba.alpha > 0.5
                && this.mario.x + MARIO_HIT_W >= this.goomba.x + 1;
            if (touching || this.mario.x >= this.finale.marioMeetX) {
                this.mario.x = Math.min(this.mario.x, this.finale.marioMeetX);

                if (isHardcoreNegative) {
                    this.mario.state = 'FINISHED';
                    this.setMarioPose('idle');
                    this.mario.scaleX = 1.15;
                    this.mario.scaleY = 0.85;
                    this.spawnFootDust(this.mario.x, 0, 4);
                    this.boss.visible = true;
                    this.boss.alpha = 1;
                    this.boss.x = this.boss.targetX;
                    this.boss.pose = 'fire';
                    this.boss.scaleX = 0.94;
                    this.boss.scaleY = 1.06;
                    if (this.overlay) this.overlay.dataset.bossVisible = 'true';
                    this.finale.phase = 'BOSS_WINDUP';
                    this.finale.timer = 0;
                    return;
                }

                this.finale.phase = 'CASTLE_MEET';
                this.finale.timer = 0;

                if (this.verdict.castleMood === 'positive') {
                    this.princess.visible = true;
                    this.princess.alpha = 1;
                    this.princess.x = this.princess.targetX;
                    this.mario.state = 'JUMPING';
                    this.setMarioPose('idle');
                    this.mario.vy = -2.85;
                    this.mario.scaleX = 0.82;
                    this.mario.scaleY = 1.22;
                    this.princess.vy = -1.75;
                    this.princess.scaleX = 0.88;
                    this.princess.scaleY = 1.15;
                    this.spawnCelebrationHearts();
                    if (this.sessionMode === 'hardcore') {
                        this.fireworkTimers = [
                            { delay: 8, x: this.castle.x + 12, y: -58, colors: ['#fde047', '#34d399', '#ffffff', '#6ee7b7'] },
                            { delay: 24, x: this.castle.x + 64, y: -62, colors: ['#38bdf8', '#f472b6', '#fde047', '#ffffff'] },
                            { delay: 40, x: this.castle.x + 38, y: -66, colors: ['#34d399', '#fde047', '#f472b6', '#ffffff'] }
                        ];
                    }
                    this.sfx.playWin(this.sessionMode);
                } else if (this.verdict.castleMood === 'negative') {
                    this.mario.state = 'DYING';
                    this.setMarioPose('dead');
                    this.mario.vy = 0;
                    this.mario.scaleX = 1.08;
                    this.mario.scaleY = 0.92;
                    this.death = { phase: 'FREEZE', timer: 0, gone: false };
                    if (this.overlay) this.overlay.dataset.marioDeath = 'dying';
                    this.goomba.visible = true;
                    this.goomba.alpha = 1;
                    this.goomba.x = this.goomba.targetX;
                    this.goomba.vy = -1.55;
                    this.goomba.scaleX = 0.86;
                    this.goomba.scaleY = 1.16;
                    this.spawnChimneySmoke(true);
                    this.sfx.playLoss(this.sessionMode);
                } else {
                    this.mario.state = 'FINISHED';
                    this.setMarioPose('shrug');
                    this.mario.idleTimer = 0;
                    this.mario.zSpawnTimer = 0;
                    this.mario.scaleX = 0.90;
                    this.mario.scaleY = 1.10;
                    this.sfx.playNothing();
                }
            }
            return;
        }

        if (this.finale.phase === 'BOSS_WINDUP') {
            this.castle.flagRaise = Math.min(1, this.castle.flagRaise + 0.055 * fdt);
            this.castle.flagWaveTimer += fdt * 0.16;
            this.tickChimneySmoke(fdt);
            this.boss.visible = true;
            this.boss.alpha = 1;
            this.boss.pose = 'fire';
            const windP = clamp(this.finale.timer / 15, 0, 1);
            this.boss.scaleX = 1 + windP * 0.08;
            this.boss.scaleY = 1 - windP * 0.07;

            if (Math.floor(prevTimer / 3) !== Math.floor(this.finale.timer / 3)) {
                this.spawnPixelParticles(
                    this.boss.x + 2,
                    -15,
                    ['#fde047', '#f97316', '#ef4444'],
                    5,
                    0.9,
                    false
                );
            }

            if (this.finale.timer >= 15) {
                this.boss.scaleX = 1.16;
                this.boss.scaleY = 0.86;
                this.fireShot = {
                    x: this.boss.x - 8,
                    y: -6,
                    vx: -1.65,
                    vy: 0.18,
                    frameTimer: 0,
                    trailTimer: 0
                };
                this.impactFlashes.push({
                    x: this.boss.x - 1,
                    y: -13,
                    width: 10,
                    life: 0.9,
                    color: '#f97316'
                });
                this.spawnPixelParticles(
                    this.boss.x,
                    -14,
                    ['#fde047', '#f97316', '#ef4444', '#fffbeb'],
                    12,
                    1.4,
                    false
                );
                this.sfx.playBossFire();
                if (this.overlay) this.overlay.dataset.bossFired = 'true';
                this.finale.phase = 'BOSS_FIRE';
                this.finale.timer = 0;
            }
            return;
        }

        if (this.finale.phase === 'BOSS_FIRE') {
            this.castle.flagRaise = Math.min(1, this.castle.flagRaise + 0.055 * fdt);
            this.castle.flagWaveTimer += fdt * 0.16;
            this.tickChimneySmoke(fdt);
            this.boss.pose = this.finale.timer < 6 ? 'fire' : 'stand1';
            this.boss.animTimer += fdt * 0.16;

            const fs = this.fireShot;
            if (fs) {
                fs.x += fs.vx * fdt;
                fs.y = Math.min(-4, fs.y + fs.vy * fdt);
                fs.frameTimer += fdt * 0.45;
                fs.trailTimer += fdt;
                if (fs.trailTimer >= 1.3) {
                    fs.trailTimer = 0;
                    this.particles.push({
                        x: fs.x + 12 + Math.random() * 4,
                        y: fs.y - 4 + (Math.random() - 0.5) * 4,
                        vx: 0.35 + Math.random() * 0.3,
                        vy: -0.18 - Math.random() * 0.3,
                        gravity: -0.01,
                        bounces: false,
                        size: Math.random() > 0.5 ? 2 : 1,
                        color: Math.random() > 0.4 ? '#f97316' : '#fde047',
                        life: 0.72,
                        decay: 0.06
                    });
                }
            }

            if ((fs && fs.x <= this.mario.x + MARIO_HIT_W - 5) || this.finale.timer >= 36) {
                const hitX = fs ? fs.x + 4 : this.mario.x + 8;
                this.fireShot = null;
                this.boss.pose = 'stand1';
                this.boss.vy = -1.35;
                this.boss.scaleX = 0.88;
                this.boss.scaleY = 1.14;
                this.mario.state = 'DYING';
                this.setMarioPose('dead');
                this.mario.vy = 0;
                this.mario.scaleX = 1.16;
                this.mario.scaleY = 0.86;
                this.death = { phase: 'FREEZE', timer: 0, gone: false };
                if (this.overlay) {
                    this.overlay.dataset.marioDeath = 'dying';
                    this.overlay.dataset.bossFireHit = 'true';
                }
                this.run.hitStopFrames = 2;
                this.run.shakeIntensity = 2.8;
                this.impactFlashes.push({
                    x: hitX,
                    y: -8,
                    width: 18,
                    life: 1.0,
                    color: '#f97316'
                });
                this.shockwaves.push({
                    x: hitX,
                    y: -8,
                    size: 10,
                    speed: 1.5,
                    alpha: 0.95,
                    color: '#fb7185'
                });
                this.spawnPixelParticles(
                    hitX,
                    -8,
                    ['#ef4444', '#f97316', '#fde047', '#fffbeb'],
                    24,
                    2.2,
                    true
                );
                this.spawnChimneySmoke(true);
                this.sfx.playLoss(this.sessionMode);
                this.finale.phase = 'CASTLE_MEET';
                this.finale.timer = 0;
            }
            return;
        }

        if (this.finale.phase === 'CASTLE_MEET' || this.finale.phase === 'DONE') {
            this.updateCastleTail(fdt);
            const ready = this.verdict.castleMood === 'negative'
                ? !!(this.death && this.death.gone) && this.finale.timer >= DEATH_FINISH_TICKS
                : this.finale.timer >= 20;
            if (this.finale.phase === 'CASTLE_MEET' && ready && !this.run.finished) {
                this.finale.phase = 'DONE';
                this.finishRun();
            }
        }
    }

    updateCastleTail(fdt) {
        this.castle.flagRaise = Math.min(1, this.castle.flagRaise + 0.055 * fdt);
        this.castle.flagWaveTimer += fdt * 0.16;

        if (this.mario.state === 'DYING' || this.mario.state === 'GONE') {
            this.updateMarioDeath(fdt);
        } else if (this.mario.y < 0 || this.mario.vy !== 0) {
            this.mario.y += this.mario.vy * fdt;
            this.mario.vy += 0.22 * fdt;
            if (this.mario.y >= 0) {
                this.mario.y = 0;
                this.mario.vy = 0;
                this.mario.state = 'FINISHED';
                this.setMarioPose('idle');
                this.mario.scaleX = 1.18;
                this.mario.scaleY = 0.84;
            }
        }

        if (this.verdict.castleMood === 'positive') {
            if (this.princess.y < 0 || this.princess.vy !== 0) {
                this.princess.y += this.princess.vy * fdt;
                this.princess.vy += 0.19 * fdt;
                if (this.princess.y >= 0) {
                    this.princess.y = 0;
                    this.princess.vy = 0;
                    this.princess.scaleX = 1.14;
                    this.princess.scaleY = 0.88;
                }
            }
            for (let i = this.fireworkTimers.length - 1; i >= 0; i--) {
                const fw = this.fireworkTimers[i];
                fw.delay -= fdt;
                if (fw.delay <= 0) {
                    this.fireworkTimers.splice(i, 1);
                    const ringCount = 16;
                    for (let k = 0; k < ringCount; k++) {
                        const angle = (Math.PI * 2 * k) / ringCount + (Math.random() - 0.5) * 0.2;
                        const spd = 1.0 + (k % 2) * 0.55 + Math.random() * 0.3;
                        this.particles.push({
                            x: fw.x,
                            y: fw.y,
                            vx: Math.cos(angle) * spd,
                            vy: Math.sin(angle) * spd - 0.2,
                            gravity: 0.018,
                            bounces: false,
                            size: k % 3 === 0 ? 3 : 2,
                            color: fw.colors[k % fw.colors.length],
                            life: 1.0,
                            decay: 0.017
                        });
                    }
                    this.impactFlashes.push({
                        x: fw.x,
                        y: fw.y,
                        width: 14,
                        life: 0.9,
                        color: fw.colors[0]
                    });
                    if (this.overlay) {
                        this.overlay.dataset.hardcoreFireworks = String(
                            Number(this.overlay.dataset.hardcoreFireworks || 0) + 1
                        );
                    }
                }
            }
            return;
        }

        if (this.verdict.castleMood === 'negative') {
            if (this.sessionMode === 'hardcore') {
                if (this.boss.y < 0 || this.boss.vy !== 0) {
                    this.boss.y += this.boss.vy * fdt;
                    this.boss.vy += 0.20 * fdt;
                    if (this.boss.y >= 0) {
                        this.boss.y = 0;
                        this.boss.vy = 0;
                        this.boss.scaleX = 1.14;
                        this.boss.scaleY = 0.86;
                    }
                }
                this.boss.pose = 'stand1';
                this.boss.animTimer += fdt * 0.14;
                this.tickChimneySmoke(fdt);
                return;
            }
            if (this.goomba.y < 0 || this.goomba.vy !== 0) {
                this.goomba.y += this.goomba.vy * fdt;
                this.goomba.vy += 0.20 * fdt;
                if (this.goomba.y >= 0) {
                    this.goomba.y = 0;
                    this.goomba.vy = 0;
                    this.goomba.scaleX = 1.16;
                    this.goomba.scaleY = 0.86;
                }
            }
            this.goomba.animTimer += fdt * 0.16;
            this.tickChimneySmoke(fdt);
            return;
        }

        if (this.summary && this.summary.total > 0) {
            this.setMarioPose('shrug');
            return;
        }
        const prevIdle = this.mario.idleTimer;
        this.mario.idleTimer += fdt;
        const curIdle = this.mario.idleTimer;

        if (curIdle < 46) {
            this.setMarioPose('shrug');
            if (prevIdle < 20 && curIdle >= 20) {
                this.mario.scaleX = 0.93;
                this.mario.scaleY = 1.07;
            }
        } else if (curIdle < 74) {
            if (prevIdle < 46) {
                this.mario.scaleX = 1.14;
                this.mario.scaleY = 0.88;
            }
            this.setMarioPose('sit1');
        } else {
            if (prevIdle < 74) {
                this.setMarioPose('sit2');
                this.mario.zSpawnTimer = 0;
                this.spawnSleepZ();
            } else {
                this.setMarioPose('sit2');
            }
            const sleepTicks = curIdle - 74;
            this.mario.scaleY = 1 + Math.sin(sleepTicks * 0.08) * 0.025;
            this.mario.zSpawnTimer += fdt;
            if (this.mario.zSpawnTimer >= 36) {
                this.mario.zSpawnTimer -= 36;
                this.spawnSleepZ();
            }
        }
    }

    updateMarioDeath(fdt) {
        if (!this.death || this.mario.state === 'GONE') return;
        this.death.timer += fdt;

        if (this.reducedMotion) {
            if (!this.death.gone && this.death.timer >= DEATH_FREEZE_TICKS) {
                this.death.phase = 'GONE';
                this.death.gone = true;
                if (this.overlay) this.overlay.dataset.marioDeath = 'done';
            }
            return;
        }

        if (this.death.phase === 'FREEZE') {
            this.mario.scaleX = 1.08 + Math.sin(this.death.timer * 1.6) * 0.035;
            this.mario.scaleY = 0.92 - Math.sin(this.death.timer * 1.6) * 0.025;
            if (this.death.timer >= DEATH_FREEZE_TICKS) {
                this.death.phase = 'HOP';
                this.death.timer = 0;
                this.mario.vy = -3.1;
                this.mario.scaleX = 0.82;
                this.mario.scaleY = 1.18;
                this.spawnFootDust(this.mario.x, 0, 4);
            }
            return;
        }

        if (this.death.phase === 'HOP' || this.death.phase === 'FALL') {
            this.mario.y += this.mario.vy * fdt;
            this.mario.vy += 0.22 * fdt;

            if (this.death.phase === 'HOP' && this.mario.y >= 0 && this.mario.vy > 0) {
                this.death.phase = 'FALL';
            }

            const fallLimit = (this.height - this.floorY) / this.pixel + 20;
            if (this.death.phase === 'FALL' && this.mario.y > fallLimit) {
                this.mario.state = 'GONE';
                this.death.phase = 'GONE';
                this.death.gone = true;
                if (this.overlay) this.overlay.dataset.marioDeath = 'done';
            }
        }
    }

    setMarioPose(pose) {
        this.mario.pose = pose;
        if (this.poseHistory[this.poseHistory.length - 1] !== pose) {
            this.poseHistory.push(pose);
        }
        if (this.overlay) {
            this.overlay.dataset.marioPose = pose;
            this.overlay.dataset.marioPoseHistory = JSON.stringify(this.poseHistory);
        }
    }

    settleCastleFlag() {
        if (this.castle.flagSettled) return;
        this.castle.flagSettled = true;
        this.castle.flagColor = this.verdict.flagColor || 'yellow';
        if (this.overlay) {
            this.overlay.dataset.castleFlag = this.castle.flagColor;
        }
    }

    spawnSleepZ() {
        const large = (this.mario.zCount % 2) === 1;
        this.mario.zCount++;
        this.sleepZs.push({
            x: this.mario.x + 11,
            y: -14,
            vy: -0.24,
            age: 0,
            phase: this.mario.zCount * 1.3,
            large,
            life: 1.0
        });
        if (this.overlay) {
            this.overlay.dataset.marioSleepZs = String(this.mario.zCount);
        }
    }

    tickChimneySmoke(fdt) {
        this.castle.smokeTimer += fdt;
        if (this.castle.smokeTimer >= 15) {
            this.castle.smokeTimer -= 15;
            this.spawnChimneySmoke(false);
        }
    }

    spawnChimneySmoke(burst = false) {
        const colors = ['#1e293b', '#334155', '#475569'];
        const count = burst ? 3 : 1;
        const baseX = this.castle.x + (this.castle.smokeX || 31);
        const baseY = this.castle.smokeY || -45;
        for (let i = 0; i < count; i++) {
            this.smokePuffs.push({
                x: baseX + (i - (count - 1) * 0.5) * 1.6,
                y: baseY - i * 2.2,
                vx: 0.08 + (Math.random() - 0.3) * 0.08,
                vy: -0.24 - Math.random() * 0.08,
                age: i * 4,
                phase: Math.random() * Math.PI * 2,
                size: i % 2 === 0 ? 3 : 2,
                color: colors[(this.smokePuffs.length + i) % colors.length],
                life: 1.0
            });
        }
        if (this.overlay) {
            this.overlay.dataset.chimneySmoke = String(
                Number(this.overlay.dataset.chimneySmoke || 0) + count
            );
        }
    }

    updateEffects(dt) {
        for (const b of this.blocks) {
            if (b.bumpOffset !== 0 || b.bumpVelocity !== 0) {
                b.bumpOffset += b.bumpVelocity * dt;
                b.bumpVelocity += 0.38 * dt;
                if (b.bumpOffset >= 0) {
                    b.bumpOffset = 0;
                    b.bumpVelocity = 0;
                }
            }
            b.scaleX += (1 - b.scaleX) * Math.min(1, 0.25 * dt);
            b.scaleY += (1 - b.scaleY) * Math.min(1, 0.25 * dt);
            if (b.glowIntensity > 0) b.glowIntensity = Math.max(0, b.glowIntensity - 0.022 * dt);
        }

        if (this.megaBlock.visible) {
            const mb = this.megaBlock;
            if (mb.bumpOffset !== 0 || mb.bumpVelocity !== 0) {
                mb.bumpOffset += mb.bumpVelocity * dt;
                mb.bumpVelocity += 0.38 * dt;
                if (mb.bumpOffset >= 0) {
                    mb.bumpOffset = 0;
                    mb.bumpVelocity = 0;
                    if (mb.hit) this.settleCastleFlag();
                }
            }
            mb.scaleX += (1 - mb.scaleX) * Math.min(1, 0.22 * dt);
            mb.scaleY += (1 - mb.scaleY) * Math.min(1, 0.22 * dt);
            if (mb.glowIntensity > 0.25) mb.glowIntensity = Math.max(0.25, mb.glowIntensity - 0.018 * dt);
        }

        if (this.princess.visible) {
            this.princess.scaleX += (1 - this.princess.scaleX) * Math.min(1, 0.22 * dt);
            this.princess.scaleY += (1 - this.princess.scaleY) * Math.min(1, 0.22 * dt);
        }

        if (this.goomba.visible) {
            this.goomba.scaleX += (1 - this.goomba.scaleX) * Math.min(1, 0.22 * dt);
            this.goomba.scaleY += (1 - this.goomba.scaleY) * Math.min(1, 0.22 * dt);
        }

        if (this.boss.visible) {
            this.boss.scaleX += (1 - this.boss.scaleX) * Math.min(1, 0.20 * dt);
            this.boss.scaleY += (1 - this.boss.scaleY) * Math.min(1, 0.20 * dt);
        }

        for (let i = this.coins.length - 1; i >= 0; i--) {
            const c = this.coins[i];
            if (c.delay > 0) {
                c.delay -= dt;
                if (c.delay <= 0 && c.reBump && this.megaBlock.visible) {
                    this.megaBlock.bumpVelocity = Math.min(this.megaBlock.bumpVelocity, -1.35);
                }
                continue;
            }
            c.x += c.vx * dt;
            c.y += c.vy * dt;
            c.vy += c.gravity * dt;
            c.frameTimer += dt * 0.48;
            c.frameIndex = Math.floor(c.frameTimer) % COIN_FRAMES.length;
            if (c.vy >= 0.45) {
                this.spawnPixelParticles(c.x + 5, c.y + 7, ['#fde047', '#facc15', '#ffffff'], 10, 1.4, false);
                this.coins.splice(i, 1);
            }
        }

        for (const m of this.mushrooms) {
            if (m.riseProgress < 1) {
                m.riseProgress = Math.min(1, m.riseProgress + 0.06 * dt);
                if (m.riseProgress >= 1 && !m.hasHopped) {
                    m.hasHopped = true;
                    m.hopVy = -1.45;
                    m.scaleX = 0.85;
                    m.scaleY = 1.18;
                }
            } else if (m.hopOffset < 0 || m.hopVy !== 0) {
                m.hopOffset += m.hopVy * dt;
                m.hopVy += 0.18 * dt;
                if (m.hopOffset >= 0) {
                    m.hopOffset = 0;
                    m.hopVy = 0;
                    m.scaleX = 1.22;
                    m.scaleY = 0.80;
                }
            } else {
                m.bobAngle += 0.09 * dt;
            }
            m.scaleX += (1 - m.scaleX) * Math.min(1, 0.22 * dt);
            m.scaleY += (1 - m.scaleY) * Math.min(1, 0.22 * dt);
            m.blinkTimer = (m.blinkTimer + dt) % 110;
        }

        for (let i = this.stars.length - 1; i >= 0; i--) {
            const st = this.stars[i];
            if (st.riseProgress < 1) {
                st.riseProgress = Math.min(1, st.riseProgress + 0.08 * dt);
            } else {
                st.x += st.vx * dt;
                st.y += st.vy * dt;
                st.vy += 0.16 * dt;
                if (st.y >= 0 && st.vy > 0) {
                    st.y = 0;
                    st.vy = -2.25;
                    st.bounces++;
                }
            }
            st.frameTimer += dt * 0.35;
            st.life -= 0.012 * dt;
            if (st.life <= 0 || st.bounces >= 3) this.stars.splice(i, 1);
        }

        for (let i = this.brickDebris.length - 1; i >= 0; i--) {
            const br = this.brickDebris[i];
            br.x += br.vx * dt;
            br.y += br.vy * dt;
            br.vy += 0.22 * dt;
            br.rotTimer += dt;
            if (br.y > 26) this.brickDebris.splice(i, 1);
        }

        for (let i = this.shockwaves.length - 1; i >= 0; i--) {
            const sw = this.shockwaves[i];
            sw.size += sw.speed * dt;
            sw.alpha -= 0.058 * dt;
            if (sw.alpha <= 0) this.shockwaves.splice(i, 1);
        }

        for (let i = this.impactFlashes.length - 1; i >= 0; i--) {
            const fl = this.impactFlashes[i];
            fl.life -= 0.14 * dt;
            if (fl.life <= 0) this.impactFlashes.splice(i, 1);
        }

        for (let i = this.marioTrails.length - 1; i >= 0; i--) {
            const tr = this.marioTrails[i];
            tr.alpha -= 0.05 * dt;
            if (tr.alpha <= 0) this.marioTrails.splice(i, 1);
        }

        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            if (p.gravity) p.vy += p.gravity * dt;
            if (p.bounces && p.y >= -1 && p.vy > 0) {
                p.y = -1;
                p.vy = -p.vy * 0.58;
                p.vx *= 0.85;
            }
            p.life -= p.decay * dt;
            if (p.life <= 0) this.particles.splice(i, 1);
        }

        for (let i = this.hearts.length - 1; i >= 0; i--) {
            const h = this.hearts[i];
            h.x += Math.sin(h.age * 0.14 + h.phase) * 0.16 * dt;
            h.y += h.vy * dt;
            h.age += dt;
            h.life -= 0.018 * dt;
            if (h.life <= 0) this.hearts.splice(i, 1);
        }

        for (let i = this.sleepZs.length - 1; i >= 0; i--) {
            const z = this.sleepZs[i];
            z.x += Math.sin(z.age * 0.12 + z.phase) * 0.14 * dt;
            z.y += z.vy * dt;
            z.age += dt;
            z.life -= 0.015 * dt;
            if (z.life <= 0) this.sleepZs.splice(i, 1);
        }

        for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
            const sp = this.smokePuffs[i];
            sp.x += (sp.vx + Math.sin(sp.age * 0.11 + sp.phase) * 0.12) * dt;
            sp.y += sp.vy * dt;
            sp.age += dt;
            sp.life -= 0.016 * dt;
            if (sp.life <= 0) this.smokePuffs.splice(i, 1);
        }

        for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
            const ft = this.floatingTexts[i];
            ft.y -= 0.42 * dt;
            ft.life -= 0.022 * dt;
            if (ft.life <= 0) this.floatingTexts.splice(i, 1);
        }

        for (let i = this.eloPops.length - 1; i >= 0; i--) {
            const ep = this.eloPops[i];
            ep.age += dt;
            const p = clamp(ep.age / ep.duration, 0, 1);
            ep.y = ep.startY - ep.riseDistance * (1 - Math.pow(1 - p, 2.2));
            if (ep.age >= ep.duration) this.eloPops.splice(i, 1);
        }
    }

    decayShake(dt) {
        if (this.run.shakeIntensity > 0.05) {
            this.run.shakeX = (Math.random() - 0.5) * this.run.shakeIntensity * this.pixel * 0.45;
            this.run.shakeY = (Math.random() - 0.5) * this.run.shakeIntensity * this.pixel * 0.45;
            this.run.shakeIntensity *= Math.pow(0.72, dt);
        } else {
            this.run.shakeX = 0;
            this.run.shakeY = 0;
            this.run.shakeIntensity = 0;
        }
    }

    spawnEloPop(blockCenterX, blockTopY, delta, isFast) {
        const text = formatEloDelta(delta);
        const color = eloDeltaColor(delta);
        const startOffset = isFast ? 12 : 6;
        this.eloPops.push({
            x: blockCenterX,
            startY: blockTopY - startOffset,
            y: blockTopY - startOffset,
            riseDistance: isFast ? 20 : 18,
            age: 0,
            duration: 68,
            text,
            color,
            subLabel: isFast ? 'FAST' : null,
            isMega: false
        });
        this.popHistory.push(text);
        if (this.overlay) {
            this.overlay.dataset.lastPop = text;
            this.overlay.dataset.popHistory = JSON.stringify(this.popHistory);
        }
    }

    spawnMegaEloPop() {
        const mb = this.megaBlock;
        const centerX = mb.x + MEGA_BLOCK_SIZE / 2;
        const topY = mb.baseY;
        const text = this.verdict.popText;
        const color = this.verdict.popColor;
        this.eloPops.push({
            x: centerX,
            startY: topY - 4,
            y: topY - 4,
            riseDistance: 16,
            age: 0,
            duration: 90,
            text,
            color,
            subLabel: this.summary.hasElo ? 'NET ELO' : null,
            isMega: true
        });
        if (this.overlay) {
            this.overlay.dataset.megaPop = text;
            this.overlay.dataset.megaOutcome = this.verdict.megaOutcome;
            this.overlay.dataset.finaleBranch = this.verdict.castleMood === 'positive'
                ? 'princess'
                : this.verdict.castleMood;
        }
    }

    beginMegaAnticipation() {
        if (this.destroyed || this.run.finished) return;
        const baseMs = effectsOn() ? megaAnticipationMs(this.run.combo) : 0;
        if (baseMs <= 0) {
            this.triggerMegaBlockHit();
            return;
        }
        const jitter = (Math.random() - 0.5) * 36;
        this.run.anticipationMs = clamp(Math.round(baseMs + jitter), 180, 250);
        if (this.overlay) {
            this.overlay.dataset.megaAnticipation = String(Math.round(baseMs));
        }
    }

    triggerMegaBlockHit() {
        const mb = this.megaBlock;
        const outcome = this.verdict.megaOutcome;
        const centerX = mb.x + MEGA_BLOCK_SIZE / 2;
        const topY = mb.baseY;
        const bottomY = mb.baseY + MEGA_BLOCK_SIZE;
        const ratio = comboRatio(this.run.combo);
        const boosted = effectsOn();
        const isTieNeutral = this.verdict.castleMood === 'neutral' && this.summary.total > 0;
        const coinCount = (outcome === 'green' && !isTieNeutral)
            ? (this.verdict.hasVictory && Math.random() < 0.2 ? 5 : (Math.random() < 0.5 ? 3 : 2))
            : 0;

        mb.hit = true;
        mb.status = outcome;
        mb.bumpVelocity = -2.8;
        mb.scaleX = 1.22;
        mb.scaleY = 0.80;
        mb.glowIntensity = 1.25;

        const shakePx = (outcome === 'green' || outcome === 'red') && !isTieNeutral ? MEGA_SHAKE_PX : 1.2;
        this.run.hitStopFrames = 2;
        this.run.shakeIntensity = (boosted ? shakePx : 1.0) / (0.225 * this.pixel);
        this.sfx.playMegaHit(isTieNeutral ? 'grey' : outcome, this.run.combo, coinCount);

        const theme = BLOCK_THEMES[outcome] || BLOCK_THEMES.green;
        const flashColor = isTieNeutral ? '#fef08a' : theme.lightHex;
        this.impactFlashes.push({
            x: centerX,
            y: bottomY,
            width: MEGA_BLOCK_SIZE * 1.25,
            life: 0.9,
            color: flashColor
        });

        if (isTieNeutral) {
            this.spawnPixelParticles(centerX, topY + 12, ['#fbbf24', '#f59e0b', '#fef08a'], 16, 1.4, false);
        } else if (outcome === 'green') {
            const offsets = [-7, 7, 0, -10, 10];
            for (let i = 0; i < coinCount; i++) {
                this.launchSingleCoin(centerX + offsets[i % offsets.length], topY, ratio, true, i * 3.5);
            }
            this.spawnPixelParticles(centerX, topY + 6, ['#fde047', '#facc15', '#ffffff'], boosted ? 28 : 16, 1.8, false);
        } else if (outcome === 'red') {
            this.spawnBrickDebris(centerX, topY + MEGA_BLOCK_SIZE / 2);
            this.spawnPixelParticles(centerX, topY + 12, ['#f43f5e', '#fb923c', '#fde047'], boosted ? 30 : 18, 2.0, true);
        } else {
            this.spawnPixelParticles(centerX, topY + 12, ['#94a3b8', '#cbd5e1', '#64748b'], 10, 1.2, false);
        }

        this.spawnMegaEloPop();
    }

    spawnCelebrationHearts() {
        const midX = (this.mario.x + this.princess.targetX) * 0.5 + 4;
        for (let i = 0; i < 3; i++) {
            this.hearts.push({
                x: midX + (i - 1) * 9,
                y: -20 - i * 4,
                vy: -0.40 - i * 0.05,
                age: 0,
                phase: i * 1.4,
                life: 1.0
            });
        }
        this.spawnPixelParticles(midX + 4, -18, ['#fde047', '#f472b6', '#38bdf8', '#ffffff'], 14, 1.5, false);
    }

    spawnBrickDebris(cx, cy) {
        const chunks = [
            { vx: -1.15, vy: -3.15 },
            { vx: 1.15, vy: -3.15 },
            { vx: -0.68, vy: -2.25 },
            { vx: 0.68, vy: -2.25 },
        ];
        for (let i = 0; i < chunks.length; i++) {
            this.brickDebris.push({
                x: cx + (i % 2 === 0 ? -4 : 2),
                y: cy + (i < 2 ? -4 : 2),
                vx: chunks[i].vx,
                vy: chunks[i].vy,
                rotTimer: i * 1.5,
            });
        }
    }

    triggerBlockHit(block) {
        const item = this.items[block.index];
        const outcome = item ? item.outcome : 'red';
        const blockCenterX = block.x + BLOCK_SIZE / 2;
        const blockTopY = block.baseY;
        const blockBottomY = block.baseY + BLOCK_SIZE;

        if (outcome === 'grey') {
            block.bumpVelocity = -1.6;
            block.scaleX = 1.08;
            block.scaleY = 0.92;
            block.used = true;
            block.kind = 'stone';
            block.status = 'grey';
            this.run.counts.skipped++;
            this.sfx.playNothing();
            this.spawnPixelParticles(blockCenterX, blockTopY + BLOCK_SIZE / 2, ['#94a3b8', '#cbd5e1', '#64748b'], 6, 1.0, false);
            this.floatingTexts.push({
                x: blockCenterX,
                y: blockTopY - 5,
                text: 'SKIP',
                color: '#cbd5e1',
                life: 0.9
            });
            this.updateHud();
            return;
        }

        let ratio = 1;
        if (outcome === 'red') {
            this.run.combo = 0;
        } else {
            ratio = comboRatio(this.run.combo);
            this.comboPitches.push(comboSemitones(this.run.combo));
            this.run.combo++;
            this.run.comboMax = Math.max(this.run.comboMax, this.run.combo);
            if (this.overlay) {
                this.overlay.dataset.comboPitches = JSON.stringify(this.comboPitches);
            }
        }

        block.used = true;
        block.status = outcome;
        this.run.hitStopFrames = 1;
        this.run.shakeIntensity = outcome === 'red' ? 2.2 : 1.5;
        this.run.counts.total++;
        this.run.counts[outcome]++;

        this.mushrooms = this.mushrooms.filter(m => m.blockIndex !== block.index);

        if (outcome === 'green') {
            block.bumpVelocity = -2.4;
            block.scaleX = 1.18;
            block.scaleY = 0.82;
            block.glowIntensity = 0.7;
            this.sfx.playBump(ratio);
            this.launchSingleCoin(blockCenterX, blockTopY, ratio);
        } else if (outcome === 'purple') {
            block.bumpVelocity = -2.4;
            block.scaleX = 1.20;
            block.scaleY = 0.80;
            block.glowIntensity = 0.85;
            this.sfx.playBump(ratio);
            this.sfx.playMushroom(ratio);
            this.mario.starTimer = 36;
            if (this.run.combo >= 2 && (block.index % 2 === 1)) {
                this.stars.push({
                    blockIndex: block.index,
                    x: block.x + 1,
                    y: blockTopY - 12,
                    baseY: blockTopY - 12,
                    riseProgress: 0,
                    vx: 0.85,
                    vy: -1.65,
                    bounces: 0,
                    frameTimer: 0,
                    life: 1.0,
                });
            } else {
                this.mushrooms.push({
                    blockIndex: block.index,
                    x: block.x,
                    baseY: blockTopY - BLOCK_SIZE,
                    riseProgress: 0,
                    hopOffset: 0,
                    hopVy: 0,
                    hasHopped: false,
                    scaleX: 1,
                    scaleY: 1,
                    bobAngle: 0,
                    blinkTimer: Math.random() * 60
                });
            }
            this.spawnPixelParticles(blockCenterX, blockTopY + 2, ['#fde047', '#4ade80', '#ffffff'], 12, 1.5, false);
        } else {
            // Lore-accurate SMB1 Brick Shatter!
            block.shattered = true;
            this.sfx.playBrickBreak();
            this.impactFlashes.push({
                x: blockCenterX,
                y: blockBottomY,
                width: BLOCK_SIZE * 1.15,
                life: 0.85,
                color: '#fca5a5'
            });
            this.spawnBrickDebris(blockCenterX, blockTopY + BLOCK_SIZE / 2);
            this.spawnPixelParticles(
                blockCenterX,
                blockTopY + BLOCK_SIZE / 2,
                [this.biome.brickLight, this.biome.brickBase, '#fb7185'],
                12,
                1.6,
                true
            );
        }

        if (item && typeof item.eloDelta === 'number' && Number.isFinite(item.eloDelta)) {
            this.spawnEloPop(blockCenterX, blockTopY, item.eloDelta, outcome === 'purple');
        } else if (outcome === 'purple') {
            this.floatingTexts.push({
                x: blockCenterX,
                y: blockTopY - 12,
                text: 'FAST!',
                color: '#fef08a',
                life: 1.05
            });
        }

        this.updateHud();
    }

    launchSingleCoin(blockCenterX, blockTopY, ratio = 1, silent = false, delayTicks = 0) {
        if (!silent) this.sfx.playCoin(0, ratio);
        this.coins.push({
            x: blockCenterX - 5,
            y: blockTopY - 6,
            vx: (Math.random() - 0.5) * 0.16,
            vy: -2.45,
            gravity: 0.135,
            frameTimer: 0,
            frameIndex: 0,
            delay: delayTicks,
            reBump: delayTicks > 0
        });
        this.spawnPixelParticles(blockCenterX, blockTopY + 2, ['#fde047', '#facc15', '#ffffff'], 8, 1.3, false);
    }

    spawnPixelParticles(vx, vy, colors, count, speedScale = 1.5, bouncesOnFloor = false) {
        count = Math.max(1, Math.round(count * 0.6));
        for (let i = 0; i < count; i++) {
            const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
            const spd = (0.45 + Math.random() * 0.95) * speedScale;
            this.particles.push({
                x: vx,
                y: vy,
                vx: Math.cos(angle) * spd,
                vy: Math.sin(angle) * spd - (bouncesOnFloor ? 0.7 : 0.3),
                gravity: bouncesOnFloor ? 0.14 : 0.02,
                bounces: bouncesOnFloor,
                size: Math.random() > 0.4 ? 2 : 1,
                color: colors[Math.floor(Math.random() * colors.length)],
                life: 1,
                decay: bouncesOnFloor ? (0.015 + Math.random() * 0.012) : (0.025 + Math.random() * 0.02)
            });
        }
    }

    spawnFootDust(vx, vy, count = 4) {
        for (let i = 0; i < count; i++) {
            this.particles.push({
                x: vx + (Math.random() - 0.5) * 8,
                y: vy - 1,
                vx: -0.45 - Math.random() * 0.65,
                vy: -0.22 - Math.random() * 0.45,
                gravity: 0.03,
                bounces: false,
                size: Math.random() > 0.5 ? 2 : 1,
                color: this.biome.brickLight || '#cbd5e1',
                life: 0.75,
                decay: 0.045
            });
        }
    }

    worldToScreenX(vx) {
        return Math.floor((vx - this.run.cameraX) * this.pixel + this.width * 0.34 + this.run.shakeX);
    }

    worldToScreenY(vy) {
        return Math.floor(this.floorY + vy * this.pixel + this.run.shakeY);
    }

    isVisibleX(vx, paddingWorld = 36) {
        const sx = this.worldToScreenX(vx);
        const pad = paddingWorld * this.pixel;
        return sx >= -pad && sx <= this.width + pad;
    }

    // ── Scrolling SMB1 Biome Backdrop, Ground Tiles, Pipe & Flagpole ──
    drawEnvironment() {
        const ctx = this.ctx;
        const P = this.pixel;
        const b = this.biome;
        const camX = this.run.cameraX;
        const floorY = this.worldToScreenY(0);

        // 1. Sky / Castle Backdrop
        const skyGrad = ctx.createLinearGradient(0, 0, 0, floorY);
        skyGrad.addColorStop(0, b.skyTop);
        if (b.skyMid) skyGrad.addColorStop(0.58, b.skyMid);
        skyGrad.addColorStop(1, b.skyBot);
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, this.width, floorY);

        // 2. Stars & Crescent Moon (Night / Dusk)
        if (b.hasStars) {
            const starCount = 26;
            for (let i = 0; i < starCount; i++) {
                const seed = (i * 193 + 37) % 1000;
                const sx = Math.floor((((seed * 1.37 - camX * 0.08 * P) % (this.width + 40)) + this.width + 40) % (this.width + 40) - 20);
                const sy = Math.floor(((i * 73 + 19) % Math.max(24, floorY - 24 * P)));
                const twinkle = this.reducedMotion ? 1 : (0.45 + 0.55 * Math.sin(this.run.globalTick * 0.09 + i * 1.7));
                ctx.fillStyle = `rgba(248, 250, 252, ${(b.starAlpha || 0.8) * twinkle})`;
                ctx.fillRect(sx, sy, (i % 5 === 0 ? 2 : 1) * P * 0.5, (i % 5 === 0 ? 2 : 1) * P * 0.5);
            }
        }
        if (b.hasMoon) {
            const mx = Math.floor(this.width - 42 * P);
            const my = Math.floor(11 * P);
            ctx.fillStyle = '#fef3c7';
            ctx.fillRect(mx, my, 8 * P, 8 * P);
            ctx.fillStyle = b.skyTop;
            ctx.fillRect(mx + 3 * P, my + P, 5 * P, 5 * P);
        }

        // 3. Hardcore Castle Ceiling Masonry & Wall Arches
        if (b.isCastle) {
            const tilePx = 16 * P;
            const offsetCeil = -Math.floor(((camX * P) % tilePx + tilePx) % tilePx);
            ctx.fillStyle = b.brickDark;
            ctx.fillRect(0, 0, this.width, 6 * P);
            for (let x = offsetCeil; x < this.width + tilePx; x += tilePx) {
                ctx.fillStyle = b.brickBase;
                ctx.fillRect(x + P, P, 14 * P, 4 * P);
                ctx.fillStyle = b.brickBorder;
                ctx.fillRect(x, 6 * P, tilePx, P);
            }
            const archSpan = 96 * P;
            const archOff = -Math.floor((((camX * 0.5) * P) % archSpan + archSpan) % archSpan);
            for (let ax = archOff; ax < this.width + archSpan; ax += archSpan) {
                const ay = floorY - 34 * P;
                ctx.fillStyle = 'rgba(30, 34, 48, 0.55)';
                ctx.fillRect(ax + 4 * P, ay, 18 * P, 34 * P);
                ctx.fillStyle = 'rgba(10, 12, 18, 0.72)';
                ctx.fillRect(ax + 6 * P, ay + 2 * P, 14 * P, 32 * P);
            }
        }

        // 4. Parallax Clouds (0.20x)
        if (b.hasClouds) {
            const cloudSpan = 140 * P;
            const cloudOff = -Math.floor((((camX * 0.20) * P) % cloudSpan + cloudSpan) % cloudSpan);
            for (let i = -1; i < Math.ceil(this.width / cloudSpan) + 2; i++) {
                const cx = cloudOff + i * cloudSpan + 16 * P;
                const cy = (i % 2 === 0 ? 11 : 18) * P;
                ctx.fillStyle = b.cloudBorder;
                ctx.fillRect(cx + 4 * P, cy - P, 16 * P, 9 * P);
                ctx.fillRect(cx - P, cy + 2 * P, 26 * P, 6 * P);
                ctx.fillStyle = b.cloudFill;
                ctx.fillRect(cx + 4 * P, cy, 16 * P, 7 * P);
                ctx.fillRect(cx, cy + 3 * P, 24 * P, 4 * P);
                ctx.fillStyle = b.cloudShade;
                ctx.fillRect(cx + P, cy + 6 * P, 22 * P, P);
            }
        }

        // 5. Parallax SMB1 Hills (0.42x)
        if (b.hasHills) {
            const hillSpan = 130 * P;
            const hillOff = -Math.floor((((camX * 0.42) * P) % hillSpan + hillSpan) % hillSpan);
            for (let i = -1; i < Math.ceil(this.width / hillSpan) + 2; i++) {
                const hx = hillOff + i * hillSpan + 12 * P;
                const big = i % 2 === 0;
                const w = (big ? 34 : 22) * P;
                const h = (big ? 19 : 12) * P;
                ctx.fillStyle = b.hillBorder;
                ctx.fillRect(hx - P, floorY - h + 4 * P, w + 2 * P, h - 4 * P);
                ctx.fillRect(hx + 4 * P, floorY - h, w - 8 * P, 4 * P);
                ctx.fillStyle = b.hillFill;
                ctx.fillRect(hx, floorY - h + 4 * P, w, h - 4 * P);
                ctx.fillRect(hx + 5 * P, floorY - h + P, w - 10 * P, 3 * P);
                ctx.fillStyle = b.hillDark;
                ctx.fillRect(hx + Math.floor(w * 0.35), floorY - Math.floor(h * 0.55), 3 * P, 4 * P);
                if (big) ctx.fillRect(hx + Math.floor(w * 0.62), floorY - Math.floor(h * 0.38), 3 * P, 3 * P);
            }
        }

        // 6. Parallax SMB1 Bushes (0.68x)
        if (b.hasBushes) {
            const bushSpan = 112 * P;
            const bushOff = -Math.floor((((camX * 0.68) * P) % bushSpan + bushSpan) % bushSpan);
            for (let i = -1; i < Math.ceil(this.width / bushSpan) + 2; i++) {
                const bx = bushOff + i * bushSpan + 36 * P;
                const w = (i % 2 === 0 ? 22 : 16) * P;
                const h = 7 * P;
                ctx.fillStyle = b.bushBorder;
                ctx.fillRect(bx - P, floorY - h + 2 * P, w + 2 * P, h - 2 * P);
                ctx.fillRect(bx + 3 * P, floorY - h, w - 6 * P, 2 * P);
                ctx.fillStyle = b.bushFill;
                ctx.fillRect(bx, floorY - h + 2 * P, w, h - 2 * P);
                ctx.fillRect(bx + 4 * P, floorY - h + P, w - 8 * P, P);
                ctx.fillStyle = b.bushLight;
                ctx.fillRect(bx + 5 * P, floorY - h + 2 * P, 3 * P, P);
            }
        }

        // 7. Foreground Scrolling 16x16 Ground Brick Tiles
        const tileW = 16 * P;
        const groundH = this.height - floorY;
        const groundOff = -Math.floor(((camX * P) % tileW + tileW) % tileW);
        ctx.fillStyle = b.groundBase;
        ctx.fillRect(0, floorY, this.width, groundH);
        for (let gx = groundOff; gx < this.width + tileW; gx += tileW) {
            ctx.fillStyle = b.groundTop;
            ctx.fillRect(gx, floorY, tileW - P, 2 * P);
            ctx.fillStyle = b.groundShadow;
            ctx.fillRect(gx + tileW - P, floorY, P, groundH);
            ctx.fillRect(gx, floorY + 6 * P, tileW, P);
            ctx.fillRect(gx + 7 * P, floorY + 2 * P, P, 4 * P);
            ctx.fillRect(gx + 3 * P, floorY + 7 * P, P, groundH - 7 * P);
            ctx.fillRect(gx + 11 * P, floorY + 7 * P, P, groundH - 7 * P);
        }
        if (b.isCastle) {
            const flicker = this.reducedMotion ? 0 : (Math.floor(this.run.globalTick * 0.22) % 2);
            ctx.fillStyle = flicker ? '#f97316' : '#ef4444';
            ctx.fillRect(0, this.height - 2 * P, this.width, 2 * P);
            ctx.fillStyle = '#fde047';
            ctx.fillRect(0, this.height - P, this.width, P);
        }

        // 8. Start Green Warp Pipe
        this.drawWarpPipe(this.startPipeX, 20);

        // 9. Goal Flagpole (before Castle)
        this.drawFlagpole();
    }

    drawWarpPipe(worldX, heightWorld = 20) {
        if (!this.isVisibleX(worldX + 8, 24)) return;
        const ctx = this.ctx;
        const P = this.pixel;
        const sx = this.worldToScreenX(worldX);
        const sy = this.worldToScreenY(0);
        const hPx = heightWorld * P;
        const topY = sy - hPx;

        // Rim lip (18w x 7h)
        ctx.fillStyle = '#052e16';
        ctx.fillRect(sx - 2 * P, topY - P, 20 * P, 9 * P);
        ctx.fillStyle = '#00a800';
        ctx.fillRect(sx - P, topY, 18 * P, 7 * P);
        ctx.fillStyle = '#80d010';
        ctx.fillRect(sx + P, topY + P, 4 * P, 5 * P);
        ctx.fillRect(sx + 7 * P, topY + P, P, 5 * P);
        ctx.fillStyle = '#005800';
        ctx.fillRect(sx + 13 * P, topY, 4 * P, 7 * P);
        ctx.fillStyle = '#a3e635';
        ctx.fillRect(sx - P, topY, 18 * P, P);

        // Pipe shaft (14w)
        const shaftH = Math.max(0, hPx - 7 * P);
        if (shaftH > 0) {
            const shaftY = topY + 7 * P;
            ctx.fillStyle = '#052e16';
            ctx.fillRect(sx, shaftY, 16 * P, shaftH);
            ctx.fillStyle = '#00a800';
            ctx.fillRect(sx + P, shaftY, 14 * P, shaftH);
            ctx.fillStyle = '#80d010';
            ctx.fillRect(sx + 2 * P, shaftY, 3 * P, shaftH);
            ctx.fillRect(sx + 6 * P, shaftY, P, shaftH);
            ctx.fillStyle = '#005800';
            ctx.fillRect(sx + 11 * P, shaftY, 4 * P, shaftH);
        }
    }

    drawFlagpole() {
        const fp = this.flagpole;
        if (!this.isVisibleX(fp.x, 24)) return;
        const ctx = this.ctx;
        const P = this.pixel;
        const sx = this.worldToScreenX(fp.x);
        const sy = this.worldToScreenY(0);
        const topY = sy - fp.height * P;

        // Stone base block (8x8)
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(sx - 3 * P, sy - 8 * P, 8 * P, 8 * P);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(sx - 2 * P, sy - 7 * P, 6 * P, 6 * P);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(sx - 2 * P, sy - 7 * P, 5 * P, P);

        // Pole shaft
        ctx.fillStyle = '#15803d';
        ctx.fillRect(sx, topY, 2 * P, (fp.height - 8) * P);
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(sx, topY, P, (fp.height - 8) * P);

        // Gold finial ball
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(sx - P, topY - 3 * P, 4 * P, 4 * P);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(sx, topY - 2 * P, 2 * P, 2 * P);

        // Triangular pennant sliding down on positive finish
        const dropPx = Math.round(fp.pennantDrop * (fp.height - 18) * P);
        const py = topY + 2 * P + dropPx;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx - 9 * P, py, 9 * P, 6 * P);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(sx - 8 * P, py + P, 7 * P, 4 * P);
        ctx.fillStyle = '#dcfce7';
        ctx.fillRect(sx - 6 * P, py + 2 * P, 3 * P, 2 * P);
    }

    drawSpriteMatrix(matrix, palette, vx, vy, scale = this.pixel, options = {}) {
        const flipX = !!options.flipX;
        const scaleX = options.scaleX == null ? 1 : options.scaleX;
        const scaleY = options.scaleY == null ? 1 : options.scaleY;
        const alpha = options.alpha == null ? 1 : options.alpha;
        const tintColor = options.tintColor || null;

        const rows = matrix.length;
        const cols = matrix[0].length;
        const spriteWidthPx = cols * scale;
        const spriteHeightPx = rows * scale;
        const baseScreenX = this.worldToScreenX(vx) + spriteWidthPx * 0.5;
        const baseScreenY = this.worldToScreenY(vy);

        const ctx = this.ctx;
        ctx.save();
        if (alpha < 1) ctx.globalAlpha = alpha;
        ctx.translate(baseScreenX, baseScreenY);
        ctx.scale((flipX ? -1 : 1) * scaleX, scaleY);
        ctx.translate(-spriteWidthPx * 0.5, -spriteHeightPx);

        for (let r = 0; r < rows; r++) {
            const row = matrix[r];
            for (let c = 0; c < cols; c++) {
                const ch = row[c];
                if (ch !== '.' && palette[ch]) {
                    ctx.fillStyle = tintColor || palette[ch];
                    ctx.fillRect(c * scale, r * scale, scale, scale);
                }
            }
        }
        ctx.restore();
    }

    drawDynamicBlockLight(block, sizeWorld = BLOCK_SIZE) {
        if (block.shattered || block.kind === 'hidden') return;
        const theme = BLOCK_THEMES[block.status] || BLOCK_THEMES.MYSTERY;
        const ctx = this.ctx;
        const centerX = this.worldToScreenX(block.x + sizeWorld / 2);
        const centerY = this.worldToScreenY(block.baseY + (block.bumpOffset || 0) + sizeWorld / 2);
        const baseRadius = 22 * (sizeWorld / BLOCK_SIZE) * this.pixel;
        const [r, g, b] = theme.rgb;
        const alphaBoost = block.used ? 0.06 + (block.glowIntensity || 0) * 0.05 : 0.05;

        const grad = ctx.createRadialGradient(centerX, centerY, this.pixel, centerX, centerY, baseRadius);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${Math.min(0.18, alphaBoost)})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

        ctx.save();
        ctx.fillStyle = grad;
        ctx.fillRect(centerX - baseRadius, centerY - baseRadius, baseRadius * 2, baseRadius * 2);
        ctx.restore();
    }

    drawBlock(block, unitScale = 1, alpha = 1) {
        if (block.shattered) return;
        const ctx = this.ctx;
        const P = this.pixel * unitScale;
        const blockPx = BLOCK_SIZE * P;
        const centerX = this.worldToScreenX(block.x) + blockPx * 0.5;
        const centerY = this.worldToScreenY(block.baseY + (block.bumpOffset || 0)) + blockPx * 0.5;

        ctx.save();
        if (alpha < 1) ctx.globalAlpha = alpha;
        ctx.translate(centerX, centerY);
        ctx.scale(block.scaleX || 1, block.scaleY || 1);
        ctx.translate(-blockPx * 0.5, -blockPx * 0.5);

        // Pre-hit skipped hidden block: subtle dashed silhouette until Mario bumps it
        if (!block.used && block.kind === 'hidden' && !block.isMegaPreHit) {
            ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
            ctx.lineWidth = P;
            ctx.setLineDash([2 * P, 2 * P]);
            ctx.strokeRect(P * 0.5, P * 0.5, 15 * P, 15 * P);
            ctx.restore();
            return;
        }

        // Pre-hit wrong brick block (or merging red fragment): authentic SMB1 running-bond Brick!
        if ((!block.used && block.kind === 'brick') || (block.status === 'red' && !block.isMegaPreHit)) {
            const b = this.biome;
            ctx.fillStyle = b.brickBorder;
            ctx.fillRect(0, 0, 16 * P, 16 * P);
            ctx.fillStyle = b.brickBase;
            ctx.fillRect(P, P, 14 * P, 14 * P);
            ctx.fillStyle = b.brickLight;
            ctx.fillRect(P, P, 14 * P, P);
            ctx.fillRect(P, 5 * P, 14 * P, P);
            ctx.fillRect(P, 9 * P, 14 * P, P);
            ctx.fillRect(P, 13 * P, 14 * P, P);
            ctx.fillStyle = b.brickDark;
            // Mortar lines
            ctx.fillRect(P, 4 * P, 14 * P, P);
            ctx.fillRect(P, 8 * P, 14 * P, P);
            ctx.fillRect(P, 12 * P, 14 * P, P);
            ctx.fillRect(7 * P, P, P, 4 * P);
            ctx.fillRect(3 * P, 5 * P, P, 4 * P);
            ctx.fillRect(11 * P, 5 * P, P, 4 * P);
            ctx.fillRect(7 * P, 9 * P, P, 4 * P);
            ctx.fillRect(3 * P, 13 * P, P, 3 * P);
            ctx.fillRect(11 * P, 13 * P, P, 3 * P);
            ctx.restore();
            return;
        }

        // Empty bumped ?-block or Stone skip block (authentic SMB1 bronze used block / grey stone)
        if (block.used && !block.isMegaPreHit) {
            const t = block.status === 'grey' ? BLOCK_THEMES.grey : USED_BLOCK_THEME;
            ctx.fillStyle = t.border;
            ctx.fillRect(P, 0, 14 * P, 16 * P);
            ctx.fillRect(0, P, 16 * P, 14 * P);
            ctx.fillStyle = t.base;
            ctx.fillRect(P, P, 14 * P, 14 * P);
            ctx.fillStyle = t.light;
            ctx.fillRect(P, P, 13 * P, P);
            ctx.fillRect(P, 2 * P, P, 12 * P);
            ctx.fillStyle = t.dark;
            ctx.fillRect(2 * P, 14 * P, 13 * P, P);
            ctx.fillRect(14 * P, 2 * P, P, 13 * P);
            ctx.fillStyle = t.rivet;
            ctx.fillRect(2 * P, 2 * P, P, P);
            ctx.fillRect(13 * P, 2 * P, P, P);
            ctx.fillRect(2 * P, 13 * P, P, P);
            ctx.fillRect(13 * P, 13 * P, P, P);
            ctx.restore();
            return;
        }

        // Classic Golden SMB1 ? Block (pre-hit or giant mega pre-hit)
        const theme = BLOCK_THEMES.MYSTERY;
        const pulseIdx = Math.floor(this.run.globalTick / 12) % theme.pulseBase.length;
        const mainFill = theme.pulseBase[pulseIdx];

        ctx.fillStyle = theme.border;
        ctx.fillRect(P, 0, 14 * P, 16 * P);
        ctx.fillRect(0, P, 16 * P, 14 * P);
        ctx.fillStyle = mainFill;
        ctx.fillRect(P, P, 14 * P, 14 * P);

        ctx.fillStyle = theme.light;
        ctx.fillRect(P, P, 13 * P, P);
        ctx.fillRect(P, 2 * P, P, 12 * P);

        ctx.fillStyle = theme.dark;
        ctx.fillRect(2 * P, 14 * P, 13 * P, P);
        ctx.fillRect(14 * P, 2 * P, P, 13 * P);

        ctx.fillStyle = theme.rivet;
        ctx.fillRect(2 * P, 2 * P, P, P);
        ctx.fillRect(13 * P, 2 * P, P, P);
        ctx.fillRect(2 * P, 13 * P, P, P);
        ctx.fillRect(13 * P, 13 * P, P, P);

        for (let r = 0; r < 16; r++) {
            const row = QUESTION_MARK_PIXELS[r];
            for (let c = 0; c < 16; c++) {
                const ch = row[c];
                if (ch === 'W') {
                    ctx.fillStyle = '#fffbeb';
                    ctx.fillRect(c * P, r * P, P, P);
                } else if (ch === 'd') {
                    ctx.fillStyle = theme.dark;
                    ctx.fillRect(c * P, r * P, P, P);
                }
            }
        }

        ctx.restore();
    }

    drawMergingBlocks() {
        const p = clamp(this.finale.timer / this.finale.mergeDuration, 0, 1);
        const ease = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        const targetX = this.megaBlock.x;
        const targetY = this.megaBlock.baseY;
        const megaUnit = MEGA_BLOCK_SIZE / BLOCK_SIZE;

        for (let i = 0; i < this.finale.mergeFragments.length; i++) {
            const frag = this.finale.mergeFragments[i];
            const arc = -Math.sin(p * Math.PI) * (8 + (i % 3) * 3);
            const curX = frag.startX + (targetX - frag.startX) * ease;
            const curY = frag.startY + (targetY - frag.startY) * ease + arc;
            const unitScale = 1 + ease * (megaUnit - 1);
            const status = p > 0.72 ? this.megaBlock.status : frag.outcome;
            const alpha = p > 0.75 ? clamp(1 - (p - 0.75) / 0.25, 0.2, 1) : 0.92;
            this.drawBlock(
                {
                    x: curX,
                    baseY: curY,
                    bumpOffset: 0,
                    scaleX: 1,
                    scaleY: 1,
                    kind: status === 'red' ? 'brick' : 'question',
                    used: status !== 'red',
                    status,
                    isMegaPreHit: p > 0.65
                },
                unitScale,
                alpha
            );
        }

        if (p > 0.55) {
            const revealAlpha = clamp((p - 0.55) / 0.45, 0, 1);
            this.drawBlock(
                {
                    x: targetX,
                    baseY: targetY,
                    bumpOffset: 0,
                    scaleX: 0.85 + 0.15 * revealAlpha,
                    scaleY: 0.85 + 0.15 * revealAlpha,
                    kind: 'question',
                    used: false,
                    status: this.megaBlock.status,
                    isMegaPreHit: true
                },
                megaUnit,
                revealAlpha
            );
        }
    }

    drawCastle() {
        const c = this.castle;
        if (!this.isVisibleX(c.x + c.width / 2, Math.max(60, c.width / 2 + 24))) return;
        if (c.variant === 'big') {
            this.drawBigCastle();
        } else {
            this.drawSmallCastle();
        }
    }

    drawSmallCastle() {
        const c = this.castle;
        const ctx = this.ctx;
        const P = this.pixel;
        const sx = this.worldToScreenX(c.x);
        const sy = this.worldToScreenY(0);

        const brickBase = '#c2593f';
        const brickLight = '#e07a5f';
        const brickDark = '#7c2d12';
        const border = '#1e1b4b';
        const archDark = '#090d16';

        ctx.save();

        const poleX = sx + 22 * P;
        const poleTopY = sy - 54 * P;
        const poleBottomY = sy - 38 * P;
        const flagPalettes = {
            yellow: { fill: '#facc15', light: '#fef08a', finial: '#facc15' },
            green: { fill: '#34d399', light: '#a7f3d0', finial: '#34d399' },
            red: { fill: '#f43f5e', light: '#fecdd3', finial: '#fb7185' },
            grey: { fill: '#94a3b8', light: '#cbd5e1', finial: '#94a3b8' }
        };
        const fp = flagPalettes[c.flagColor] || flagPalettes.yellow;

        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(poleX, poleTopY, P, poleBottomY - poleTopY);
        ctx.fillStyle = fp.finial;
        ctx.fillRect(poleX - P, poleTopY - P, 3 * P, 2 * P);

        if (c.flagRaise > 0.02) {
            const flagY = poleBottomY - Math.round(c.flagRaise * 11 * P) - 5 * P;
            const wave = c.flagSettled ? (Math.floor(c.flagWaveTimer) % 2) : 0;
            ctx.fillStyle = fp.fill;
            ctx.fillRect(poleX + P, flagY, 6 * P, 5 * P);
            ctx.fillRect(poleX + 7 * P, flagY + wave * P, 2 * P, 4 * P);
            ctx.fillStyle = fp.light;
            ctx.fillRect(poleX + 2 * P, flagY + P, 4 * P, 2 * P);
        }

        const chimX = sx + 30 * P;
        const chimY = sy - 44 * P;
        ctx.fillStyle = border;
        ctx.fillRect(chimX - P, chimY - P, 6 * P, 7 * P);
        ctx.fillStyle = brickDark;
        ctx.fillRect(chimX, chimY, 4 * P, 6 * P);
        ctx.fillStyle = brickBase;
        ctx.fillRect(chimX - P, chimY - P, 6 * P, 2 * P);

        const upX = sx + 9 * P;
        const upY = sy - 38 * P;
        const upW = 26 * P;
        const upH = 16 * P;
        ctx.fillStyle = border;
        ctx.fillRect(upX - P, upY - P, upW + 2 * P, upH + 2 * P);
        ctx.fillStyle = brickBase;
        ctx.fillRect(upX, upY, upW, upH);

        for (let i = 0; i < 4; i++) {
            const bx = upX + i * 7 * P;
            ctx.fillStyle = border;
            ctx.fillRect(bx - P, upY - 4 * P, 5 * P + 2 * P, 4 * P);
            ctx.fillStyle = brickLight;
            ctx.fillRect(bx, upY - 3 * P, 5 * P, 3 * P);
        }

        ctx.fillStyle = archDark;
        ctx.fillRect(upX + 5 * P, upY + 4 * P, 4 * P, 7 * P);
        ctx.fillRect(upX + 17 * P, upY + 4 * P, 4 * P, 7 * P);

        const loX = sx;
        const loY = sy - 22 * P;
        const loW = 44 * P;
        const loH = 22 * P;
        ctx.fillStyle = border;
        ctx.fillRect(loX - P, loY - P, loW + 2 * P, loH + 2 * P);
        ctx.fillStyle = brickBase;
        ctx.fillRect(loX, loY, loW, loH);

        for (let i = 0; i < 5; i++) {
            const bx = loX + i * 9 * P;
            ctx.fillStyle = border;
            ctx.fillRect(bx - P, loY - 4 * P, 6 * P + 2 * P, 4 * P);
            ctx.fillStyle = brickLight;
            ctx.fillRect(bx, loY - 3 * P, 6 * P, 3 * P);
        }

        ctx.fillStyle = brickDark;
        for (let row = 1; row <= 4; row++) {
            const ry = loY + row * 4 * P;
            ctx.fillRect(loX + P, ry, loW - 2 * P, P);
        }
        ctx.fillStyle = brickLight;
        ctx.fillRect(loX + P, loY + P, loW - 2 * P, P);

        const doorX = sx + 16 * P;
        const doorY = sy - 15 * P;
        const doorW = 12 * P;
        const doorH = 15 * P;
        ctx.fillStyle = border;
        ctx.fillRect(doorX - P, doorY - P, doorW + 2 * P, doorH + P);
        ctx.fillStyle = archDark;
        ctx.fillRect(doorX + P, doorY, doorW - 2 * P, 2 * P);
        ctx.fillRect(doorX, doorY + 2 * P, doorW, doorH - 2 * P);

        if (c.doorGlow > 0.02) {
            ctx.save();
            ctx.globalAlpha = c.doorGlow * 0.55;
            ctx.fillStyle = '#fef08a';
            ctx.fillRect(doorX + P, doorY + 2 * P, doorW - 2 * P, doorH - 2 * P);
            ctx.restore();
        } else if (!this.verdict.hasVictory) {
            const liftCells = this.goomba.visible ? Math.round(this.goomba.alpha * 7) : 0;
            const grateH = Math.max(3, (doorH / P) - 2 - liftCells) * P;
            ctx.fillStyle = '#475569';
            for (let bar = 2; bar <= 9; bar += 3) {
                ctx.fillRect(doorX + bar * P, doorY + 2 * P, P, grateH);
            }
            if (grateH >= 5 * P) {
                ctx.fillRect(doorX, doorY + 2 * P + Math.min(4 * P, grateH - P), doorW, P);
            }
            ctx.fillRect(doorX, doorY + 2 * P + grateH - P, doorW, P);
        }

        ctx.restore();
    }

    drawBigCastle() {
        const c = this.castle;
        const ctx = this.ctx;
        const P = this.pixel;
        const sx = this.worldToScreenX(c.x);
        const sy = this.worldToScreenY(0);

        const brickBase = '#8b4338';
        const brickLight = '#c46b56';
        const brickDark = '#52221b';
        const stoneBase = '#64748b';
        const stoneLight = '#cbd5e1';
        const stoneDark = '#334155';
        const border = '#0b0e17';
        const archDark = '#070a12';

        const flagPalettes = {
            yellow: { fill: '#facc15', light: '#fef08a', finial: '#facc15' },
            green: { fill: '#34d399', light: '#a7f3d0', finial: '#34d399' },
            red: { fill: '#f43f5e', light: '#fecdd3', finial: '#fb7185' },
            grey: { fill: '#94a3b8', light: '#cbd5e1', finial: '#94a3b8' }
        };
        const fp = flagPalettes[c.flagColor] || flagPalettes.yellow;
        const wave = c.flagSettled ? (Math.floor(c.flagWaveTimer) % 2) : 0;

        const isAngry = !!(this.boss && this.boss.visible);
        const winGlowAlpha = c.doorGlow > 0.02
            ? Math.min(0.75, c.doorGlow * 0.72)
            : (isAngry ? Math.min(0.68, this.boss.alpha * 0.65) : 0);
        const winGlowColor = c.doorGlow > 0.02 ? '#fde047' : '#ef4444';

        ctx.save();

        // Central Flagpole proportioned for compact diorama (-66 .. -54)
        const poleX = sx + 38 * P;
        const poleTopY = sy - 66 * P;
        const poleBottomY = sy - 54 * P;
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(poleX, poleTopY, P, poleBottomY - poleTopY);
        ctx.fillStyle = fp.finial;
        ctx.fillRect(poleX - P, poleTopY - P, 3 * P, 2 * P);

        if (c.flagRaise > 0.02) {
            const flagY = poleBottomY - Math.round(c.flagRaise * 6 * P) - 6 * P;
            ctx.fillStyle = fp.fill;
            ctx.fillRect(poleX + P, flagY, 7 * P, 5 * P);
            ctx.fillRect(poleX + 8 * P, flagY + wave * P, 2 * P, 4 * P);
            ctx.fillStyle = fp.light;
            ctx.fillRect(poleX + 2 * P, flagY + P, 4 * P, 2 * P);
        }

        const turretPoleXs = [sx + 7 * P, sx + 69 * P];
        for (const tpx of turretPoleXs) {
            const tpTop = sy - 38 * P;
            const tpBot = sy - 30 * P;
            ctx.fillStyle = '#cbd5e1';
            ctx.fillRect(tpx, tpTop, P, tpBot - tpTop);
            ctx.fillStyle = fp.finial;
            ctx.fillRect(tpx, tpTop - P, P, P);
            ctx.fillStyle = fp.fill;
            ctx.fillRect(tpx + P, tpTop + wave * P, 4 * P, 3 * P);
        }

        const chimX = sx + 57 * P;
        const chimY = sy - 49 * P;
        ctx.fillStyle = border;
        ctx.fillRect(chimX - P, chimY - P, 6 * P, 8 * P);
        ctx.fillStyle = brickDark;
        ctx.fillRect(chimX, chimY, 4 * P, 7 * P);
        ctx.fillStyle = stoneLight;
        ctx.fillRect(chimX - P, chimY - P, 6 * P, 2 * P);

        // Middle Keep (52w x 18h: y-42 .. y-24)
        const mkX = sx + 12 * P;
        const mkY = sy - 42 * P;
        const mkW = 52 * P;
        const mkH = 18 * P;
        ctx.fillStyle = border;
        ctx.fillRect(mkX - P, mkY - P, mkW + 2 * P, mkH + 2 * P);
        ctx.fillStyle = brickBase;
        ctx.fillRect(mkX, mkY, mkW, mkH);

        for (const offset of [0, 5]) {
            const bx = mkX + offset * P;
            ctx.fillStyle = border;
            ctx.fillRect(bx - P, mkY - 4 * P, 6 * P, 4 * P);
            ctx.fillStyle = brickLight;
            ctx.fillRect(bx, mkY - 3 * P, 4 * P, 3 * P);
            ctx.fillStyle = stoneLight;
            ctx.fillRect(bx, mkY - 3 * P, 4 * P, P);
        }

        // Upper Spire (30w x 12h: y-54 .. y-42)
        const spX = sx + 23 * P;
        const spY = sy - 54 * P;
        const spW = 30 * P;
        const spH = 12 * P;
        ctx.fillStyle = border;
        ctx.fillRect(spX - P, spY - P, spW + 2 * P, spH + 2 * P);
        ctx.fillStyle = brickBase;
        ctx.fillRect(spX, spY, spW, spH);

        for (let i = 0; i < 4; i++) {
            const bx = spX + i * 8 * P;
            ctx.fillStyle = border;
            ctx.fillRect(bx - P, spY - 4 * P, 8 * P, 4 * P);
            ctx.fillStyle = brickLight;
            ctx.fillRect(bx, spY - 3 * P, 6 * P, 3 * P);
            ctx.fillStyle = stoneLight;
            ctx.fillRect(bx, spY - 3 * P, 6 * P, P);
        }

        const drawCastleWindow = (wx, wy, ww, wh) => {
            ctx.fillStyle = border;
            ctx.fillRect(wx - P, wy - P, ww + 2 * P, wh + 2 * P);
            ctx.fillStyle = archDark;
            ctx.fillRect(wx + P, wy, ww - 2 * P, 2 * P);
            ctx.fillRect(wx, wy + 2 * P, ww, wh - 2 * P);
            if (winGlowAlpha > 0) {
                ctx.save();
                ctx.globalAlpha = winGlowAlpha;
                ctx.fillStyle = winGlowColor;
                ctx.fillRect(wx + P, wy + 2 * P, ww - 2 * P, wh - 3 * P);
                ctx.restore();
            }
        };

        drawCastleWindow(spX + 12 * P, spY + 3 * P, 6 * P, 7 * P);
        drawCastleWindow(mkX + 4 * P, mkY + 4 * P, 5 * P, 8 * P);
        drawCastleWindow(mkX + 43 * P, mkY + 4 * P, 5 * P, 8 * P);

        // Central Lower Rampart Wall (48w x 24h)
        const loX = sx + 14 * P;
        const loY = sy - 24 * P;
        const loW = 48 * P;
        const loH = 24 * P;
        ctx.fillStyle = border;
        ctx.fillRect(loX - P, loY - P, loW + 2 * P, loH + 2 * P);
        ctx.fillStyle = brickBase;
        ctx.fillRect(loX, loY, loW, loH);

        for (const offset of [2, 11, 21, 31, 40]) {
            const bx = loX + offset * P;
            ctx.fillStyle = border;
            ctx.fillRect(bx - P, loY - 4 * P, 8 * P, 4 * P);
            ctx.fillStyle = brickLight;
            ctx.fillRect(bx, loY - 3 * P, 6 * P, 3 * P);
            ctx.fillStyle = stoneLight;
            ctx.fillRect(bx, loY - 3 * P, 6 * P, P);
        }

        ctx.fillStyle = brickDark;
        for (let row = 1; row <= 4; row++) {
            ctx.fillRect(loX + P, loY + row * 5 * P, loW - 2 * P, P);
        }

        // Twin Flanking Wing Bastions
        const basY = sy - 28 * P;
        const basW = 14 * P;
        const basH = 28 * P;
        for (const bx0 of [sx, sx + 62 * P]) {
            ctx.fillStyle = border;
            ctx.fillRect(bx0 - P, basY - P, basW + 2 * P, basH + 2 * P);
            ctx.fillStyle = brickBase;
            ctx.fillRect(bx0, basY, basW, basH);
            for (let i = 0; i < 3; i++) {
                const mx = bx0 + i * 5 * P;
                ctx.fillStyle = border;
                ctx.fillRect(mx - P, basY - 4 * P, 6 * P, 4 * P);
                ctx.fillStyle = brickLight;
                ctx.fillRect(mx, basY - 3 * P, 4 * P, 3 * P);
            }
            ctx.fillStyle = archDark;
            ctx.fillRect(bx0 + 6 * P, basY + 7 * P, 2 * P, 9 * P);
        }

        // Grand Arched Gateway
        const doorX = sx + 29 * P;
        const doorY = sy - 19 * P;
        const doorW = 18 * P;
        const doorH = 19 * P;
        ctx.fillStyle = border;
        ctx.fillRect(doorX - 2 * P, doorY - 2 * P, doorW + 4 * P, doorH + 2 * P);
        ctx.fillStyle = stoneBase;
        ctx.fillRect(doorX - P, doorY - P, doorW + 2 * P, doorH + P);
        ctx.fillStyle = archDark;
        ctx.fillRect(doorX + 3 * P, doorY, doorW - 6 * P, P);
        ctx.fillRect(doorX + P, doorY + P, doorW - 2 * P, 2 * P);
        ctx.fillRect(doorX, doorY + 3 * P, doorW, doorH - 3 * P);

        if (c.doorGlow > 0.02) {
            ctx.save();
            ctx.globalAlpha = c.doorGlow * 0.62;
            ctx.fillStyle = '#fef08a';
            ctx.fillRect(doorX + P, doorY + 3 * P, doorW - 2 * P, doorH - 3 * P);
            ctx.restore();
        } else if (!this.verdict.hasVictory) {
            const emergeAlpha = isAngry ? this.boss.alpha : (this.goomba.visible ? this.goomba.alpha : 0);
            const liftCells = Math.round(emergeAlpha * 11);
            const grateH = Math.max(3, (doorH / P) - 3 - liftCells) * P;
            ctx.fillStyle = '#475569';
            for (let bar = 3; bar <= 14; bar += 4) {
                ctx.fillRect(doorX + bar * P, doorY + 3 * P, P, grateH);
            }
            ctx.fillRect(doorX, doorY + 3 * P + grateH - P, doorW, P);
        }

        const flicker = this.reducedMotion ? 0 : (Math.floor(this.run.globalTick * 0.22) % 2);
        for (const tx of [sx + 24 * P, sx + 50 * P]) {
            const ty = sy - 17 * P;
            ctx.fillStyle = stoneDark;
            ctx.fillRect(tx, ty + 2 * P, 2 * P, 3 * P);
            ctx.fillStyle = '#f97316';
            ctx.fillRect(tx, ty - flicker * P, 2 * P, (2 + flicker) * P);
            ctx.fillStyle = '#fde047';
            ctx.fillRect(tx, ty + P - flicker * P, P, P);
        }

        ctx.restore();
    }

    render() {
        const ctx = this.ctx;
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.clearRect(0, 0, this.width, this.height);

        this.drawEnvironment();

        for (const b of this.blocks) {
            if (this.isVisibleX(b.x, 48)) this.drawDynamicBlockLight(b);
        }
        if (this.megaBlock.visible && this.isVisibleX(this.megaBlock.x, 64)) {
            this.drawDynamicBlockLight(this.megaBlock, MEGA_BLOCK_SIZE);
        }

        this.drawCastle();

        for (const sp of this.smokePuffs) {
            const sx = this.worldToScreenX(sp.x);
            if (sx < -this.pixel * 8 || sx > this.width + this.pixel * 8) continue;
            const sy = this.worldToScreenY(sp.y);
            const P = this.pixel;
            const sz = sp.size * P;
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(0.85, sp.life * 0.85));
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(sx - P, sy - P, sz + 2 * P, sz + 2 * P);
            ctx.fillStyle = sp.color;
            ctx.fillRect(sx, sy, sz, sz);
            ctx.restore();
        }

        for (const m of this.mushrooms) {
            if (!this.isVisibleX(m.x, 24)) continue;
            const parentBlock = this.findBlock(m.blockIndex);
            const blockBump = parentBlock ? parentBlock.bumpOffset : 0;
            const emergeOffset = (1 - m.riseProgress) * (BLOCK_SIZE - 2);
            const bobOffset = (m.riseProgress >= 1 && m.hopOffset === 0) ? Math.sin(m.bobAngle) * 1.4 : 0;
            const drawY = m.baseY + emergeOffset + m.hopOffset + bobOffset + blockBump;
            const isBlinking = m.blinkTimer > 98;
            const shroomMatrix = isBlinking ? MUSHROOM_MATRIX_BLINK : MUSHROOM_MATRIX_OPEN;

            ctx.save();
            if (m.riseProgress < 1 && parentBlock) {
                const clipBottomY = this.worldToScreenY(parentBlock.baseY + blockBump);
                ctx.beginPath();
                ctx.rect(0, 0, this.width, clipBottomY);
                ctx.clip();
            }
            this.drawSpriteMatrix(shroomMatrix, MUSHROOM_PALETTE, m.x, drawY, this.pixel, {
                scaleX: m.scaleX,
                scaleY: m.scaleY
            });
            ctx.restore();
        }

        for (const st of this.stars) {
            if (!this.isVisibleX(st.x, 20)) continue;
            const pal = STAR_PALETTE_FRAMES[Math.floor(st.frameTimer) % STAR_PALETTE_FRAMES.length];
            const drawY = st.riseProgress < 1 ? st.baseY + (1 - st.riseProgress) * 12 : st.y;
            this.drawSpriteMatrix(STAR_MATRIX, pal, st.x, drawY, this.pixel, {
                alpha: clamp(st.life, 0, 1)
            });
        }

        for (const c of this.coins) {
            if (c.delay > 0) continue;
            if (this.isVisibleX(c.x, 14)) {
                this.drawSpriteMatrix(COIN_FRAMES[c.frameIndex], COIN_PALETTE, c.x, c.y, this.pixel);
            }
        }

        for (const br of this.brickDebris) {
            if (!this.isVisibleX(br.x, 16)) continue;
            const sx = this.worldToScreenX(br.x);
            const sy = this.worldToScreenY(br.y);
            const P = this.pixel;
            ctx.save();
            ctx.translate(sx + 3 * P, sy + 3 * P);
            ctx.rotate((Math.floor(br.rotTimer / 3) % 4) * (Math.PI * 0.5));
            ctx.fillStyle = this.biome.brickBorder;
            ctx.fillRect(-3 * P, -3 * P, 6 * P, 6 * P);
            ctx.fillStyle = this.biome.brickBase;
            ctx.fillRect(-2 * P, -2 * P, 4 * P, 4 * P);
            ctx.fillStyle = this.biome.brickLight;
            ctx.fillRect(-2 * P, -2 * P, 3 * P, P);
            ctx.restore();
        }

        for (const sw of this.shockwaves) {
            if (!this.isVisibleX(sw.x, sw.size + 12)) continue;
            const sx = this.worldToScreenX(sw.x - sw.size / 2);
            const sy = this.worldToScreenY(sw.y - sw.size / 2);
            const pxSize = Math.floor(sw.size * this.pixel);
            ctx.save();
            ctx.globalAlpha = Math.max(0, sw.alpha);
            ctx.strokeStyle = sw.color;
            ctx.lineWidth = this.pixel * 1.5;
            ctx.strokeRect(sx, sy, pxSize, pxSize);
            ctx.restore();
        }

        for (const b of this.blocks) {
            if (this.isVisibleX(b.x, 20)) this.drawBlock(b);
        }

        if (this.finale.phase === 'MERGE') {
            this.drawMergingBlocks();
        } else if (this.megaBlock.visible && this.isVisibleX(this.megaBlock.x, 40)) {
            this.drawBlock(
                {
                    x: this.megaBlock.x,
                    baseY: this.megaBlock.baseY,
                    bumpOffset: this.megaBlock.bumpOffset,
                    scaleX: this.megaBlock.scaleX,
                    scaleY: this.megaBlock.scaleY,
                    kind: 'question',
                    used: !!this.megaBlock.hit,
                    status: this.megaBlock.status,
                    isMegaPreHit: !this.megaBlock.hit
                },
                MEGA_BLOCK_SIZE / BLOCK_SIZE,
                1
            );
        }

        for (const fl of this.impactFlashes) {
            if (!this.isVisibleX(fl.x, fl.width + 8)) continue;
            const sx = this.worldToScreenX(fl.x - (fl.width * fl.life) / 2);
            const sy = this.worldToScreenY(fl.y);
            const wPx = Math.floor(fl.width * fl.life * this.pixel);
            ctx.save();
            ctx.globalAlpha = Math.max(0, fl.life);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(sx, sy - this.pixel, wPx, this.pixel * 2);
            ctx.fillStyle = fl.color;
            ctx.fillRect(sx - this.pixel * 2, sy, wPx + this.pixel * 4, this.pixel);
            ctx.restore();
        }

        for (const tr of this.marioTrails) {
            if (!this.isVisibleX(tr.x, 18)) continue;
            this.drawSpriteMatrix(tr.sprite, PALETTE, tr.x, tr.y, this.pixel, {
                flipX: tr.facing === -1,
                scaleX: tr.scaleX,
                scaleY: tr.scaleY,
                alpha: tr.alpha,
                tintColor: tr.tint || '#38bdf8'
            });
        }

        if (this.princess.visible) {
            const pSprite = this.princess.y < -1
                ? PRINCESS_SPRITES.hop
                : (Math.floor(this.princess.animTimer) % 2 === 0 ? PRINCESS_SPRITES.walk1 : PRINCESS_SPRITES.walk2);
            this.drawSpriteMatrix(pSprite, PRINCESS_PALETTE, this.princess.x, this.princess.y, this.pixel, {
                flipX: true,
                scaleX: this.princess.scaleX,
                scaleY: this.princess.scaleY,
                alpha: this.princess.alpha
            });
        }

        if (this.overlay) this.overlay.dataset.finalePhase = this.finale.phase;

        if (this.goomba.visible) {
            if (this.overlay) this.overlay.dataset.goombaVisible = 'true';
            const gSprite = Math.floor(this.goomba.animTimer) % 2 === 0
                ? GOOMBA_SPRITES.walk1
                : GOOMBA_SPRITES.walk2;
            this.drawSpriteMatrix(gSprite, GOOMBA_PALETTE, this.goomba.x, this.goomba.y, this.pixel, {
                scaleX: this.goomba.scaleX,
                scaleY: this.goomba.scaleY,
                alpha: this.goomba.alpha
            });
        }

        if (this.boss.visible) {
            if (this.overlay) this.overlay.dataset.bossVisible = 'true';
            const bossSprite = this.boss.pose === 'fire'
                ? BOSS_SPRITES.fire
                : (Math.floor(this.boss.animTimer) % 2 === 0 ? BOSS_SPRITES.stand1 : BOSS_SPRITES.stand2);
            this.drawSpriteMatrix(bossSprite, BOSS_PALETTE, this.boss.x, this.boss.y, this.pixel, {
                scaleX: this.boss.scaleX,
                scaleY: this.boss.scaleY,
                alpha: this.boss.alpha
            });
        }

        let marioMatrix = MARIO_SPRITES.run1;
        if (this.mario.state === 'DYING') {
            marioMatrix = MARIO_SPRITES.dead;
        } else if (this.mario.state === 'GONE') {
            marioMatrix = null;
        } else if (this.mario.state === 'PIPE_EMERGE') {
            marioMatrix = MARIO_SPRITES.idle;
        } else if (this.mario.state === 'JUMPING') {
            marioMatrix = this.mario.vy < 0.25 ? MARIO_SPRITES.jump : MARIO_SPRITES.fall;
        } else if (this.mario.state === 'FINISHED') {
            if (this.overlay) this.overlay.dataset.marioPose = this.mario.pose;
            if (this.mario.pose === 'dead') marioMatrix = MARIO_SPRITES.dead;
            else if (this.mario.pose === 'shrug') marioMatrix = MARIO_SPRITES.shrug;
            else if (this.mario.pose === 'sit1') marioMatrix = MARIO_SPRITES.sit1;
            else if (this.mario.pose === 'sit2') marioMatrix = MARIO_SPRITES.sit2;
            else marioMatrix = MARIO_SPRITES.idle;
        } else {
            if (this.mario.animFrame === 0) marioMatrix = MARIO_SPRITES.run1;
            else if (this.mario.animFrame === 1) marioMatrix = MARIO_SPRITES.run2;
            else marioMatrix = MARIO_SPRITES.run3;
        }

        if (marioMatrix) {
            ctx.save();
            if (this.mario.state === 'PIPE_EMERGE') {
                const pipeTopScreenY = this.worldToScreenY(-20);
                ctx.beginPath();
                ctx.rect(0, 0, this.width, pipeTopScreenY);
                ctx.clip();
                // Draw Mario emerging from inside the pipe, then redraw pipe lip above him
                this.drawSpriteMatrix(marioMatrix, PALETTE, this.mario.x, this.mario.y, this.pixel, {
                    flipX: this.mario.facing === -1,
                    scaleX: this.mario.scaleX,
                    scaleY: this.mario.scaleY
                });
                ctx.restore();
                this.drawWarpPipe(this.startPipeX, 20);
            } else {
                const starTint = (this.mario.starTimer > 0 && Math.floor(this.run.globalTick / 3) % 2 === 0)
                    ? '#fde047'
                    : null;
                this.drawSpriteMatrix(marioMatrix, PALETTE, this.mario.x, this.mario.y, this.pixel, {
                    flipX: this.mario.facing === -1,
                    scaleX: this.mario.scaleX,
                    scaleY: this.mario.scaleY,
                    tintColor: starTint
                });
                ctx.restore();
            }
        }

        if (this.fireShot && this.isVisibleX(this.fireShot.x + 8, 28)) {
            const fs = this.fireShot;
            const glowX = this.worldToScreenX(fs.x + 6);
            const glowY = this.worldToScreenY(fs.y - 5);
            const glowR = 12 * this.pixel;
            const fireGlow = ctx.createRadialGradient(glowX, glowY, this.pixel, glowX, glowY, glowR);
            fireGlow.addColorStop(0, 'rgba(255, 251, 235, 0.55)');
            fireGlow.addColorStop(0.4, 'rgba(249, 115, 22, 0.35)');
            fireGlow.addColorStop(1, 'rgba(239, 68, 68, 0)');
            ctx.save();
            ctx.fillStyle = fireGlow;
            ctx.fillRect(glowX - glowR, glowY - glowR, glowR * 2, glowR * 2);
            ctx.restore();

            const fsFrame = FIRE_SHOT_FRAMES[Math.floor(fs.frameTimer) % FIRE_SHOT_FRAMES.length];
            this.drawSpriteMatrix(fsFrame, FIRE_SHOT_PALETTE, fs.x, fs.y, this.pixel);
        }

        for (const h of this.hearts) {
            if (!this.isVisibleX(h.x, 12)) continue;
            this.drawSpriteMatrix(HEART_MATRIX, HEART_PALETTE, h.x, h.y, this.pixel, {
                alpha: clamp(h.life, 0, 1)
            });
        }

        for (const z of this.sleepZs) {
            if (!this.isVisibleX(z.x, 12)) continue;
            this.drawSpriteMatrix(
                z.large ? SLEEP_Z_LARGE : SLEEP_Z_SMALL,
                SLEEP_Z_PALETTE,
                z.x,
                z.y,
                this.pixel,
                { alpha: clamp(z.life, 0, 1) }
            );
        }

        for (const p of this.particles) {
            const sx = this.worldToScreenX(p.x);
            if (sx < -this.pixel * 4 || sx > this.width + this.pixel * 4) continue;
            const sy = this.worldToScreenY(p.y);
            ctx.save();
            ctx.globalAlpha = Math.max(0, p.life);
            ctx.fillStyle = p.color;
            ctx.fillRect(sx, sy, p.size * this.pixel, p.size * this.pixel);
            ctx.restore();
        }

        for (const ft of this.floatingTexts) {
            const sx = this.worldToScreenX(ft.x);
            if (sx < -this.pixel * 40 || sx > this.width + this.pixel * 40) continue;
            const sy = this.worldToScreenY(ft.y);
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, ft.life));
            ctx.font = `800 ${Math.max(9, this.pixel * 4.5)}px 'Space Grotesk', system-ui, -apple-system, sans-serif`;
            ctx.textAlign = 'center';
            ctx.fillStyle = '#000000';
            ctx.fillText(ft.text, sx + 1, sy + 1);
            ctx.fillStyle = ft.color;
            ctx.fillText(ft.text, sx, sy);
            ctx.restore();
        }

        for (const ep of this.eloPops) {
            const sx = this.worldToScreenX(ep.x);
            if (sx < -this.pixel * 64 || sx > this.width + this.pixel * 64) continue;
            const sy = Math.max(18, this.worldToScreenY(ep.y));
            const p = clamp(ep.age / ep.duration, 0, 1);
            let scale = 1;
            if (ep.age < 4.2) {
                scale = 0.4 + (ep.age / 4.2) * 0.78;
            } else if (ep.age < 9.0) {
                scale = 1.18 - ((ep.age - 4.2) / 4.8) * 0.18;
            }
            const alpha = p > 0.68 ? clamp(1 - (p - 0.68) / 0.32, 0, 1) : 1;
            const fontSize = ep.isMega ? 20 : 16;
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.translate(sx, sy);
            ctx.scale(scale, scale);
            ctx.font = `900 ${fontSize}px 'Space Grotesk', system-ui, -apple-system, 'Segoe UI', sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineJoin = 'round';
            ctx.miterLimit = 2;
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = 'rgba(6, 8, 14, 0.94)';
            ctx.strokeText(ep.text, 0, 0);
            ctx.fillStyle = ep.color;
            ctx.fillText(ep.text, 0, 0);
            if (ep.subLabel) {
                const subFont = 9;
                const subY = Math.round(fontSize * 0.68);
                ctx.font = `800 ${subFont}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
                ctx.lineWidth = 2.5;
                ctx.strokeText(ep.subLabel, 0, subY);
                ctx.fillStyle = ep.isMega ? ep.color : '#fef08a';
                ctx.fillText(ep.subLabel, 0, subY);
            }
            ctx.restore();
        }

        // NES Pixel-Stepped Circular Iris Wipe Reveal (0..13 frames)
        if (this.intro.active && this.intro.timer < this.intro.irisDuration) {
            const p = clamp(this.intro.timer / this.intro.irisDuration, 0, 1);
            const ease = 1 - Math.pow(1 - p, 2);
            const cx = this.worldToScreenX(this.startPipeX + 8);
            const cy = this.worldToScreenY(-16);
            const maxR = Math.hypot(this.width, this.height);
            const r = Math.max(8, ease * maxR);
            ctx.save();
            ctx.fillStyle = '#04050a';
            ctx.beginPath();
            ctx.rect(0, 0, this.width, this.height);
            ctx.arc(cx, cy, r, 0, Math.PI * 2, true);
            ctx.fill();
            ctx.restore();
        }
    }

    drawStatic() {
        const ctx = this.ctx;
        if (!ctx) return;
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.clearRect(0, 0, this.width, this.height);
        this.drawEnvironment();

        const count = this.items.length;
        const available = Math.max(120, this.width - 48);
        const maxCols = Math.min(count, 16);
        const P = this.pixel;
        const blockPx = P * 12;
        const gap = Math.max(4, P * 3);
        const cols = Math.max(1, Math.min(count, Math.floor((available + gap) / (blockPx + gap))));
        const totalW = cols * blockPx + (cols - 1) * gap;
        const startX = Math.floor((this.width - totalW) / 2);
        const startY = Math.max(20, this.floorY - 76);

        for (let i = 0; i < Math.min(count, cols); i++) {
            const x = startX + i * (blockPx + gap);
            const item = this.items[i];
            this.drawStaticBlock(x, startY, blockPx, item.outcome);
            if (item.outcome !== 'grey' && typeof item.eloDelta === 'number' && Number.isFinite(item.eloDelta)) {
                const label = formatEloDelta(item.eloDelta);
                ctx.save();
                ctx.font = `800 12px 'Space Grotesk', system-ui, sans-serif`;
                ctx.textAlign = 'center';
                ctx.lineJoin = 'round';
                ctx.lineWidth = 3;
                ctx.strokeStyle = 'rgba(6, 8, 14, 0.9)';
                ctx.strokeText(label, x + blockPx / 2, startY - 4);
                ctx.fillStyle = eloDeltaColor(item.eloDelta);
                ctx.fillText(label, x + blockPx / 2, startY - 4);
                ctx.restore();
            }
        }

        const megaSize = Math.round(blockPx * 1.35);
        const megaX = Math.floor((this.width - megaSize) / 2);
        const megaY = Math.min(this.floorY - megaSize - 4, startY + blockPx + 12);
        this.drawStaticBlock(megaX, megaY, megaSize, this.verdict.megaOutcome);
        if (this.verdict.popText) {
            ctx.save();
            ctx.font = `900 15px 'Space Grotesk', system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(6, 8, 14, 0.92)';
            ctx.strokeText(this.verdict.popText, megaX + megaSize / 2, megaY - 4);
            ctx.fillStyle = this.verdict.popColor;
            ctx.fillText(this.verdict.popText, megaX + megaSize / 2, megaY - 4);
            ctx.restore();
        }
    }

    drawStaticBlock(x, y, size, outcome) {
        const ctx = this.ctx;
        const theme = BLOCK_THEMES[outcome] || BLOCK_THEMES.MYSTERY;
        const P = size / 16;

        ctx.fillStyle = theme.border;
        ctx.fillRect(x + P, y, 14 * P, 16 * P);
        ctx.fillRect(x, y + P, 16 * P, 14 * P);

        ctx.fillStyle = theme.base;
        ctx.fillRect(x + P, y + P, 14 * P, 14 * P);

        ctx.fillStyle = theme.light;
        ctx.fillRect(x + P, y + P, 13 * P, P);
        ctx.fillRect(x + P, y + 2 * P, P, 12 * P);

        ctx.fillStyle = theme.dark;
        ctx.fillRect(x + 2 * P, y + 14 * P, 13 * P, P);
        ctx.fillRect(x + 14 * P, y + 2 * P, P, 13 * P);

        ctx.fillStyle = theme.rivet;
        ctx.fillRect(x + 2 * P, y + 2 * P, P, P);
        ctx.fillRect(x + 13 * P, y + 2 * P, P, P);
        ctx.fillRect(x + 2 * P, y + 13 * P, P, P);
        ctx.fillRect(x + 13 * P, y + 13 * P, P, P);
    }

    updateHud() {
        if (this.hudGreen) this.hudGreen.textContent = String(this.run.counts.green);
        if (this.hudPurple) this.hudPurple.textContent = String(this.run.counts.purple);
        if (this.hudRed) this.hudRed.textContent = String(this.run.counts.red);
        if (this.hudGrey) this.hudGrey.textContent = String(this.run.counts.skipped);
        if (this.hudGreyWrap) {
            this.hudGreyWrap.hidden = !(this.summary.skipped > 0 || this.run.counts.skipped > 0);
        }
    }

    fillCountsAndBlocks() {
        const summary = this.summary;
        const megaWasHit = this.megaBlock.hit;
        this.run.counts = {
            total: summary.total,
            green: summary.green,
            purple: summary.purple,
            red: summary.red,
            skipped: summary.skipped
        };
        this.blocks = [];
        this.mushrooms = [];
        this.stars = [];
        this.brickDebris = [];
        this.fireShot = null;
        this.fireworkTimers = [];
        this.intro.active = false;
        this.finale.phase = 'DONE';
        this.megaBlock.visible = true;
        this.megaBlock.hit = true;
        this.megaBlock.status = this.verdict.megaOutcome;
        this.mario.x = this.finale.marioMeetX;
        this.mario.y = 0;
        this.mario.vy = 0;
        this.mario.state = 'FINISHED';
        this.run.cameraX = this.megaBlock.x + 48;
        this.settleCastleFlag();
        this.castle.flagRaise = 1;
        this.flagpole.triggered = true;
        this.flagpole.pennantDrop = this.flagpole.targetDrop;

        if (this.verdict.castleMood === 'positive') {
            this.setMarioPose('idle');
            this.princess.visible = true;
            this.princess.alpha = 1;
            this.princess.x = this.princess.targetX;
            this.princess.y = 0;
            this.castle.doorGlow = 1;
        } else if (this.verdict.castleMood === 'negative') {
            this.mario.state = 'GONE';
            this.mario.vy = 0;
            this.setMarioPose('dead');
            this.death = { phase: 'GONE', timer: DEATH_FINISH_TICKS, gone: true };
            if (this.overlay) this.overlay.dataset.marioDeath = 'done';
            if (this.sessionMode === 'hardcore') {
                this.goomba.visible = false;
                this.goomba.alpha = 0;
                this.boss.visible = true;
                this.boss.alpha = 1;
                this.boss.x = this.boss.targetX;
                this.boss.y = 0;
                this.boss.pose = 'stand1';
                if (this.overlay) {
                    this.overlay.dataset.bossVisible = 'true';
                    this.overlay.dataset.bossFired = 'true';
                    this.overlay.dataset.bossFireHit = 'true';
                }
            } else {
                this.boss.visible = false;
                this.boss.alpha = 0;
                this.goomba.visible = true;
                this.goomba.alpha = 1;
                this.goomba.x = this.goomba.targetX;
                this.goomba.y = 0;
            }
            if (!this.smokePuffs.length) this.spawnChimneySmoke(true);
        } else if (this.summary && this.summary.total > 0) {
            this.setMarioPose('shrug');
        } else {
            this.setMarioPose('shrug');
            this.setMarioPose('sit1');
            this.setMarioPose('sit2');
            this.mario.idleTimer = 80;
            if (!this.sleepZs.length) this.spawnSleepZ();
        }

        const pops = [];
        for (const it of this.items) {
            if (it && it.outcome !== 'grey' && typeof it.eloDelta === 'number' && Number.isFinite(it.eloDelta)) {
                pops.push(formatEloDelta(it.eloDelta));
            }
        }
        if (pops.length > 0 && this.popHistory.length === 0) {
            this.popHistory = pops;
            if (this.overlay) {
                this.overlay.dataset.lastPop = pops[pops.length - 1];
                this.overlay.dataset.popHistory = JSON.stringify(this.popHistory);
            }
        }
        if (this.overlay) {
            if (megaWasHit) this.overlay.dataset.megaPop = this.verdict.popText;
            this.overlay.dataset.megaOutcome = this.verdict.megaOutcome;
            this.overlay.dataset.finaleBranch = this.verdict.castleMood === 'positive'
                ? 'princess'
                : this.verdict.castleMood;
            this.overlay.dataset.castleFlag = this.castle.flagColor;
            this.overlay.dataset.castleSize = this.castle.variant;
            this.overlay.dataset.sessionMode = this.sessionMode;
        }
    }

    finishRun() {
        if (this.run.finished) return;
        this.run.finished = true;
        if (this.mario.state !== 'GONE') this.mario.state = 'FINISHED';
        this.mario.scaleX = 1;
        this.mario.scaleY = 1;
        this.run.shakeIntensity = 0;
        this.run.shakeX = 0;
        this.run.shakeY = 0;
        this.finishTimer = window.setTimeout(() => {
            this.finishTimer = 0;
            if (!this.destroyed) this.showSummary();
        }, 120);
    }

    skipToSummary() {
        if (this.destroyed || this.run.summaryShown) return;
        this.run.anticipationMs = 0;
        this.run.finished = true;
        this.mario.state = 'FINISHED';
        this.fireShot = null;
        this.fireworkTimers = [];
        if (this.finishTimer) {
            clearTimeout(this.finishTimer);
            this.finishTimer = 0;
        }
        this.fillCountsAndBlocks();
        this.updateHud();
        this.render();
        this.showSummary();
    }

    showSummary() {
        if (this.destroyed || this.run.summaryShown) return;
        this.run.summaryShown = true;
        const s = this.summary;
        const startWidth = this.pillEl.getBoundingClientRect().width;
        let summaryHtml = '';
        if (s.total === 0 && s.skipped > 0) {
            summaryHtml = `${s.skipped} skipped`;
        } else {
            summaryHtml = `${s.total} solved · ${s.correct} correct · ${s.purple} fast · ${s.red} wrong`;
            if (s.skipped > 0) summaryHtml += ` · ${s.skipped} skipped`;
        }
        if (s.hasElo) {
            const cls = s.netElo > 0 ? 'is-pos' : s.netElo < 0 ? 'is-neg' : 'is-zero';
            summaryHtml += ` · <span class="mr-elo ${cls}">${formatEloDelta(s.netElo)} Elo</span>`;
        }
        this.summaryEl.innerHTML = summaryHtml;
        this.runEl.hidden = true;
        this.summaryEl.hidden = false;
        this.pillEl.classList.add('is-summary');
        this._renderExtras();

        if (!this.reducedMotion) {
            const style = this.pillEl.style;
            style.transition = 'none';
            style.width = 'max-content';
            const targetWidth = this.pillEl.getBoundingClientRect().width;
            style.width = startWidth + 'px';
            void this.pillEl.offsetWidth;
            style.transition = '';
            requestAnimationFrame(() => {
                if (this.destroyed) return;
                style.width = targetWidth + 'px';
                this.pillWidthTimer = window.setTimeout(() => {
                    this.pillWidthTimer = 0;
                    if (!this.destroyed) style.width = '';
                }, 280);
            });
        }

        const jingleRem = (this.sfx && this.sfx._jingleEndAt) ? Math.max(0, this.sfx._jingleEndAt - performance.now()) : 0;
        const fadeMs = jingleRem > 0 ? Math.max(5000, Math.ceil(jingleRem + 450)) : 5000;
        this.scheduleAutoFade(fadeMs);
    }

    _renderExtras() {
        if (!this.extrasEl || !this.extras || typeof this.extras !== 'object') return;
        const ex = this.extras;
        const metaParts = [ex.badgeText, ex.airDeltaText, ex.tierDeltaText].filter(Boolean);
        const hasActions = typeof ex.onRun3More === 'function' || typeof ex.onSealNight === 'function';
        if (!metaParts.length && !hasActions) return;

        this.extrasEl.innerHTML = '';
        if (metaParts.length) {
            const metaSpan = document.createElement('span');
            metaSpan.className = 'mr-extra-meta';
            metaParts.forEach((txt, idx) => {
                if (idx > 0) {
                    const sep = document.createElement('span');
                    sep.className = 'mr-extra-sep';
                    sep.textContent = '·';
                    metaSpan.appendChild(sep);
                }
                const item = document.createElement('span');
                item.textContent = String(txt);
                metaSpan.appendChild(item);
            });
            this.extrasEl.appendChild(metaSpan);
        }
        if (hasActions) {
            const actWrap = document.createElement('span');
            actWrap.className = 'mr-extra-actions';
            const mkBtn = (id, label, cls, fn) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.id = id;
                btn.className = 'mr-action-btn' + (cls ? ' ' + cls : '');
                btn.textContent = label;
                btn.setAttribute('data-mr-interactive', '1');
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.dismiss();
                    try { fn(); } catch (err) { console.warn('[recap] action failed:', err); }
                });
                actWrap.appendChild(btn);
            };
            if (typeof ex.onRun3More === 'function') mkBtn('mr-act-run3', ex.run3Label || '🔥 Run 3 More', 'is-primary', ex.onRun3More);
            if (typeof ex.onSealNight === 'function') mkBtn('mr-act-seal', '🌙 Seal Night', '', ex.onSealNight);
            this.extrasEl.appendChild(actWrap);
        }
        this.extrasEl.hidden = false;
        this.pillEl.classList.add('has-extras');
    }

    scheduleAutoFade(ms) {
        if (this.destroyed) return;
        if (this.autoFadeTimer) {
            clearTimeout(this.autoFadeTimer);
            this.autoFadeTimer = 0;
        }
        this.autoFadeRemaining = Math.max(0, ms);
        if (document.hidden || this._hoverPaused || this._focusPaused || this.autoFadeRemaining === 0) return;
        this.autoFadeStartedAt = performance.now();
        this.autoFadeTimer = window.setTimeout(() => {
            this.autoFadeTimer = 0;
            this.autoFadeRemaining = 0;
            if (!this.destroyed) this.dismiss();
        }, this.autoFadeRemaining);
    }

    onKeyDown(e) {
        if (this.destroyed) return;
        if (this.run.summaryShown) {
            if (e.key === 'Escape' || ((e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') && !(e.target && e.target.closest && e.target.closest('button, a')))) {
                e.preventDefault();
                e.stopPropagation();
                this.dismiss();
            }
            return;
        }
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            this.skipToSummary();
        }
    }

    dismiss() {
        if (this.destroyed) return;
        this.destroyed = true;
        if (this.sfx && typeof this.sfx.stopJingle === 'function') {
            this.sfx.stopJingle();
        }
        try {
            if (typeof window !== 'undefined' && window.HeartbeatAudio && typeof window.HeartbeatAudio.setRecapDuck === 'function') {
                window.HeartbeatAudio.setRecapDuck(false);
            }
        } catch (_) {}
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        if (this.finishTimer) {
            clearTimeout(this.finishTimer);
            this.finishTimer = 0;
        }
        if (this.pillWidthTimer) {
            clearTimeout(this.pillWidthTimer);
            this.pillWidthTimer = 0;
        }
        if (this.autoFadeTimer) {
            clearTimeout(this.autoFadeTimer);
            this.autoFadeTimer = 0;
        }
        if (this.pillEl) {
            this.pillEl.removeEventListener('mouseenter', this.onPillEnter);
            this.pillEl.removeEventListener('mouseleave', this.onPillLeave);
            this.pillEl.removeEventListener('focusin', this.onPillFocusIn);
            this.pillEl.removeEventListener('focusout', this.onPillFocusOut);
        }
        window.removeEventListener('keydown', this.onKeyDown, true);
        window.removeEventListener('resize', this.onResize);
        document.removeEventListener('visibilitychange', this.onVisibility);
        this.overlay.classList.add('is-leaving');

        const overlay = this.overlay;
        const resolve = this.resolve;
        const finish = () => {
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            if (activeScene === this) activeScene = null;
            this.resolve = null;
            if (typeof resolve === 'function') resolve();
        };
        if (this.reducedMotion) finish();
        else window.setTimeout(finish, 180);
    }

    destroy() {
        this.dismiss();
    }
}
