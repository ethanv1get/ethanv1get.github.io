import { GRID_COLS, GRID_ROWS, PALETTES } from './constants.js';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function lerpColor(hexA, hexB, t) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return `rgb(${Math.round(lerp(a.r, b.r, t))}, ${Math.round(lerp(a.g, b.g, t))}, ${Math.round(lerp(a.b, b.b, t))})`;
}

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cellSize = 30;
    this.dpr = 1;
    this.width = GRID_COLS * this.cellSize;
    this.height = GRID_ROWS * this.cellSize;
  }

  resize(maxWidth, maxHeight) {
    const cellW = Math.floor(maxWidth / GRID_COLS);
    const cellH = Math.floor(maxHeight / GRID_ROWS);
    this.cellSize = Math.max(15, Math.min(36, Math.min(cellW, cellH)));
    this.width = this.cellSize * GRID_COLS;
    this.height = this.cellSize * GRID_ROWS;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
  }

  resolveTone(tone, palette) {
    if (tone === 'accent') return palette.accent;
    if (tone === 'bonus') return palette.bonus;
    if (tone === 'shield') return palette.shield;
    if (tone === 'wall') return palette.wallStroke;
    return palette.textPrimary;
  }

  render(engine, { paletteId = 'light', nowMs = performance.now() } = {}) {
    const ctx = this.ctx;
    const palette = PALETTES[paletteId] || PALETTES.light;
    const alpha = engine.getInterpolationAlpha();

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    if (engine.shakeIntensity > 0.1) {
      const sx = (Math.random() - 0.5) * 2 * engine.shakeIntensity;
      const sy = (Math.random() - 0.5) * 2 * engine.shakeIntensity;
      ctx.translate(sx, sy);
    }

    this.drawBoard(ctx, palette);
    this.drawWalls(ctx, engine.walls, palette, nowMs);
    this.drawTelegraphs(ctx, engine.telegraphs, palette, nowMs);
    if (engine.exitGate) {
      this.drawExitGate(ctx, engine.exitGate, palette, nowMs, engine.campaignCleared);
    }
    this.drawFoods(ctx, engine.foods, palette, nowMs);
    if (engine.shieldItem) {
      this.drawShieldItem(ctx, engine.shieldItem, palette, nowMs);
    }
    this.drawSnake(ctx, engine, palette, alpha, nowMs);
    this.drawRipples(ctx, engine.ripples, palette);
    this.drawParticles(ctx, engine.particles, palette);
    this.drawFloatingTexts(ctx, engine.floatingTexts, palette);

    ctx.restore();
  }

  drawBoard(ctx, palette) {
    const cell = this.cellSize;
    ctx.fillStyle = palette.bgBoard;
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle checkerboard texture
    ctx.fillStyle = palette.bgBoardAlt;
    for (let y = 0; y < GRID_ROWS; y++) {
      for (let x = 0; x < GRID_COLS; x++) {
        if ((x + y) % 2 === 1) {
          ctx.fillRect(x * cell, y * cell, cell, cell);
        }
      }
    }

    // Hairline grid
    ctx.strokeStyle = palette.gridLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < GRID_COLS; x++) {
      const px = x * cell + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, this.height);
    }
    for (let y = 1; y < GRID_ROWS; y++) {
      const py = y * cell + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(this.width, py);
    }
    ctx.stroke();

    // Subtle dashed inset perimeter cue indicating pass-through edges
    ctx.save();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 6]);
    ctx.strokeRect(1.5, 1.5, this.width - 3, this.height - 3);
    ctx.restore();
  }

  drawWalls(ctx, walls, palette, nowMs) {
    const cell = this.cellSize;
    const pad = Math.max(2, cell * 0.1);
    const radius = Math.max(3, cell * 0.18);

    for (const w of walls) {
      const x = w.x * cell + pad;
      const y = w.y * cell + pad;
      const size = cell - pad * 2;

      ctx.save();
      if (w.temporary && w.remainingMs < 1600) {
        ctx.globalAlpha = 0.45 + 0.4 * Math.sin(nowMs * 0.018);
      }

      ctx.fillStyle = w.temporary ? palette.wallTempFill : palette.wallFill;
      ctx.strokeStyle = palette.wallStroke;
      ctx.lineWidth = 1;
      this.roundRect(ctx, x, y, size, size, radius);
      ctx.fill();
      ctx.stroke();

      // Subtle architectural inset frame
      const inset = Math.max(3, size * 0.2);
      ctx.strokeStyle = palette.bgBoard;
      ctx.globalAlpha *= 0.35;
      ctx.lineWidth = 1;
      this.roundRect(ctx, x + inset, y + inset, size - inset * 2, size - inset * 2, Math.max(1.5, radius * 0.5));
      ctx.stroke();
      ctx.restore();
    }
  }

  drawTelegraphs(ctx, telegraphs, palette, nowMs) {
    const cell = this.cellSize;
    for (const t of telegraphs) {
      const progress = 1 - Math.max(0, t.remainingMs) / t.totalMs;
      const pulse = 0.45 + 0.35 * Math.sin(nowMs * 0.014);
      const pad = Math.max(2, cell * 0.1);
      const x = t.x * cell + pad;
      const y = t.y * cell + pad;
      const size = cell - pad * 2;

      ctx.save();
      ctx.strokeStyle = palette.accent;
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      this.roundRect(ctx, x, y, size, size, 4);
      ctx.stroke();

      // Slowly rising inner block preview
      const inner = size * progress * 0.72;
      ctx.setLineDash([]);
      ctx.fillStyle = palette.accent;
      ctx.globalAlpha = 0.16 + progress * 0.24;
      ctx.fillRect(
        t.x * cell + (cell - inner) / 2,
        t.y * cell + (cell - inner) / 2,
        inner,
        inner
      );
      ctx.restore();
    }
  }

  drawExitGate(ctx, gate, palette, nowMs, campaignCleared = false) {
    const cell = this.cellSize;
    const cx = (gate.x + 0.5) * cell;
    const cy = (gate.y + 0.5) * cell;
    const breath = 1 + 0.08 * Math.sin(nowMs * 0.006);

    ctx.save();
    // Soft ambient fill
    ctx.fillStyle = palette.accentSoft;
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.48 * breath, 0, Math.PI * 2);
    ctx.fill();

    // Outer rotating dashed ring (warm amber-gold halo in post-campaign Endless Mode)
    ctx.strokeStyle = campaignCleared ? palette.bonus : palette.accent;
    ctx.lineWidth = 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(nowMs * 0.0018);
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.41, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Crisp inner circle
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.22, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = campaignCleared ? palette.bonus : palette.accent;
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.085, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawFoods(ctx, foods, palette, nowMs) {
    const cell = this.cellSize;
    for (const f of foods) {
      const cx = (f.x + 0.5) * cell;
      const cy = (f.y + 0.5) * cell;
      const appear = Math.min(1, f.ageMs / 150);
      const pulse = 1 + 0.05 * Math.sin(nowMs * 0.005 + f.id);

      ctx.save();
      if (f.type === 'bonus') {
        // Hollow amber-gold ring + shrinking countdown arc
        const r = cell * 0.29 * appear * pulse;
        if (f.ttlMs && f.remainingMs !== null) {
          const ratio = Math.max(0, f.remainingMs / f.ttlMs);
          ctx.strokeStyle = palette.bonus;
          ctx.globalAlpha = 0.45;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, cell * 0.42, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = palette.bonus;
        ctx.lineWidth = Math.max(2.5, cell * 0.11);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = palette.bonus;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.28, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Primary focal food: crisp solid vermilion orb
        const r = cell * 0.31 * appear * pulse;
        ctx.fillStyle = palette.accentSoft;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = palette.accent;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  drawShieldItem(ctx, item, palette, nowMs) {
    const cell = this.cellSize;
    const cx = (item.x + 0.5) * cell;
    const cy = (item.y + 0.5) * cell;
    const appear = Math.min(1, item.ageMs / 150);
    const r = cell * 0.32 * appear * (1 + 0.05 * Math.sin(nowMs * 0.006));
    const ratio = Math.max(0, item.remainingMs / item.ttlMs);

    ctx.save();
    // Shrinking timer arc
    ctx.strokeStyle = palette.shield;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.43, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Minimal geometric diamond
    ctx.translate(cx, cy);
    ctx.strokeStyle = palette.shield;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r, 0);
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = palette.shield;
    ctx.globalAlpha = 0.25;
    ctx.fill();
    ctx.restore();
  }

  drawSnake(ctx, engine, palette, alpha, nowMs) {
    const snake = engine.snake;
    if (!snake.length) return;
    const cell = this.cellSize;
    const len = snake.length;

    const pts = [];
    for (let i = 0; i < len; i++) {
      const curr = snake[i];
      const prev = engine.prevSnake[i] || curr;
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;

      let ix;
      if (Math.abs(dx) <= 1) {
        ix = lerp(prev.x, curr.x, alpha);
      } else if (dx < -1) {
        // Wrapped from right edge to left edge
        ix = alpha < 0.5 ? prev.x + alpha : curr.x - (1 - alpha);
      } else {
        // Wrapped from left edge to right edge
        ix = alpha < 0.5 ? prev.x - alpha : curr.x + (1 - alpha);
      }

      let iy;
      if (Math.abs(dy) <= 1) {
        iy = lerp(prev.y, curr.y, alpha);
      } else if (dy < -1) {
        // Wrapped from bottom edge to top edge
        iy = alpha < 0.5 ? prev.y + alpha : curr.y - (1 - alpha);
      } else {
        // Wrapped from top edge to bottom edge
        iy = alpha < 0.5 ? prev.y - alpha : curr.y + (1 - alpha);
      }

      pts.push({ x: ix, y: iy });
    }

    ctx.save();
    if (engine.invulnMs > 0) {
      ctx.globalAlpha = 0.55 + 0.4 * Math.sin(nowMs * 0.025);
    }

    // Tapered organic ink body (tail to head)
    for (let i = len - 1; i >= 0; i--) {
      const t = len > 1 ? i / (len - 1) : 0;
      const p = pts[i];
      const cx = (p.x + 0.5) * cell;
      const cy = (p.y + 0.5) * cell;
      const radius = cell * lerp(0.41, 0.23, Math.pow(t, 1.3));
      const color = i === 0 ? palette.snakeHead : lerpColor(palette.snakeHead, palette.snakeTail, t);

      if (i > 0) {
        const nextP = pts[i - 1];
        if (Math.hypot(nextP.x - p.x, nextP.y - p.y) <= 1.6) {
          ctx.strokeStyle = color;
          ctx.lineWidth = radius * 2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo((nextP.x + 0.5) * cell, (nextP.y + 0.5) * cell);
          ctx.stroke();
        }
      }

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Minimal crisp eyes on head
    const head = pts[0];
    const hx = (head.x + 0.5) * cell;
    const hy = (head.y + 0.5) * cell;
    const headAngle = Math.atan2(engine.direction.y, engine.direction.x);
    const headR = cell * 0.41;

    const fwdX = Math.cos(headAngle);
    const fwdY = Math.sin(headAngle);
    const perpX = -Math.sin(headAngle);
    const perpY = Math.cos(headAngle);

    const eyeR = Math.max(2, cell * 0.085);
    ctx.fillStyle = palette.snakeEye;
    for (const side of [-1, 1]) {
      const ex = hx + fwdX * headR * 0.34 + perpX * headR * 0.44 * side;
      const ey = hy + fwdY * headR * 0.34 + perpY * headR * 0.44 * side;
      ctx.beginPath();
      ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle thin shield ring around head when holding shield
    if (engine.hasShield) {
      ctx.strokeStyle = palette.shield;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(hx, hy, headR * 1.48, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  drawRipples(ctx, ripples, palette) {
    const cell = this.cellSize;
    for (const r of ripples) {
      const ratio = Math.max(0, r.lifeMs / r.maxLifeMs);
      ctx.save();
      ctx.strokeStyle = this.resolveTone(r.tone, palette);
      ctx.globalAlpha = ratio * 0.55;
      ctx.lineWidth = Math.max(1, 2.2 * ratio);
      ctx.beginPath();
      ctx.arc(r.x * cell, r.y * cell, r.radius * cell, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawParticles(ctx, particles, palette) {
    const cell = this.cellSize;
    for (const p of particles) {
      const ratio = Math.max(0, p.lifeMs / p.maxLifeMs);
      ctx.save();
      ctx.globalAlpha = ratio * 0.85;
      ctx.fillStyle = this.resolveTone(p.tone, palette);
      ctx.beginPath();
      ctx.arc(p.x * cell, p.y * cell, p.size * cell, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  drawFloatingTexts(ctx, texts, palette) {
    const cell = this.cellSize;
    for (const ft of texts) {
      const ratio = Math.max(0, ft.lifeMs / ft.maxLifeMs);
      const fontSize = Math.round(Math.max(11, cell * 0.4));
      ctx.save();
      ctx.globalAlpha = Math.min(1, ratio * 1.35);
      ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = this.resolveTone(ft.tone, palette);
      ctx.fillText(ft.text, ft.x * cell, ft.y * cell);
      ctx.restore();
    }
  }

  roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
}
