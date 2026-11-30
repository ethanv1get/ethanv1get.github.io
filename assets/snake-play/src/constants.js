export const GRID_COLS = 24;
export const GRID_ROWS = 18;
export const CAMPAIGN_FINAL_LEVEL = 10;

export const DIRECTIONS = {
  UP: { x: 0, y: -1, name: 'UP' },
  DOWN: { x: 0, y: 1, name: 'DOWN' },
  LEFT: { x: -1, y: 0, name: 'LEFT' },
  RIGHT: { x: 1, y: 0, name: 'RIGHT' },
};

export const KEY_TO_DIR = {
  ArrowUp: DIRECTIONS.UP,
  KeyW: DIRECTIONS.UP,
  ArrowDown: DIRECTIONS.DOWN,
  KeyS: DIRECTIONS.DOWN,
  ArrowLeft: DIRECTIONS.LEFT,
  KeyA: DIRECTIONS.LEFT,
  ArrowRight: DIRECTIONS.RIGHT,
  KeyD: DIRECTIONS.RIGHT,
};

export const COMBO_WINDOW_MS = 4500;
export const MAX_COMBO = 5;
export const BOOST_SPEED_FACTOR = 0.58;
export const BOOST_DRAIN_PER_SEC = 42;
export const BOOST_REGEN_PER_SEC = 20;
export const BOOST_MIN_START = 15;
export const BOOST_SCORE_BONUS = 1.5;

/**
 * Restrained monochrome palettes with a single warm vermilion accent.
 */
export const PALETTES = {
  light: {
    id: 'light',
    name: '素白',
    bgPage: '#f5f4ef',
    bgSurface: '#ffffff',
    bgBoard: '#eeece4',
    bgBoardAlt: '#e9e7de',
    gridLine: 'rgba(28, 30, 33, 0.055)',
    border: 'rgba(28, 30, 33, 0.14)',
    textPrimary: '#1c1e21',
    textMuted: '#6f7378',
    snakeHead: '#1c1e21',
    snakeTail: '#5b6066',
    snakeEye: '#f5f4ef',
    accent: '#d94f3d',
    accentSoft: 'rgba(217, 79, 61, 0.16)',
    bonus: '#c28b2c',
    wallFill: '#a8a499',
    wallStroke: '#8d897e',
    wallTempFill: '#7d7970',
    shield: '#3b6e8c',
  },
  dark: {
    id: 'dark',
    name: '墨黑',
    bgPage: '#131416',
    bgSurface: '#1b1d20',
    bgBoard: '#17191c',
    bgBoardAlt: '#1b1d21',
    gridLine: 'rgba(235, 234, 228, 0.05)',
    border: 'rgba(235, 234, 228, 0.13)',
    textPrimary: '#ebeae4',
    textMuted: '#8a8d93',
    snakeHead: '#ebeae4',
    snakeTail: '#8f9399',
    snakeEye: '#131416',
    accent: '#e05a47',
    accentSoft: 'rgba(224, 90, 71, 0.18)',
    bonus: '#d4a348',
    wallFill: '#42454c',
    wallStroke: '#585c66',
    wallTempFill: '#63564c',
    shield: '#6ea3c2',
  },
};

function cellKey(x, y) {
  return `${x},${y}`;
}

/**
 * Checks via BFS that all non-wall tiles on the board form a single connected region.
 * Guarantees food and the exit gate can never become unreachable.
 */
export function isBoardFullyConnected(wallSet) {
  let start = null;
  let totalOpen = 0;

  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      if (!wallSet.has(cellKey(x, y))) {
        totalOpen += 1;
        if (!start) start = { x, y };
      }
    }
  }
  if (!start) return false;

  const visited = new Set([cellKey(start.x, start.y)]);
  const queue = [start];
  let head = 0;

  while (head < queue.length) {
    const cur = queue[head++];
    const neighbors = [
      { x: cur.x + 1, y: cur.y },
      { x: cur.x - 1, y: cur.y },
      { x: cur.x, y: cur.y + 1 },
      { x: cur.x, y: cur.y - 1 },
    ];
    for (const n of neighbors) {
      if (n.x < 0 || n.x >= GRID_COLS || n.y < 0 || n.y >= GRID_ROWS) continue;
      const k = cellKey(n.x, n.y);
      if (wallSet.has(k) || visited.has(k)) continue;
      visited.add(k);
      queue.push(n);
    }
  }

  return visited.size === totalOpen;
}

/**
 * Generates level configuration with progressively increasing difficulty:
 * - Level 1: Open field, gentle speed, 5 fruits to clear
 * - Level 2: Open field, slightly faster, bonus ring unlocks
 * - Level 3+: Gradually introduces clean symmetric obstacles, increasing count & speed every level
 * - Level 6+: Adds slow telegraphed shifting obstacles for late-game tension
 */
