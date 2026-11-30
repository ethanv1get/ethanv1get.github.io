import {
  BOOST_DRAIN_PER_SEC,
  BOOST_MIN_START,
  BOOST_REGEN_PER_SEC,
  BOOST_SCORE_BONUS,
  BOOST_SPEED_FACTOR,
  CAMPAIGN_FINAL_LEVEL,
  COMBO_WINDOW_MS,
  DIRECTIONS,
  GRID_COLS,
  GRID_ROWS,
  MAX_COMBO,
  buildLevelConfig,
  isBoardFullyConnected,
} from './constants.js';

function isOpposite(a, b) {
  return a && b && a.x === -b.x && a.y === -b.y;
}

function sameCell(a, b) {
  return a && b && a.x === b.x && a.y === b.y;
}

function manhattan(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export class SnakeEngine {
  constructor({ rng = Math.random, onEvent = () => {} } = {}) {
    this.rng = rng;
    this.onEvent = onEvent;
    this.nextEntityId = 1;
    this.status = 'idle'; // 'idle' | 'playing' | 'paused' | 'level_transition' | 'victory' | 'gameover'
    this.reset(1, 0, false);
  }

  randInt(min, maxInclusive) {
    return min + Math.floor(this.rng() * (maxInclusive - min + 1));
  }

  emit(type, payload = {}) {
    this.onEvent({ type, ...payload });
  }

  reset(startLevel = 1, startScore = 0, campaignCleared = false) {
    const level = Math.max(1, Math.floor(startLevel));
    const score = Math.max(0, Math.floor(startScore));
    this.status = 'idle';
    this.level = level;
    this.score = score;
    this.levelStartScore = score;
    this.campaignCleared = Boolean(campaignCleared);
    this.combo = 1;
    this.comboTimerMs = 0;
    this.maxCombo = 1;
    this.maxLength = 4;
    this.totalFoodEaten = 0;
    this.stamina = 100;
    this.boostRequested = false;
    this.isBoosting = false;
    this.hasShield = false;
    this.invulnMs = 0;
    this.levelTransitionMs = 0;
    this.victoryBurstTimerMs = 0;
    this.tickAccumulator = 0;
    this.deathReason = '';

    this.particles = [];
    this.floatingTexts = [];
    this.ripples = [];
    this.shakeIntensity = 0;

    this.setupLevel(level, level === 1);
  }

  /**
   * Restarts the CURRENT level cleanly (restoring the level's starting score checkpoint)
   * instead of sending the player back to Level 1.
   */
  retryCurrentLevel() {
    this.score = this.levelStartScore;
    this.combo = 1;
    this.comboTimerMs = 0;
    this.stamina = 100;
    this.boostRequested = false;
    this.isBoosting = false;
    this.hasShield = false;
    this.invulnMs = 0;
    this.deathReason = '';
    this.particles = [];
    this.floatingTexts = [];
    this.ripples = [];
    this.shakeIntensity = 0;

    this.setupLevel(this.level, this.level === 1);
    this.status = 'playing';
    this.emit('start', { level: this.level });
  }

  continueEndless() {
    const nextLevel = this.level + 1;
    this.levelStartScore = this.score;
    this.setupLevel(nextLevel, false);
    this.status = 'level_transition';
    this.levelTransitionMs = 1350;
    this.emit('level_clear', {
      level: this.level,
      bonus: 0,
      obstacleCount: this.walls.length,
      subtitle: this.levelConfig.subtitle,
      score: this.score,
    });
  }

  setupLevel(levelNumber, isFreshRun = false) {
    this.level = levelNumber;
    this.levelConfig = buildLevelConfig(levelNumber);
    this.levelFoodEaten = 0;
    this.targetFood = this.levelConfig.targetFood;
    this.walls = this.levelConfig.walls.map((w) => ({ ...w }));
    this.telegraphs = [];
    this.exitGate = null;
    this.foods = [];
    this.shieldItem = null;
    this.directionQueue = [];
    this.pendingGrowth = 0;
    this.tickAccumulator = 0;
    this.currentTickMs = this.levelConfig.baseTickMs;

    this.spawnTimers = {
      bonusMs: 6500,
      shieldMs: 7500,
      hazardMs: this.levelConfig.hazardIntervalMs,
    };

    const startLen = isFreshRun ? 4 : Math.min(8, 4 + Math.floor((levelNumber - 1) / 2));
    const { spawn, spawnDir } = this.levelConfig;
    this.direction = spawnDir;
    this.snake = [];
    for (let i = 0; i < startLen; i++) {
      this.snake.push({
        x: spawn.x - spawnDir.x * i,
        y: spawn.y - spawnDir.y * i,
      });
    }
    this.prevSnake = this.snake.map((s) => ({ ...s }));
    this.maxLength = Math.max(this.maxLength, this.snake.length);

    this.spawnFood('normal');
  }

  start() {
    if (this.status === 'idle') {
      this.status = 'playing';
      this.emit('start', { level: this.level });
    } else if (this.status === 'gameover') {
      this.retryCurrentLevel();
    } else if (this.status === 'paused') {
      this.status = 'playing';
      this.emit('resume');
    }
  }

  pause() {
    if (this.status === 'playing') {
      this.status = 'paused';
      this.boostRequested = false;
      this.isBoosting = false;
      this.emit('pause');
    }
  }

  queueDirection(newDir) {
    if (!newDir) return false;
    if (this.status === 'idle') {
      this.start();
    }
    if (this.status !== 'playing' && this.status !== 'level_transition') {
      return false;
    }

    const referenceDir = this.directionQueue.length > 0
      ? this.directionQueue[this.directionQueue.length - 1]
      : this.direction;

    if (referenceDir.x === newDir.x && referenceDir.y === newDir.y) return false;
    if (isOpposite(referenceDir, newDir)) return false;

    if (this.directionQueue.length < 2) {
      this.directionQueue.push(newDir);
      return true;
    }
    return false;
  }

  setBoost(active) {
    this.boostRequested = Boolean(active);
    if (!this.boostRequested) {
      this.isBoosting = false;
    }
  }

  computeTickMs() {
    const extraSegments = Math.max(0, this.snake.length - 4);
    let tick = this.levelConfig.baseTickMs - extraSegments * 0.9;
    tick = Math.max(this.levelConfig.minTickMs, tick);
    if (this.isBoosting) {
      tick *= BOOST_SPEED_FACTOR;
    }
    return Math.max(42, tick);
  }

  getInterpolationAlpha() {
    if (this.status !== 'playing' || this.currentTickMs <= 0) return 1;
    return Math.max(0, Math.min(1, this.tickAccumulator / this.currentTickMs));
  }

  isCellOccupied(x, y) {
    if (x < 0 || x >= GRID_COLS || y < 0 || y >= GRID_ROWS) return true;
    if (this.snake.some((s) => s.x === x && s.y === y)) return true;
    if (this.walls.some((w) => w.x === x && w.y === y)) return true;
    if (this.telegraphs.some((t) => t.x === x && t.y === y)) return true;
    if (this.exitGate && this.exitGate.x === x && this.exitGate.y === y) return true;
    if (this.foods.some((f) => f.x === x && f.y === y)) return true;
    if (this.shieldItem && this.shieldItem.x === x && this.shieldItem.y === y) return true;
    return false;
  }

  findFreeCell({ minDistFromHead = 0, avoidHeadCorridor = false, requireMargin = 0 } = {}) {
    const head = this.snake[0];
    const candidates = [];

    for (let y = requireMargin; y < GRID_ROWS - requireMargin; y++) {
      for (let x = requireMargin; x < GRID_COLS - requireMargin; x++) {
        if (this.isCellOccupied(x, y)) continue;
        if (head && minDistFromHead > 0 && manhattan({ x, y }, head) < minDistFromHead) continue;
        if (avoidHeadCorridor && head) {
          let blocked = false;
          for (let step = 1; step <= 5; step++) {
            if (head.x + this.direction.x * step === x && head.y + this.direction.y * step === y) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;
        }
        candidates.push({ x, y });
      }
    }

    if (candidates.length === 0) return null;
    return candidates[this.randInt(0, candidates.length - 1)];
  }

  spawnFood(type = 'normal') {
    const cell = this.findFreeCell({ minDistFromHead: 2 }) || this.findFreeCell();
    if (!cell) return null;

    const ttlMs = type === 'bonus' ? 8500 : null;
    const food = {
      id: this.nextEntityId++,
      x: cell.x,
      y: cell.y,
      type,
      ttlMs,
      remainingMs: ttlMs,
      ageMs: 0,
    };
    this.foods.push(food);
    return food;
  }

  spawnShieldItem() {
    if (this.hasShield || this.shieldItem) return null;
    const cell = this.findFreeCell({ minDistFromHead: 4 });
    if (!cell) return null;
    this.shieldItem = {
      id: this.nextEntityId++,
      x: cell.x,
      y: cell.y,
      ttlMs: 11000,
      remainingMs: 11000,
      ageMs: 0,
    };
    return this.shieldItem;
  }

  spawnTelegraphedHazard() {
    const count = this.level >= 9 ? 2 : 1;
    const currentWallSet = new Set(this.walls.map((w) => `${w.x},${w.y}`));
    for (const t of this.telegraphs) currentWallSet.add(`${t.x},${t.y}`);

    for (let i = 0; i < count; i++) {
      // Try up to 12 candidates to guarantee full board connectivity
      for (let attempt = 0; attempt < 12; attempt++) {
        const cell = this.findFreeCell({ minDistFromHead: 4, avoidHeadCorridor: true, requireMargin: 1 });
        if (!cell) break;
        const key = `${cell.x},${cell.y}`;
        currentWallSet.add(key);
        if (isBoardFullyConnected(currentWallSet)) {
          this.telegraphs.push({
            x: cell.x,
            y: cell.y,
            totalMs: 2800,
            remainingMs: 2800,
          });
          break;
        }
        currentWallSet.delete(key);
      }
    }
  }

  spawnParticles(gridX, gridY, tone = 'accent', count = 10, speed = 2.2) {
    for (let i = 0; i < count; i++) {
      const angle = this.rng() * Math.PI * 2;
      const mag = (0.3 + this.rng() * 0.8) * speed;
      this.particles.push({
        x: gridX + 0.5,
        y: gridY + 0.5,
        vx: Math.cos(angle) * mag,
        vy: Math.sin(angle) * mag,
        size: 0.09 + this.rng() * 0.11,
        tone,
        lifeMs: 300 + this.rng() * 220,
        maxLifeMs: 520,
      });
    }
  }

  spawnRipple(gridX, gridY, tone = 'accent', maxRadius = 2.6) {
    this.ripples.push({
      x: gridX + 0.5,
      y: gridY + 0.5,
      radius: 0.35,
      maxRadius,
      tone,
      lifeMs: 380,
      maxLifeMs: 380,
    });
  }

  addFloatingText(gridX, gridY, text, tone = 'text') {
    this.floatingTexts.push({
      x: gridX + 0.5,
      y: gridY + 0.25,
      text,
      tone,
      lifeMs: 760,
      maxLifeMs: 760,
    });
  }

  updateEffects(dtMs) {
    const dtSec = dtMs / 1000;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dtSec * 3.4;
      p.y += p.vy * dtSec * 3.4;
      p.vx *= 0.92;
      p.vy *= 0.92;
      p.lifeMs -= dtMs;
      if (p.lifeMs <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.lifeMs -= dtMs;
      const progress = 1 - Math.max(0, r.lifeMs) / r.maxLifeMs;
      r.radius = 0.35 + progress * (r.maxRadius - 0.35);
      if (r.lifeMs <= 0) this.ripples.splice(i, 1);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y -= dtSec * 1.25;
      ft.lifeMs -= dtMs;
      if (ft.lifeMs <= 0) this.floatingTexts.splice(i, 1);
    }

    if (this.shakeIntensity > 0) {
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dtSec * 24);
    }
  }

  update(dtMs) {
    const clampedDt = Math.min(dtMs, 100);
    this.updateEffects(clampedDt);

    if (this.status === 'victory') {
      this.victoryBurstTimerMs -= clampedDt;
      if (this.victoryBurstTimerMs <= 0) {
        this.victoryBurstTimerMs = 680;
        const bx = this.randInt(3, GRID_COLS - 4);
        const by = this.randInt(2, GRID_ROWS - 3);
        const tone = this.rng() > 0.45 ? 'accent' : 'bonus';
        this.spawnRipple(bx, by, tone, 3.2);
        this.spawnParticles(bx, by, tone, 10, 2.0);
      }
      return;
    }

    if (this.status === 'level_transition') {
      this.levelTransitionMs -= clampedDt;
      if (this.levelTransitionMs <= 0) {
        this.status = 'playing';
        this.invulnMs = 1100;
        this.emit('level_ready', { level: this.level });
      }
      return;
    }

    if (this.status !== 'playing') return;

    const dtSec = clampedDt / 1000;

    if (this.invulnMs > 0) {
      this.invulnMs = Math.max(0, this.invulnMs - clampedDt);
    }

    // Boost stamina
    if (this.boostRequested && (this.isBoosting ? this.stamina > 0 : this.stamina >= BOOST_MIN_START)) {
      this.isBoosting = true;
      this.stamina = Math.max(0, this.stamina - BOOST_DRAIN_PER_SEC * dtSec);
      if (this.stamina <= 0) this.isBoosting = false;
    } else {
      this.isBoosting = false;
      this.stamina = Math.min(100, this.stamina + BOOST_REGEN_PER_SEC * dtSec);
    }

    // Combo window
    if (this.combo > 1) {
      this.comboTimerMs -= clampedDt;
      if (this.comboTimerMs <= 0) {
        this.combo = 1;
        this.comboTimerMs = 0;
      }
    }

    // Food timers
    for (let i = this.foods.length - 1; i >= 0; i--) {
      const f = this.foods[i];
      f.ageMs += clampedDt;
      if (f.remainingMs !== null) {
        f.remainingMs -= clampedDt;
        if (f.remainingMs <= 0) this.foods.splice(i, 1);
      }
    }
    if (!this.exitGate && !this.foods.some((f) => f.type === 'normal')) {
      this.spawnFood('normal');
    }

    // Shield item timer
    if (this.shieldItem) {
      this.shieldItem.ageMs += clampedDt;
      this.shieldItem.remainingMs -= clampedDt;
      if (this.shieldItem.remainingMs <= 0) this.shieldItem = null;
    }

    // Temporary walls & telegraphs (Level 6+)
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i];
      if (w.temporary) {
        w.remainingMs -= clampedDt;
        if (w.remainingMs <= 0) {
          this.spawnParticles(w.x, w.y, 'wall', 5, 1.4);
          this.walls.splice(i, 1);
        }
      }
    }

    for (let i = this.telegraphs.length - 1; i >= 0; i--) {
      const t = this.telegraphs[i];
      t.remainingMs -= clampedDt;
      if (t.remainingMs <= 0) {
        this.telegraphs.splice(i, 1);
        if (!this.snake.some((s) => s.x === t.x && s.y === t.y) && !(this.exitGate && sameCell(this.exitGate, t))) {
          this.walls.push({ x: t.x, y: t.y, temporary: true, remainingMs: 8500 });
          this.spawnParticles(t.x, t.y, 'wall', 6, 1.5);
        }
      }
    }

    // Optional bonus ring (Level 2+)
    if (this.levelConfig.hasBonusOrb && !this.exitGate) {
      this.spawnTimers.bonusMs -= clampedDt;
      if (this.spawnTimers.bonusMs <= 0) {
        this.spawnTimers.bonusMs = 9500;
        if (!this.foods.some((f) => f.type === 'bonus')) {
          this.spawnFood('bonus');
        }
      }
    }

    // Optional shield micro-item (Level 4+)
    if (this.levelConfig.hasShieldItem && !this.hasShield && !this.shieldItem && !this.exitGate) {
      this.spawnTimers.shieldMs -= clampedDt;
      if (this.spawnTimers.shieldMs <= 0) {
        this.spawnTimers.shieldMs = 13000;
        this.spawnShieldItem();
      }
    }

    // Dynamic telegraphed obstacles (Level 6+)
    if (this.levelConfig.hasDynamicHazards && !this.exitGate) {
      this.spawnTimers.hazardMs -= clampedDt;
      if (this.spawnTimers.hazardMs <= 0) {
        this.spawnTimers.hazardMs = this.levelConfig.hazardIntervalMs;
        if (this.telegraphs.length === 0) {
          this.spawnTelegraphedHazard();
        }
      }
    }

    // Advance discrete grid ticks
    this.currentTickMs = this.computeTickMs();
    this.tickAccumulator += clampedDt;
    while (this.tickAccumulator >= this.currentTickMs && this.status === 'playing') {
      this.tickAccumulator -= this.currentTickMs;
      this.stepTick();
      this.currentTickMs = this.computeTickMs();
    }
  }

  stepTick() {
    this.prevSnake = this.snake.map((s) => ({ ...s }));

    if (this.directionQueue.length > 0) {
      this.direction = this.directionQueue.shift();
    }

    const head = this.snake[0];
    // 1. Wrap seamlessly across arena boundaries (exiting one side enters the opposite side)
    const nextX = (head.x + this.direction.x + GRID_COLS) % GRID_COLS;
    const nextY = (head.y + this.direction.y + GRID_ROWS) % GRID_ROWS;

    // 2. Exit Gate check -> advance to next level!
    if (this.exitGate && this.exitGate.x === nextX && this.exitGate.y === nextY) {
      this.advanceLevel();
      return;
    }

    // 3. Obstacle collision check
    const wallIdx = this.walls.findIndex((w) => w.x === nextX && w.y === nextY);
    if (wallIdx !== -1) {
      if (this.invulnMs > 0) {
        // Brief grace pass-through
      } else if (this.hasShield) {
        this.walls.splice(wallIdx, 1);
        this.consumeShield(nextX, nextY);
      } else {
        this.finishGame('撞到了障碍物');
        return;
      }
    }

    // 4. Self-collision check (tail tip vacates unless growing this tick)
    const willGrow = this.pendingGrowth > 0;
    const checkLen = willGrow ? this.snake.length : this.snake.length - 1;
    let hitSelf = false;
    for (let i = 0; i < checkLen; i++) {
      if (this.snake[i].x === nextX && this.snake[i].y === nextY) {
        hitSelf = true;
        break;
      }
    }
    if (hitSelf) {
      if (this.invulnMs > 0) {
        // Brief grace pass-through
      } else if (this.hasShield) {
        this.consumeShield(nextX, nextY);
      } else {
        this.finishGame('撞到了自己');
        return;
      }
    }

    // 5. Move forward
    this.snake.unshift({ x: nextX, y: nextY });
    if (this.pendingGrowth > 0) {
      this.pendingGrowth -= 1;
      this.prevSnake.push({ ...this.prevSnake[this.prevSnake.length - 1] });
    } else {
      this.snake.pop();
    }

    const newHead = this.snake[0];

    // 6. Food consumption
    for (let i = this.foods.length - 1; i >= 0; i--) {
      if (sameCell(this.foods[i], newHead)) {
        const eaten = this.foods.splice(i, 1)[0];
        this.handleEatFood(eaten);
      }
    }

    // 7. Shield pickup
    if (this.shieldItem && sameCell(this.shieldItem, newHead)) {
      const pos = this.shieldItem;
      this.shieldItem = null;
      this.hasShield = true;
      this.spawnRipple(pos.x, pos.y, 'shield', 2.6);
      this.addFloatingText(pos.x, pos.y, '护盾 +1', 'shield');
      this.emit('shield_pickup');
    }

    this.maxLength = Math.max(this.maxLength, this.snake.length);
  }

  consumeShield(x, y) {
    this.hasShield = false;
    this.invulnMs = 1300;
    this.shakeIntensity = 5;
    this.spawnRipple(x, y, 'shield', 3.4);
    this.spawnParticles(x, y, 'shield', 14, 2.6);
    this.addFloatingText(x, y, '护盾抵挡', 'shield');
    this.emit('shield_break');
  }

  handleEatFood(food) {
    if (this.comboTimerMs > 0) {
      this.combo = Math.min(MAX_COMBO, this.combo + 1);
    } else {
      this.combo = 1;
    }
    this.comboTimerMs = COMBO_WINDOW_MS;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.totalFoodEaten += 1;

    const isBonus = food.type === 'bonus';
    const basePts = isBonus ? 30 : 10;
    const boostMult = this.isBoosting ? BOOST_SCORE_BONUS : 1;
    const gained = Math.round(basePts * this.combo * boostMult);
    this.score += gained;
    this.stamina = Math.min(100, this.stamina + (isBonus ? 35 : 22));

    let trimmed = 0;
    if (isBonus) {
      // Bonus ring trims 2 segments if long enough, keeping high levels nimble
      if (this.snake.length >= 11) {
        trimmed = 2;
        for (let i = 0; i < trimmed; i++) {
          const tail = this.snake.pop();
          if (this.prevSnake.length > this.snake.length) this.prevSnake.pop();
          if (tail) this.spawnParticles(tail.x, tail.y, 'bonus', 4, 1.5);
        }
      }
      this.spawnParticles(food.x, food.y, 'bonus', 14, 2.4);
      this.spawnRipple(food.x, food.y, 'bonus', 2.4);
    } else {
      this.pendingGrowth += 1;
      this.levelFoodEaten += 1;
      this.spawnParticles(food.x, food.y, 'accent', 10, 2.0);
      this.spawnRipple(food.x, food.y, 'accent', 1.9);
    }

    const label = [
      `+${gained}`,
      this.combo >= 2 ? `×${this.combo}` : '',
      trimmed > 0 ? `-${trimmed}节` : '',
    ].filter(Boolean).join(' ');
    this.addFloatingText(food.x, food.y, label, isBonus ? 'bonus' : 'accent');

    if (!isBonus) {
      if (this.levelFoodEaten >= this.targetFood && !this.exitGate) {
        this.openExitGate();
      } else if (!this.exitGate) {
        this.spawnFood('normal');
      }
    }

    this.emit('eat', {
      foodType: food.type,
      gained,
      combo: this.combo,
      isBoosting: this.isBoosting,
    });
  }

  openExitGate() {
    const cell = this.findFreeCell({ minDistFromHead: 4, requireMargin: 1 }) || this.findFreeCell();
    if (!cell) return;
    this.exitGate = { x: cell.x, y: cell.y, ageMs: 0 };
    this.telegraphs = [];
    this.spawnRipple(cell.x, cell.y, 'accent', 3.4);
    this.addFloatingText(cell.x, cell.y, '出口已开', 'accent');
    this.emit('gate_open', { level: this.level });
  }

  advanceLevel() {
    const clearBonus = this.level * 100;
    this.score += clearBonus;
    const clearedLevel = this.level;

    // Campaign finale Easter egg at Level 10!
    if (clearedLevel === CAMPAIGN_FINAL_LEVEL) {
      this.campaignCleared = true;
      this.levelStartScore = this.score;
      this.status = 'victory';
      this.boostRequested = false;
      this.isBoosting = false;
      this.victoryBurstTimerMs = 150;

      // Celebratory minimalist bursts
      const spots = [
        { x: 6, y: 5, tone: 'accent' },
        { x: 17, y: 5, tone: 'bonus' },
        { x: 12, y: 9, tone: 'accent' },
        { x: 8, y: 13, tone: 'bonus' },
        { x: 16, y: 13, tone: 'accent' },
      ];
      for (const s of spots) {
        this.spawnRipple(s.x, s.y, s.tone, 3.8);
        this.spawnParticles(s.x, s.y, s.tone, 14, 2.5);
      }

      this.emit('campaign_victory', {
        level: clearedLevel,
        score: this.score,
        bonus: clearBonus,
        maxCombo: this.maxCombo,
        maxLength: this.maxLength,
      });
      return;
    }

    const nextLevel = clearedLevel + 1;
    this.levelStartScore = this.score;
    this.setupLevel(nextLevel, false);
    this.status = 'level_transition';
    this.levelTransitionMs = 1350;

    this.emit('level_clear', {
      level: this.level,
      bonus: clearBonus,
      obstacleCount: this.walls.length,
      subtitle: this.levelConfig.subtitle,
      score: this.score,
    });
  }

  finishGame(reason) {
    if (this.status === 'gameover') return;
    this.status = 'gameover';
    this.boostRequested = false;
    this.isBoosting = false;
    this.deathReason = reason;
    this.shakeIntensity = 6;

    const head = this.snake[0];
    if (head) {
      this.spawnParticles(head.x, head.y, 'accent', 18, 2.8);
      this.spawnRipple(head.x, head.y, 'accent', 3.2);
    }

    this.emit('gameover', {
      score: this.score,
      level: this.level,
      maxLength: this.maxLength,
      maxCombo: this.maxCombo,
      foodEaten: this.totalFoodEaten,
      reason,
    });
  }
}
