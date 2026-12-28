import type { AnalysisItem, DmmTradeItem, DrawingItem, NoteItem, TradeReviewRecord } from '../types';

const SYNC_CFG_KEY = 'usdjpy_cloud_sync_cfg_v1';
const GIST_FILENAME = 'usdjpy-analyzer-sync.json';
const GIST_DESC = 'USD/JPY Analyzer Private Sync (DMM Trades, Notes, Drawings)';

export interface CloudSyncConfig {
  token: string;
  gistId: string;
  lastSyncedAt: number;
}

export interface CloudSnapshot {
  version: number;
  updatedAt: number;
  trades: DmmTradeItem[];
  notes: NoteItem[];
  drawings: DrawingItem[];
  customAnalyses: AnalysisItem[];
  tradeReviews?: TradeReviewRecord[];
}

export function getCloudSyncConfig(): CloudSyncConfig | null {
  try {
    const raw = localStorage.getItem(SYNC_CFG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CloudSyncConfig;
    if (!parsed?.token || !parsed?.gistId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveCloudSyncConfig(cfg: CloudSyncConfig | null) {
  if (!cfg) {
    localStorage.removeItem(SYNC_CFG_KEY);
    return;
  }
  localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(cfg));
}

export function buildMobileSyncLink(): string | null {
  const cfg = getCloudSyncConfig();
  if (!cfg) return null;
  const payload = btoa(JSON.stringify({ t: cfg.token, g: cfg.gistId }));
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#sync=${encodeURIComponent(payload)}`;
}

// Parse `#sync=...` once on mobile/iPad boot, store in localStorage, and immediately scrub URL hash
export function consumeSyncHashOnBoot(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = window.location.hash || '';
  if (!hash.startsWith('#sync=')) return false;
  try {
    const encoded = decodeURIComponent(hash.slice('#sync='.length));
    const decoded = JSON.parse(atob(encoded)) as { t?: string; g?: string };
    if (decoded?.t && decoded?.g) {
      saveCloudSyncConfig({
        token: decoded.t,
        gistId: decoded.g,
        lastSyncedAt: 0,
      });
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      return true;
    }
  } catch {
    // ignore malformed hash
  }
  return false;
}

async function ghFetch(url: string, token: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.message || `GitHub Gist API 错误 (${res.status})`);
  }
  return res.json();
}

export async function connectCloudSync(
  rawToken: string,
  initialLocal: Omit<CloudSnapshot, 'version' | 'updatedAt'>
): Promise<{ config: CloudSyncConfig; pulled: CloudSnapshot | null }> {
  const token = rawToken.trim();
  if (!token) throw new Error('请输入 GitHub Token');

  // 1. Look for existing secret sync gist under this account
  const gists = (await ghFetch('https://api.github.com/gists?per_page=50', token)) as Array<{
    id: string;
    files?: Record<string, { filename?: string }>;
  }>;
  const existing = gists.find((g) => g.files && Boolean(g.files[GIST_FILENAME]));

  if (existing) {
    const cfg: CloudSyncConfig = { token, gistId: existing.id, lastSyncedAt: Date.now() };
    saveCloudSyncConfig(cfg);
    const pulled = await pullCloudSnapshot();
    // If cloud is empty but local has data, push local data up immediately
    if (
      pulled &&
      pulled.trades.length === 0 &&
      pulled.notes.length === 0 &&
      pulled.drawings.length === 0 &&
      (initialLocal.trades.length > 0 || initialLocal.notes.length > 0 || initialLocal.drawings.length > 0)
    ) {
      await pushCloudSnapshot(initialLocal);
      return { config: getCloudSyncConfig() || cfg, pulled: null };
    }
    return { config: getCloudSyncConfig() || cfg, pulled };
  }

  // 2. Otherwise create a brand-new private (secret) gist with current local data
  const snapshot: CloudSnapshot = {
    version: 1,
    updatedAt: Date.now(),
    ...initialLocal,
  };
  const created = (await ghFetch('https://api.github.com/gists', token, {
    method: 'POST',
    body: JSON.stringify({
      description: GIST_DESC,
      public: false,
      files: {
        [GIST_FILENAME]: { content: JSON.stringify(snapshot) },
      },
    }),
  })) as { id: string };

  const cfg: CloudSyncConfig = { token, gistId: created.id, lastSyncedAt: Date.now() };
  saveCloudSyncConfig(cfg);
  return { config: cfg, pulled: null };
}

export async function pushCloudSnapshot(
  data: Omit<CloudSnapshot, 'version' | 'updatedAt'>
): Promise<boolean> {
  const cfg = getCloudSyncConfig();
  if (!cfg) return false;
  const snapshot: CloudSnapshot = {
    version: 1,
    updatedAt: Date.now(),
    ...data,
  };
  await ghFetch(`https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`, cfg.token, {
    method: 'PATCH',
    body: JSON.stringify({
      files: {
        [GIST_FILENAME]: { content: JSON.stringify(snapshot) },
      },
    }),
  });
  saveCloudSyncConfig({ ...cfg, lastSyncedAt: Date.now() });
  return true;
}

export async function pullCloudSnapshot(): Promise<CloudSnapshot | null> {
  const cfg = getCloudSyncConfig();
  if (!cfg) return null;
  const gist = (await ghFetch(
    `https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`,
    cfg.token
  )) as {
    files?: Record<string, { content?: string; truncated?: boolean; raw_url?: string }>;
  };
  const file = gist.files?.[GIST_FILENAME];
  if (!file) return null;

  let text = file.content || '';
  if (file.truncated && file.raw_url) {
    const rawRes = await fetch(file.raw_url);
    if (rawRes.ok) text = await rawRes.text();
  }
  if (!text) return null;

  const parsed = JSON.parse(text) as Partial<CloudSnapshot>;
  saveCloudSyncConfig({ ...cfg, lastSyncedAt: Date.now() });
  return {
    version: parsed.version || 1,
    updatedAt: parsed.updatedAt || Date.now(),
    trades: Array.isArray(parsed.trades) ? parsed.trades : [],
    notes: Array.isArray(parsed.notes) ? parsed.notes : [],
    drawings: Array.isArray(parsed.drawings) ? parsed.drawings : [],
    customAnalyses: Array.isArray(parsed.customAnalyses) ? parsed.customAnalyses : [],
    tradeReviews: Array.isArray(parsed.tradeReviews) ? parsed.tradeReviews : [],
  };
}