export function buildLevelConfig(levelNumber) {
  const level = Math.max(1, Math.floor(levelNumber));
  const spawn = { x: 6, y: 9 };
  const spawnDir = DIRECTIONS.RIGHT;

  // Protected safe zone: initial snake body + generous 7-tile runway ahead
  const safeSet = new Set();
  for (let i = 0; i < 6; i++) {
    safeSet.add(cellKey(spawn.x - spawnDir.x * i, spawn.y - spawnDir.y * i));
  }
  for (let step = 1; step <= 7; step++) {
    safeSet.add(cellKey(spawn.x + spawnDir.x * step, spawn.y + spawnDir.y * step));
  }
  // Also keep spawn row neighbors slightly open around head
  safeSet.add(cellKey(spawn.x, spawn.y - 1));
  safeSet.add(cellKey(spawn.x, spawn.y + 1));

  const wallSet = new Set();
  const tryAdd = (x, y) => {
    if (x < 1 || x >= GRID_COLS - 1 || y < 1 || y >= GRID_ROWS - 1) return false;
    const k = cellKey(x, y);
    if (safeSet.has(k) || wallSet.has(k)) return false;
    wallSet.add(k);
    if (!isBoardFullyConnected(wallSet)) {
      wallSet.delete(k);
      return false;
    }
    return true;
  };

  const addSymmetricQuad = (x, y) => {
    const mx = GRID_COLS - 1 - x;
    const my = GRID_ROWS - 1 - y;
    tryAdd(x, y);
    tryAdd(mx, y);
    tryAdd(x, my);
    tryAdd(mx, my);
  };

  if (level === 3) {
    // 4 clean corner stones
    addSymmetricQuad(5, 4);
  } else if (level === 4) {
    // 8 symmetrical mini-bars
    addSymmetricQuad(5, 4);
    addSymmetricQuad(6, 4);
  } else if (level === 5) {
    // 12 corner L-pillars
    addSymmetricQuad(5, 4);
    addSymmetricQuad(6, 4);
    addSymmetricQuad(5, 5);
  } else if (level === 6) {
    // Twin vertical gates with wide central avenue (16 blocks)
    for (let y = 3; y <= 6; y++) {
      tryAdd(7, y);
      tryAdd(16, y);
      tryAdd(7, GRID_ROWS - 1 - y);
      tryAdd(16, GRID_ROWS - 1 - y);
    }
  } else if (level === 7) {
    // Central sanctuary frame with four wide openings (20 blocks)
    for (let x = 8; x <= 15; x++) {
      if (x !== 11 && x !== 12) {
        tryAdd(x, 5);
        tryAdd(x, 12);
      }
    }
    for (let y = 6; y <= 11; y++) {
      if (y !== 8 && y !== 9) {
        tryAdd(8, y);
        tryAdd(15, y);
      }
    }
  } else if (level >= 8) {
    // Deterministic progressive symmetric layouts scaling smoothly with level
    const targetBlocks = Math.min(36, 20 + (level - 7) * 4);
    let seed = level * 2654435761;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // Start with an architectural anchor pattern that rotates by level
    const variant = (level - 8) % 3;
    if (variant === 0) {
      addSymmetricQuad(4, 3);
      addSymmetricQuad(5, 3);
      addSymmetricQuad(4, 4);
    } else if (variant === 1) {
      for (let y = 3; y <= 6; y++) {
        tryAdd(7, y);
        tryAdd(16, GRID_ROWS - 1 - y);
      }
      addSymmetricQuad(11, 4);
    } else {
      addSymmetricQuad(6, 5);
      addSymmetricQuad(9, 3);
      addSymmetricQuad(9, 4);
    }

    // Add paired symmetric segments until reaching targetBlocks while guaranteeing connectivity
    let attempts = 0;
    while (wallSet.size < targetBlocks && attempts < 140) {
      attempts += 1;
      const rx = 2 + Math.floor(nextRand() * Math.floor(GRID_COLS / 2 - 2));
      const ry = 2 + Math.floor(nextRand() * Math.floor(GRID_ROWS / 2 - 1));
      const horizontal = nextRand() > 0.5;
      addSymmetricQuad(rx, ry);
      if (wallSet.size < targetBlocks) {
        if (horizontal) addSymmetricQuad(rx + 1, ry);
        else addSymmetricQuad(rx, ry + 1);
      }
    }
  }

  const walls = Array.from(wallSet).map((k) => {
    const [x, y] = k.split(',').map(Number);
    return { x, y, temporary: false };
  });

  // Smooth speed escalation: Level 1 is calm (136ms), faster each level down to 64ms
  const baseTickMs = Math.max(64, Math.round(136 - (level - 1) * 7.5));
  const minTickMs = Math.max(54, baseTickMs - 16);
  const targetFood = Math.min(14, 4 + level);

  // Short concise hint for the level transition banner
  let subtitle = '熟悉节奏，吃满目标开启出口';
  if (level === 2) subtitle = '速度微升 · 限时加分环已解锁';
  else if (level === 3) subtitle = '首次出现障碍物，注意绕行';
  else if (level === 4) subtitle = '障碍增加 · 护盾微粒开始出现';
  else if (level === 5) subtitle = '地形收紧 · 合理利用冲刺与走位';
  else if (level === 6) subtitle = '新增预警机关 · 虚线处即将升起石块';
  else if (level === CAMPAIGN_FINAL_LEVEL) subtitle = `最终关 · 障碍 ×${walls.length}，通关解锁彩蛋`;
  else if (level > CAMPAIGN_FINAL_LEVEL) subtitle = `无尽模式 · 障碍 ×${walls.length}`;
  else if (level >= 7) subtitle = `障碍 ×${walls.length} · 速度与机关同步升级`;

  return {
    level,
    targetFood,
    baseTickMs,
    minTickMs,
    walls,
    hasBonusOrb: level >= 2,
    hasShieldItem: level >= 4,
    hasDynamicHazards: level >= 6,
    hazardIntervalMs: Math.max(4600, 7600 - (level - 6) * 400),
    spawn,
    spawnDir,
    subtitle,
  };
}
