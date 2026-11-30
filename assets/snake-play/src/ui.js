import { DIRECTIONS, KEY_TO_DIR } from './constants.js';
import { APP_VERSION, checkForAppUpdate, triggerAppUpdate } from './updater.js';

const DUCK_LINES = [
  '嘎！全 10 关通关了。',
  '手速挺稳，边界都快被你穿熟了。',
  '我也住在 ethanv1.top 的首页。',
  '无尽模式已经开了，随时能回来戳我。',
];

function getAndroidBridge() {
  return typeof window !== 'undefined' && window.AndroidBridge ? window.AndroidBridge : null;
}

export class UIController {
  constructor({ engine, renderer, sound, storage }) {
    this.engine = engine;
    this.renderer = renderer;
    this.sound = sound;
    this.storage = storage;
    this.settings = this.storage.getSettings();

    this.lastProgressKey = '';
    this.isViewingKeepsake = false;
    this.duckTapIndex = 0;
    this.cacheElements();
    this.applyPalette(this.settings.palette);
    this.sound.setEnabled(this.settings.soundEnabled);
    this.syncToolbarLabels();
    this.bindEvents();
    this.handleResize();

    this.engine.reset(
      this.storage.data.currentLevel,
      this.storage.data.checkpointScore,
      this.storage.data.campaignCleared
    );
    this.setupAndroidUpdateControl();
    this.renderStartRecord();
    this.syncHud();
    this.showOverlay('start');
  }

  cacheElements() {
    this.el = {
      hudBar: document.getElementById('hud-bar'),
      footerBar: document.getElementById('footer-bar'),
      canvas: document.getElementById('game-canvas'),
      level: document.getElementById('hud-level'),
      progress: document.getElementById('hud-progress'),
      shield: document.getElementById('hud-shield'),
      score: document.getElementById('hud-score'),
      best: document.getElementById('hud-best'),
      combo: document.getElementById('hud-combo'),
      stamina: document.getElementById('hud-stamina'),

      btnPalette: document.getElementById('btn-palette'),
      btnSound: document.getElementById('btn-sound'),
      btnPause: document.getElementById('btn-pause'),
      btnStart: document.getElementById('btn-start'),
      btnStartFrom1: document.getElementById('btn-start-from-1'),
      btnResume: document.getElementById('btn-resume'),
      btnPauseRestart: document.getElementById('btn-pause-restart'),
      btnPauseFrom1: document.getElementById('btn-pause-from-1'),
      btnRetry: document.getElementById('btn-retry'),
      btnGoFrom1: document.getElementById('btn-go-from-1'),
      btnEndless: document.getElementById('btn-endless'),
      btnVictoryClose: document.getElementById('btn-victory-close'),
      btnVictoryFrom1: document.getElementById('btn-victory-from-1'),
      btnOpenKeepsake: document.getElementById('btn-open-keepsake'),
      btnDuckKeepsake: document.getElementById('btn-duck-keepsake'),
      duckSparks: document.getElementById('duck-sparks'),
      duckBubble: document.getElementById('duck-bubble'),
      btnTouchBoost: document.getElementById('btn-touch-boost'),

      overlayStart: document.getElementById('overlay-start'),
      overlayPause: document.getElementById('overlay-pause'),
      overlayLevel: document.getElementById('overlay-level'),
      overlayVictory: document.getElementById('overlay-victory'),
      overlayGameover: document.getElementById('overlay-gameover'),

      startRecord: document.getElementById('start-record'),
      bannerLevel: document.getElementById('banner-level'),
      bannerSub: document.getElementById('banner-sub'),

      vicLabel1: document.getElementById('vic-label-1'),
      vicLabel2: document.getElementById('vic-label-2'),
      vicLabel3: document.getElementById('vic-label-3'),
      vicScore: document.getElementById('vic-score'),
      vicCombo: document.getElementById('vic-combo'),
      vicBest: document.getElementById('vic-best'),

      goBadge: document.getElementById('go-badge'),
      goReason: document.getElementById('go-reason'),
      goLevel: document.getElementById('go-level'),
      goScore: document.getElementById('go-score'),
      goBest: document.getElementById('go-best'),

      updateRow: document.getElementById('app-update-row'),
      btnCheckUpdate: document.getElementById('btn-check-update'),
      btnRecheckUpdate: document.getElementById('btn-recheck-update'),
      updateStatus: document.getElementById('update-status'),
    };
  }

