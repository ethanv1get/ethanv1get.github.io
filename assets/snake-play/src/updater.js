export const APP_VERSION = '1.0.1';
export const UPDATE_REPO = 'ethanv1get/snake';

// Native Kotlin APK downloader mirrors (verified live; removed 403/429 dead mirrors)
const CHINA_GITHUB_MIRRORS = [
  'https://tvv.tw/',
  'https://gh-proxy.org/',
  'https://edgeone.gh-proxy.org/',
  'https://cdn.gh-proxy.org/',
  'https://ghproxy.vip/',
];

const SHA256_RE = /^[a-f0-9]{64}$/i;

function parseVersion(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)$/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function isNewerVersion(remote, current = APP_VERSION) {
  const r = parseVersion(remote);
  const c = parseVersion(current);
  if (!r || !c) return false;
  for (let i = 0; i < 3; i += 1) {
    if (r[i] !== c[i]) return r[i] > c[i];
  }
  return false;
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

function buildDownloadUrls(primary, extras = []) {
  const list = [];
  const add = (u) => {
    if (typeof u !== 'string') return;
    const t = u.trim();
    if (t.startsWith('https://') && !list.includes(t)) list.push(t);
  };
  extras.forEach(add);
  add(primary);
  const origin = list.find((u) => u.startsWith('https://github.com/'));
  if (origin) {
    CHINA_GITHUB_MIRRORS.forEach((prefix) => add(`${prefix}${origin}`));
  }
  return list;
}

function buildReleaseUrls(version) {
  const origin = `https://github.com/${UPDATE_REPO}/releases/download/v${version}/Snake-v${version}-arm64.apk`;
  return [...CHINA_GITHUB_MIRRORS.map((prefix) => `${prefix}${origin}`), origin];
}

async function fetchJsonWithSignal(url, signal, fetchImpl = fetch) {
  const res = await fetchImpl(url, {
    cache: 'no-store',
    signal,
  });
  if (!res.ok) throw new Error(String(res.status));
  return await res.json();
}

export function normalizePayload(data) {
  if (!data || typeof data !== 'object') return null;

  // Native version.json payload
  if (typeof data.version === 'string') {
    const ver = data.version.trim().replace(/^v/i, '');
    if (!parseVersion(ver)) return null;
    const urls = buildDownloadUrls(data.downloadUrl, Array.isArray(data.downloadUrls) ? data.downloadUrls : []);
    if (urls.length === 0) return null;
    const sha = typeof data.sha256 === 'string' ? data.sha256.trim().toLowerCase() : '';
    return {
      version: ver,
      notes: typeof data.notes === 'string' && data.notes.trim() ? data.notes.trim() : '优化体验与修复问题',
      sha256: SHA256_RE.test(sha) ? sha : '',
      downloadUrl: urls[0],
      downloadUrls: urls,
    };
  }

  // GitHub Releases API fallback payload (60s cache vs raw 5-min cache)
  if (typeof data.tag_name === 'string') {
    const ver = data.tag_name.trim().replace(/^v/i, '');
    if (!parseVersion(ver)) return null;
    const urls = buildReleaseUrls(ver);
    return {
      version: ver,
      notes: typeof data.body === 'string' && data.body.trim() ? data.body.trim() : '优化体验与修复问题',
      sha256: '',
      downloadUrl: urls[0],
      downloadUrls: urls,
    };
  }

  return null;
}

function mergeUpdateInfo(current, incoming) {
  if (!incoming) return current;
  if (!current) return incoming;
  const cmp = compareVersions(incoming.version, current.version);
  if (cmp > 0) return incoming;
  if (cmp < 0) return current;
  return {
    version: current.version,
    notes: current.notes || incoming.notes,
    sha256: current.sha256 || incoming.sha256,
    downloadUrl: current.sha256 ? current.downloadUrl : (incoming.sha256 ? incoming.downloadUrl : current.downloadUrl),
    downloadUrls: current.downloadUrls.length >= incoming.downloadUrls.length
      ? current.downloadUrls
      : incoming.downloadUrls,
  };
}

export async function checkForAppUpdate({
  fetchImpl = fetch,
  currentVersion = APP_VERSION,
  timeoutMs = 5500,
  shaMergeGraceMs = 700,
  upToDateGraceMs = 900,
} = {}) {
  const bust = Date.now();
  const rawUrl = `https://raw.githubusercontent.com/${UPDATE_REPO}/main/version.json`;
  const apiUrl = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`;

  // All sources verified with Access-Control-Allow-Origin: * (ghproxy.vip omitted here due to missing CORS)
  const sources = [
    { url: `https://tvv.tw/${rawUrl}?t=${bust}`, fresh: true },
    { url: `https://gh-proxy.org/${rawUrl}?t=${bust}`, fresh: true },
    { url: `https://edgeone.gh-proxy.org/${rawUrl}?t=${bust}`, fresh: true },
    { url: `${rawUrl}?t=${bust}`, fresh: true },
    { url: apiUrl, fresh: true },
    { url: `https://tvv.tw/${apiUrl}`, fresh: true },
    { url: `https://cdn.jsdmirror.com/gh/${UPDATE_REPO}@main/version.json?t=${bust}`, fresh: false },
  ];

  return new Promise((resolve) => {
    let best = null;
    let settledCount = 0;
    let done = false;
    let earlyTimer = null;
    const controllers = [];

    const finish = () => {
      if (done) return;
      done = true;
      if (earlyTimer) clearTimeout(earlyTimer);
      clearTimeout(hardTimer);
      controllers.forEach((c) => {
        try { c.abort(); } catch { /* ignore */ }
      });

      if (!best) {
        resolve({ status: 'error', currentVersion });
      } else if (isNewerVersion(best.version, currentVersion)) {
        resolve({ status: 'update-available', currentVersion, latest: best });
      } else {
        resolve({ status: 'up-to-date', currentVersion, latest: best });
      }
    };

    const scheduleEarly = (ms) => {
      if (done || earlyTimer) return;
      earlyTimer = setTimeout(finish, ms);
    };

    const hardTimer = setTimeout(finish, timeoutMs);

    sources.forEach(({ url, fresh }) => {
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      if (controller) controllers.push(controller);

      fetchJsonWithSignal(url, controller ? controller.signal : undefined, fetchImpl)
        .then((json) => {
          if (done) return;
          const info = normalizePayload(json);
          if (!info) return;
          best = mergeUpdateInfo(best, info);

          if (isNewerVersion(best.version, currentVersion)) {
            if (best.sha256) {
              // Fast path: newer release with verified SHA-256 -> resolve immediately
              finish();
            } else {
              // Came from Releases API without SHA-256 -> brief wait for version.json to enrich sha256
              scheduleEarly(shaMergeGraceMs);
            }
          } else if (fresh) {
            // Fresh source reports up-to-date -> brief grace window for Releases API, never hang 5.5s
            scheduleEarly(upToDateGraceMs);
          }
        })
        .catch(() => {})
        .finally(() => {
          settledCount += 1;
          if (!done && settledCount >= sources.length) {
            finish();
          }
        });
    });
  });
}

export function triggerAppUpdate(info) {
  const urls = info.downloadUrls && info.downloadUrls.length > 0 ? info.downloadUrls : [info.downloadUrl];
  if (typeof window !== 'undefined' && window.AndroidBridge && typeof window.AndroidBridge.downloadUpdate === 'function') {
    window.AndroidBridge.downloadUpdate(urls.join('|'), info.version, info.sha256 || '');
  } else if (urls[0]) {
    window.open(urls[0], '_blank', 'noopener');
  }
}
