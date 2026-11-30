const STORAGE_KEY = 'minimal_snake_save_v1';

function createDefaultSave() {
  return {
    bestScore: 0,
    bestLevel: 1,
    bestLength: 4,
    currentLevel: 1,
    checkpointScore: 0,
    campaignCleared: false,
    gamesPlayed: 0,
    settings: {
      palette: 'light', // 'light' | 'dark'
      soundEnabled: true,
    },
  };
}

export class StorageManager {
  constructor(storageBackend = null) {
    this.backend = storageBackend || (typeof globalThis !== 'undefined' && globalThis.localStorage ? globalThis.localStorage : null);
    this.data = this.load();
  }

  load() {
    const fallback = createDefaultSave();
    if (!this.backend) return fallback;
    try {
      const raw = this.backend.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return {
        bestScore: Number(parsed.bestScore) || 0,
        bestLevel: Math.max(1, Number(parsed.bestLevel) || 1),
        bestLength: Math.max(4, Number(parsed.bestLength) || 4),
        currentLevel: Math.max(1, Number(parsed.currentLevel) || 1),
        checkpointScore: Math.max(0, Number(parsed.checkpointScore) || 0),
        campaignCleared: Boolean(parsed.campaignCleared),
        gamesPlayed: Number(parsed.gamesPlayed) || 0,
        settings: {
          ...fallback.settings,
          ...(parsed.settings || {}),
        },
      };
    } catch {
      return fallback;
    }
  }

  save() {
    if (!this.backend) return;
    try {
      this.backend.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore private browsing or quota errors
    }
  }

  getSettings() {
    return { ...this.data.settings };
  }

  updateSettings(partial) {
    this.data.settings = { ...this.data.settings, ...partial };
    this.save();
    return this.getSettings();
  }

  saveCheckpoint({ level, score, campaignCleared = false }) {
    this.data.currentLevel = Math.max(1, Math.floor(level));
    this.data.checkpointScore = Math.max(0, Math.floor(score));
    this.data.bestLevel = Math.max(this.data.bestLevel, this.data.currentLevel);
    this.data.bestScore = Math.max(this.data.bestScore, this.data.checkpointScore);
    if (campaignCleared) {
      this.data.campaignCleared = true;
    }
    this.save();
  }

  resetProgress() {
    this.data.currentLevel = 1;
    this.data.checkpointScore = 0;
    this.save();
  }

  recordRun({ score = 0, level = 1, maxLength = 4, campaignCleared = false }) {
    const prevBestScore = this.data.bestScore;
    const isNewRecord = score > prevBestScore && score > 0;
    this.data.bestScore = Math.max(this.data.bestScore, score);
    this.data.bestLevel = Math.max(this.data.bestLevel, level);
    this.data.bestLength = Math.max(this.data.bestLength, maxLength);
    if (campaignCleared) {
      this.data.campaignCleared = true;
    }
    this.data.gamesPlayed += 1;
    this.save();

    return {
      isNewRecord,
      bestScore: this.data.bestScore,
      bestLevel: this.data.bestLevel,
      bestLength: this.data.bestLength,
    };
  }
}