  bindEvents() {
    window.addEventListener('resize', () => this.handleResize());

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.engine.status === 'playing') {
        this.engine.pause();
        this.showOverlay('pause');
      }
    });

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }

      if (e.code === 'KeyM' && !e.repeat) {
        this.toggleSound();
        return;
      }

      if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) {
        if (this.isViewingKeepsake) {
          this.closeKeepsakeModal();
          return;
        }
        this.togglePause();
        return;
      }

      if (e.code === 'KeyR' && !e.repeat) {
        if (this.engine.status === 'playing' || this.engine.status === 'paused' || this.engine.status === 'gameover') {
          this.retryCurrentLevel();
        }
        return;
      }

      if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) {
        if (this.engine.status === 'idle') {
          this.startCurrentLevel();
          return;
        }
        if (this.engine.status === 'gameover') {
          this.retryCurrentLevel();
          return;
        }
        if (this.engine.status === 'victory') {
          this.enterEndlessMode();
          return;
        }
      }

      if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        if (this.engine.status === 'playing') {
          this.engine.setBoost(true);
        }
        return;
      }

      const dir = KEY_TO_DIR[e.code];
      if (dir) {
        if (this.engine.status === 'idle') {
          this.startCurrentLevel();
          this.engine.queueDirection(dir);
        } else if (this.engine.status === 'playing' || this.engine.status === 'level_transition') {
          this.engine.queueDirection(dir);
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this.engine.setBoost(false);
      }
    });

    this.el.btnStart.addEventListener('click', () => {
      this.sound.playClick();
      this.startCurrentLevel();
    });

    this.el.btnStartFrom1.addEventListener('click', () => {
      this.sound.playClick();
      this.startFromLevelOne();
    });

    this.el.btnRetry.addEventListener('click', () => {
      this.sound.playClick();
      this.retryCurrentLevel();
    });

    this.el.btnGoFrom1.addEventListener('click', () => {
      this.sound.playClick();
      this.startFromLevelOne();
    });

    this.el.btnResume.addEventListener('click', () => {
      this.sound.playClick();
      this.engine.start();
      this.hideOverlays();
    });

    this.el.btnPauseRestart.addEventListener('click', () => {
      this.sound.playClick();
      this.retryCurrentLevel();
    });

    this.el.btnPauseFrom1.addEventListener('click', () => {
      this.sound.playClick();
      this.startFromLevelOne();
    });

    this.el.btnEndless.addEventListener('click', () => {
      this.sound.playClick();
      this.isViewingKeepsake = false;
      this.enterEndlessMode();
    });

    this.el.btnVictoryClose?.addEventListener('click', () => {
      this.sound.playClick();
      this.closeKeepsakeModal();
    });

    this.el.btnVictoryFrom1.addEventListener('click', () => {
      this.sound.playClick();
      this.isViewingKeepsake = false;
      this.startFromLevelOne();
    });

    this.el.btnOpenKeepsake?.addEventListener('click', () => {
      this.sound.playDuckChirp();
      this.vibrate(14);
      this.openKeepsakeModal();
    });

    this.el.btnDuckKeepsake?.addEventListener('click', () => {
      this.pokeDuckKeepsake();
    });

    this.el.btnPause.addEventListener('click', () => {
      this.sound.playClick();
      this.togglePause();
    });

    this.el.btnSound.addEventListener('click', () => this.toggleSound());

    this.el.btnPalette.addEventListener('click', () => {
      this.sound.playClick();
      const next = this.settings.palette === 'light' ? 'dark' : 'light';
      this.settings = this.storage.updateSettings({ palette: next });
      this.applyPalette(next);
      this.syncToolbarLabels();
    });

    // Touch D-Pad
    document.querySelectorAll('.dpad-btn').forEach((btn) => {
      const trigger = (e) => {
        e.preventDefault();
        const dir = DIRECTIONS[btn.dataset.dir];
        if (dir && this.engine.status === 'playing') {
          this.engine.queueDirection(dir);
        }
      };
      btn.addEventListener('touchstart', trigger, { passive: false });
      btn.addEventListener('mousedown', trigger);
    });

    const boostOn = (e) => {
      e.preventDefault();
      if (this.engine.status === 'playing') this.engine.setBoost(true);
    };
    const boostOff = () => this.engine.setBoost(false);
    this.el.btnTouchBoost.addEventListener('touchstart', boostOn, { passive: false });
    this.el.btnTouchBoost.addEventListener('touchend', boostOff);
    this.el.btnTouchBoost.addEventListener('mousedown', boostOn);
    this.el.btnTouchBoost.addEventListener('mouseup', boostOff);
    this.el.btnTouchBoost.addEventListener('mouseleave', boostOff);

    // Canvas swipe
    let swipeStart = null;
    this.el.canvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        swipeStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }
    }, { passive: true });

    this.el.canvas.addEventListener('touchend', (e) => {
      if (!swipeStart || e.changedTouches.length === 0) return;
      const dx = e.changedTouches[0].clientX - swipeStart.x;
      const dy = e.changedTouches[0].clientY - swipeStart.y;
      swipeStart = null;
      if (Math.hypot(dx, dy) < 24) return;
      if (Math.abs(dx) > Math.abs(dy)) {
        this.engine.queueDirection(dx > 0 ? DIRECTIONS.RIGHT : DIRECTIONS.LEFT);
      } else {
        this.engine.queueDirection(dy > 0 ? DIRECTIONS.DOWN : DIRECTIONS.UP);
      }
    }, { passive: true });
  }

  handleResize() {
    const isTouchLayout = window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 640;
    const availW = Math.max(280, Math.min(820, window.innerWidth - 28));
    const reservedH = isTouchLayout ? 295 : 135;
    const availH = Math.max(220, Math.min(620, window.innerHeight - reservedH));
    this.renderer.resize(availW, availH);

    const frameW = `${this.renderer.width + 2}px`;
    this.el.hudBar.style.maxWidth = frameW;
    this.el.footerBar.style.maxWidth = frameW;
  }

  applyPalette(paletteId) {
    const resolved = paletteId === 'dark' ? 'dark' : 'light';
    document.body.dataset.palette = resolved;
    try {
      getAndroidBridge()?.setSystemBarPalette(resolved);
    } catch {
      // Ignore outside Android WebView
    }
  }

  vibrate(ms = 12) {
    try {
      const bridge = getAndroidBridge();
      if (bridge && typeof bridge.vibrate === 'function') {
        bridge.vibrate(ms);
      }
    } catch {
      // Ignore
    }
  }

  setupAndroidUpdateControl() {
    const bridge = getAndroidBridge();
    if (!bridge || !this.el.updateRow || !this.el.btnCheckUpdate) return;
    document.getElementById('web-back-row')?.classList.add('hidden');
    document.getElementById('footer-back-link')?.classList.add('hidden');
    this.el.updateRow.classList.remove('hidden');
    this.el.btnCheckUpdate.textContent = `v${APP_VERSION} · 检查更新`;
    let pendingUpdate = null;
    let checking = false;

    const runCheck = async () => {
      if (checking) return;
      checking = true;
      pendingUpdate = null;
      this.el.btnRecheckUpdate?.classList.add('hidden');
      this.el.btnCheckUpdate.disabled = true;
      this.el.btnCheckUpdate.textContent = `v${APP_VERSION} · 检查更新`;
      this.el.updateStatus.textContent = '正在检查新版本…';
      try {
        const res = await checkForAppUpdate();
        if (res.status === 'update-available' && res.latest) {
          pendingUpdate = res.latest;
          this.el.btnCheckUpdate.textContent = `立即更新至 v${res.latest.version}`;
          this.el.updateStatus.textContent = res.latest.notes || '发现新版本，点击即可应用内覆盖更新';
          this.el.btnRecheckUpdate?.classList.remove('hidden');
        } else if (res.status === 'up-to-date') {
          this.el.updateStatus.textContent = `已是最新版本（v${APP_VERSION}）`;
        } else {
          this.el.updateStatus.textContent = '检查失败，请稍后重试';
        }
      } finally {
        checking = false;
        this.el.btnCheckUpdate.disabled = false;
      }
    };

    this.el.btnCheckUpdate.addEventListener('click', async () => {
      this.sound.playClick();
      if (pendingUpdate) {
        triggerAppUpdate(pendingUpdate);
        return;
      }
      await runCheck();
    });

    this.el.btnRecheckUpdate?.addEventListener('click', async () => {
      this.sound.playClick();
      await runCheck();
    });
  }

  resetDuckInteraction() {
    this.duckTapIndex = 0;
    if (this.el.duckBubble) {
      this.el.duckBubble.textContent = '点点小鸭子';
      this.el.duckBubble.classList.remove('active');
    }
  }

  pokeDuckKeepsake() {
    this.sound.playDuckChirp();
    this.vibrate(14);

    if (this.el.btnDuckKeepsake) {
      this.el.btnDuckKeepsake.classList.remove('hop');
      void this.el.btnDuckKeepsake.offsetWidth;
      this.el.btnDuckKeepsake.classList.add('hop');
    }

    if (this.el.duckSparks) {
      this.el.duckSparks.innerHTML = '';
      const count = 8;
      for (let i = 0; i < count; i += 1) {
        const dot = document.createElement('span');
        dot.className = `duck-spark${i % 2 === 0 ? '' : ' accent'}`;
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.3;
        const dist = 46 + Math.random() * 18;
        dot.style.setProperty('--sx', `${Math.round(Math.cos(ang) * dist)}px`);
        dot.style.setProperty('--sy', `${Math.round(Math.sin(ang) * dist)}px`);
        this.el.duckSparks.appendChild(dot);
      }
    }

    if (this.el.duckBubble) {
      this.el.duckBubble.textContent = DUCK_LINES[this.duckTapIndex % DUCK_LINES.length];
      this.el.duckBubble.classList.add('active');
      this.duckTapIndex += 1;
    }
  }

  openKeepsakeModal() {
    this.isViewingKeepsake = true;
    this.resetDuckInteraction();
    if (this.el.vicLabel1) this.el.vicLabel1.textContent = '最高关卡';
    if (this.el.vicLabel2) this.el.vicLabel2.textContent = '当前进度';
    if (this.el.vicLabel3) this.el.vicLabel3.textContent = '历史最高';
    this.el.vicScore.textContent = `第 ${Math.max(10, this.storage.data.bestLevel)} 关`;
    this.el.vicCombo.textContent = `第 ${this.storage.data.currentLevel} 关`;
    this.el.vicBest.textContent = this.storage.data.bestScore;
    this.el.btnEndless.classList.add('hidden');
    this.el.btnVictoryFrom1.classList.add('hidden');
    this.el.btnVictoryClose?.classList.remove('hidden');
    this.showOverlay('victory');
  }

  closeKeepsakeModal() {
    this.isViewingKeepsake = false;
    this.showOverlay('start');
  }

  syncToolbarLabels() {
    this.el.btnPalette.textContent = this.settings.palette === 'light' ? '墨黑' : '素白';
    this.el.btnSound.textContent = this.settings.soundEnabled ? '声开' : '静音';
  }

  toggleSound() {
    this.settings = this.storage.updateSettings({ soundEnabled: !this.settings.soundEnabled });
    this.sound.setEnabled(this.settings.soundEnabled);
    this.syncToolbarLabels();
    if (this.settings.soundEnabled) this.sound.playClick();
  }

  togglePause() {
    if (this.engine.status === 'playing') {
      this.engine.pause();
      this.el.btnPauseRestart.textContent = `重玩第 ${this.engine.level} 关`;
      this.el.btnPauseFrom1.classList.toggle('hidden', this.engine.level <= 1);
      this.showOverlay('pause');
    } else if (this.engine.status === 'paused') {
      this.engine.start();
      this.hideOverlays();
    }
  }

  startCurrentLevel() {
    this.hideOverlays();
    this.engine.start();
    this.syncHud();
  }

  retryCurrentLevel() {
    this.hideOverlays();
    this.engine.retryCurrentLevel();
    this.syncHud();
  }

  startFromLevelOne() {
    this.storage.resetProgress();
    this.engine.reset(1, 0, this.storage.data.campaignCleared);
    this.hideOverlays();
    this.engine.start();
    this.renderStartRecord();
    this.syncHud();
  }

  enterEndlessMode() {
    this.hideOverlays();
    this.engine.continueEndless();
    this.syncHud();
  }

  renderStartRecord() {
    const { bestScore, bestLevel, currentLevel, campaignCleared } = this.storage.data;
    const parts = [];
    if (campaignCleared) parts.push('✦ 已通关');
    if (bestScore > 0 || bestLevel > 1) {
      parts.push(`最高第 ${bestLevel} 关 · ${bestScore} 分`);
    }
    if (parts.length > 0) {
      this.el.startRecord.textContent = parts.join(' · ');
      this.el.startRecord.classList.remove('hidden');
    } else {
      this.el.startRecord.classList.add('hidden');
    }

    this.el.btnOpenKeepsake?.classList.toggle('hidden', !campaignCleared);

    if (currentLevel > 1) {
      this.el.btnStart.textContent = `继续第 ${currentLevel} 关`;
      this.el.btnStartFrom1.classList.remove('hidden');
    } else {
      this.el.btnStart.textContent = '开始游戏';
      this.el.btnStartFrom1.classList.add('hidden');
    }
  }

  hideOverlays() {
    this.el.overlayStart.classList.add('hidden');
    this.el.overlayPause.classList.add('hidden');
    this.el.overlayLevel.classList.add('hidden');
    this.el.overlayVictory.classList.add('hidden');
    this.el.overlayGameover.classList.add('hidden');
  }

  showOverlay(name) {
    this.hideOverlays();
    if (name === 'start') this.el.overlayStart.classList.remove('hidden');
    else if (name === 'pause') this.el.overlayPause.classList.remove('hidden');
    else if (name === 'level') this.el.overlayLevel.classList.remove('hidden');
    else if (name === 'victory') this.el.overlayVictory.classList.remove('hidden');
    else if (name === 'gameover') this.el.overlayGameover.classList.remove('hidden');
  }

  handleEngineEvent(ev) {
    switch (ev.type) {
      case 'eat':
        if (ev.foodType === 'bonus') {
          this.sound.playBonus();
          this.vibrate(18);
        } else {
          this.sound.playEat(ev.combo, ev.isBoosting);
          this.vibrate(10);
        }
        break;
      case 'shield_pickup':
        this.sound.playShieldPickup();
        this.vibrate(14);
        break;
      case 'shield_break':
        this.sound.playShieldBreak();
        this.vibrate(30);
        break;
      case 'gate_open':
        this.sound.playGateOpen();
        this.vibrate(18);
        break;
      case 'level_clear':
        this.sound.playLevelClear();
        this.vibrate(26);
        this.storage.saveCheckpoint({
          level: ev.level,
          score: ev.score ?? this.engine.score,
          campaignCleared: this.engine.campaignCleared,
        });
        this.el.bannerLevel.textContent = `第 ${ev.level} 关`;
        this.el.bannerSub.textContent = ev.subtitle;
        this.showOverlay('level');
        break;
      case 'campaign_victory':
        this.isViewingKeepsake = false;
        this.resetDuckInteraction();
        this.sound.playCampaignVictory();
        this.vibrate(40);
        this.storage.saveCheckpoint({
          level: ev.level + 1,
          score: ev.score,
          campaignCleared: true,
        });
        this.storage.recordRun({
          score: ev.score,
          level: ev.level,
          maxLength: ev.maxLength,
          campaignCleared: true,
        });
        if (this.el.vicLabel1) this.el.vicLabel1.textContent = '通关得分';
        if (this.el.vicLabel2) this.el.vicLabel2.textContent = '最高连击';
        if (this.el.vicLabel3) this.el.vicLabel3.textContent = '历史最高';
        this.el.vicScore.textContent = ev.score;
        this.el.vicCombo.textContent = `×${ev.maxCombo}`;
        this.el.vicBest.textContent = this.storage.data.bestScore;
        this.el.btnEndless.classList.remove('hidden');
        this.el.btnVictoryFrom1.classList.remove('hidden');
        this.el.btnVictoryClose?.classList.add('hidden');
        this.renderStartRecord();
        this.syncHud();
        this.showOverlay('victory');
        break;
      case 'level_ready':
        this.el.overlayLevel.classList.add('hidden');
        break;
      case 'gameover':
        this.sound.playGameOver();
        this.vibrate(45);
        this.handleGameOver(ev);
        break;
      default:
        break;
    }
  }

  handleGameOver(summary) {
    const res = this.storage.recordRun({
      score: summary.score,
      level: summary.level,
      maxLength: summary.maxLength,
      campaignCleared: this.engine.campaignCleared,
    });
    this.el.goBadge.classList.toggle('hidden', !res.isNewRecord);
    this.el.goReason.textContent = summary.reason || '';
    this.el.goLevel.textContent = `第 ${summary.level} 关`;
    this.el.goScore.textContent = summary.score;
    this.el.goBest.textContent = res.bestScore;
    this.el.btnRetry.textContent = `重玩第 ${summary.level} 关`;
    this.el.btnGoFrom1.classList.toggle('hidden', summary.level <= 1);
    this.renderStartRecord();
    this.syncHud();
    this.showOverlay('gameover');
  }

  syncHud() {
    const e = this.engine;
    this.el.level.textContent = `第 ${e.level} 关`;
    this.el.score.textContent = e.score;
    this.el.best.textContent = Math.max(this.storage.data.bestScore, e.score);

    // Combo pill only shown when >= 2
    if (e.combo >= 2) {
      this.el.combo.textContent = `×${e.combo}`;
      this.el.combo.classList.remove('hidden');
    } else {
      this.el.combo.classList.add('hidden');
    }

    // Shield indicator
    this.el.shield.classList.toggle('hidden', !e.hasShield);

    // Progress dots (or '出口已开' text once gate opens)
    const progressKey = e.exitGate ? 'gate' : `${e.levelFoodEaten}/${e.targetFood}`;
    if (progressKey !== this.lastProgressKey) {
      this.lastProgressKey = progressKey;
      if (e.exitGate) {
        this.el.progress.innerHTML = '<span class="gate-hint">出口已开 · 穿入过关</span>';
      } else if (e.targetFood <= 10) {
        let html = '';
        for (let i = 0; i < e.targetFood; i++) {
          html += `<span class="pip ${i < e.levelFoodEaten ? 'filled' : ''}"></span>`;
        }
        this.el.progress.innerHTML = html;
      } else {
        this.el.progress.innerHTML = `<span class="stat-label">${e.levelFoodEaten} / ${e.targetFood}</span>`;
      }
    }

    // Stamina hairline bar
    this.el.stamina.style.width = `${Math.round(e.stamina)}%`;
    this.el.stamina.classList.toggle('active', e.isBoosting);
  }
}
