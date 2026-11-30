import { SoundEngine } from './audio.js';
import { SnakeEngine } from './engine.js';
import { GameRenderer } from './renderer.js';
import { StorageManager } from './storage.js';
import { UIController } from './ui.js';

const storage = new StorageManager();
const sound = new SoundEngine({ enabled: storage.getSettings().soundEnabled });

let ui = null;
const engine = new SnakeEngine({
  onEvent: (event) => {
    if (ui) ui.handleEngineEvent(event);
  },
});

const canvas = document.getElementById('game-canvas');
const renderer = new GameRenderer(canvas);
ui = new UIController({ engine, renderer, sound, storage });

let lastFrame = performance.now();

function loop(now) {
  const dtMs = Math.min(64, Math.max(0, now - lastFrame));
  lastFrame = now;

  engine.update(dtMs);
  renderer.render(engine, {
    paletteId: ui.settings.palette,
    nowMs: now,
  });

  if (engine.status === 'playing' || engine.status === 'level_transition') {
    ui.syncHud();
  }

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);

window.__MINIMAL_SNAKE__ = { engine, renderer, storage, ui };
