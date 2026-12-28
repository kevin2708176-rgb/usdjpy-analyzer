import type {
  AnalysisItem,
  DmmTradeItem,
  DrawingItem,
  MacroNewsEvent,
  MarketResponse,
  NetworkInfo,
  NoteItem,
  NoteSentiment,
  SettingsState,
  Timeframe,
  TradeReviewRecord,
} from './types';
import {
  connectCloudSync,
  getCloudSyncConfig,
  pullCloudSnapshot,
  pushCloudSnapshot,
} from './utils/cloudSync';

const LS_KEYS = {
  notes: 'usdjpy_notes_v1',
  drawings: 'usdjpy_drawings_v1',
  trades: 'usdjpy_dmm_trades_v1',
  tradeReviews: 'usdjpy_trade_reviews_v1',
  customAnalyses: 'usdjpy_custom_analyses_v1',
  settings: 'usdjpy_settings_v1',
};

let staticModeDetected: boolean | null =
  typeof window !== 'undefined' &&
  (window.location.hostname.endsWith('github.io') || window.location.protocol === 'file:')
    ? true
    : null;

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeLS<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function getAllLocalSyncData() {
  return {
    trades: readLS<DmmTradeItem[]>(LS_KEYS.trades, []),
    notes: readLS<NoteItem[]>(LS_KEYS.notes, []),
    drawings: readLS<DrawingItem[]>(LS_KEYS.drawings, []),
    customAnalyses: readLS<AnalysisItem[]>(LS_KEYS.customAnalyses, []),
    tradeReviews: readLS<TradeReviewRecord[]>(LS_KEYS.tradeReviews, []),
  };
}

async function autoPushCloudIfConnected() {
  if (!getCloudSyncConfig()) return;
  try {
    await pushCloudSnapshot(getAllLocalSyncData());
  } catch {
    // non-fatal; user can retry manually in settings
  }
}

async function fetchStaticJson<T>(file: string, bustCache = false): Promise<T> {
  const url = bustCache ? `./static-data/${file}?t=${Date.now()}` : `./static-data/${file}`;
  const res = await fetch(url, bustCache ? { cache: 'no-store' } : undefined);
  if (!res.ok) throw new Error(`静态数据加载失败 (${file}: ${res.status})`);
  return (await res.json()) as T;
}

async function fetchLiveSpotUsdJpy(): Promise<{ rate: number; updatedAt: number } | null> {
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      cache: 'no-store',
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      rates?: { JPY?: number };
      time_last_update_unix?: number;
    };
    const rate = json?.rates?.JPY;
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 50 || rate >= 250) {
      return null;
    }
    return {
      rate: Number(rate.toFixed(3)),
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

function mergeSpotRateIntoMarket(market: MarketResponse, spot: { rate: number; updatedAt: number }): MarketResponse {
  if (!market.candles || market.candles.length === 0) return market;
  const candles = market.candles.map((c) => ({ ...c }));
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];

  // Update the latest candle's close/high/low with the real-time spot rate
  last.close = spot.rate;
  last.high = Number(Math.max(last.high, spot.rate).toFixed(3));
  last.low = Number(Math.min(last.low, spot.rate).toFixed(3));

  const prevClose = prev ? prev.close : last.open;
  const change = Number((spot.rate - prevClose).toFixed(3));
  const changePct = prevClose ? Number(((change / prevClose) * 100).toFixed(2)) : 0;

  return {
    ...market,
    candles,
    lastPrice: spot.rate,
    prevClose,
    change,
    changePct,
    updatedAt: spot.updatedAt,
    source: `${market.source} + 实时现价`,
  };
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('NON_JSON_RESPONSE');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

async function isStaticMode(): Promise<boolean> {
  if (staticModeDetected !== null) return staticModeDetected;
  try {
    await request<NetworkInfo>('/api/network-info');
    staticModeDetected = false;
  } catch {
    staticModeDetected = true;
  }
  return staticModeDetected;
}

function buildLocalDeepAnalysis(
  timeframe: Timeframe,
  startTime: number,
  endTime: number,
  market: MarketResponse,
  news: MacroNewsEvent[],
  userPrompt?: string,
  existingId?: string
): AnalysisItem {
  const minT = Math.min(startTime, endTime);
  const maxT = Math.max(startTime, endTime);
  const candles = market.candles;
  let startIdx = candles.findIndex((c) => c.time >= minT);
  if (startIdx < 0) startIdx = 0;
  let endIdx = candles.length - 1;
  for (let i = candles.length - 1; i >= 0; i--) {
    if (candles[i].time <= maxT) {
      endIdx = i;
      break;
    }
  }
  if (endIdx < startIdx) endIdx = startIdx;

  const slice = candles.slice(startIdx, endIdx + 1);
  const startC = slice[0];
  const endC = slice[slice.length - 1];
  const high = Math.max(...slice.map((c) => c.high));
  const low = Math.min(...slice.map((c) => c.low));
  const changePct = Number((((endC.close - startC.open) / startC.open) * 100).toFixed(2));
  const amplitudePct = Number((((high - low) / startC.open) * 100).toFixed(2));
  const direction: 'up' | 'down' = changePct >= 0 ? 'up' : 'down';

  const pad = 10 * 86400;
  const matched = news
    .filter((n) => n.timestamp >= startC.time - pad && n.timestamp <= endC.time + pad)
    .slice(0, 5)
    .map((n, idx) => ({
      id: n.id,
      rank: idx + 1,
      priority: idx === 0 ? 'P0 核心驱动' : idx <= 1 ? 'P1 重要催化' : 'P2 次要背景',
      category: n.category,
      date: n.date,
      title: n.title,
      detail: n.detail,
      timingLabel: n.timestamp < startC.time ? '事前催化' : n.timestamp <= endC.time ? '行情期间触发' : '事后确认',
      relevanceScore: n.baseImpact,
      timingScore: n.timestamp >= startC.time && n.timestamp <= endC.time ? 95 : 80,
      priorityScore: Math.round(n.baseImpact * 0.6 + 88 * 0.4),
    }));

  const fmt = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);
  const coreThesis = `【区间深度复盘】${fmt(startC.time)} 至 ${fmt(endC.time)}（共 ${slice.length} 根 ${timeframe} K线），USD/JPY ${direction === 'up' ? '上涨' : '下跌'} ${Math.abs(changePct).toFixed(2)}%（${startC.open.toFixed(3)} → ${endC.close.toFixed(3)}，振幅 ${amplitudePct}%）。${matched[0] ? `首要影响因子为「${matched[0].title}」。` : '主要由美日利差预期与技术面结构驱动。'}`;

  const now = Date.now();
  return {
    id: existingId || `custom-${Math.random().toString(36).slice(2, 10)}`,
    type: existingId && existingId.startsWith('auto-') ? 'auto' : 'custom',
    timeframe,
    startTime: startC.time,
    endTime: endC.time,
    anchorTime: endC.time,
    direction,
    priceStart: startC.open,
    priceEnd: endC.close,
    changePct,
    title: `深度分析 (${fmt(startC.time)} ~ ${fmt(endC.time)}) ${changePct > 0 ? '+' : ''}${changePct}%`,
    summary: coreThesis,
    factors: matched,
    deepAnalysis: {
      coreThesis,
      technicalContext: `区间最高 ${high.toFixed(3)}、最低 ${low.toFixed(3)}，最大振幅 ${amplitudePct}%。`,
      marketMechanism:
        direction === 'up'
          ? '美元/日元上行通常由美日利差走阔与套息买盘（Carry Trade）驱动，接近整数关口需留意日本财务省口头警告与汇市干预风险。'
          : '美元/日元急跌通常由美债收益率回落、日本央行加息/干预或套息交易集中平仓共振驱动。',
      keyLessons: [
        '结合图表上的汇市干预、口头警告/Rate Check 与美日央行利率节点可更清晰还原市场预期差。',
        '建议点击「打点记笔记」在关键转折 K 线上记录复盘思考。',
      ],
      followUpAnswer: userPrompt
        ? `针对你的追问「${userPrompt}」：当前为 GitHub Pages 静态端内置分析，已自动结合该区间量价结构与 ${matched.length} 项官方宏观/干预事件生成复盘结论。`
        : null,
    },
    userPrompt: userPrompt || null,
    source: 'builtin',
    createdAt: now,
    updatedAt: now,
  };
}

export const api = {
  getNetworkInfo: async (): Promise<NetworkInfo> => {
    if (await isStaticMode()) {
      return {
        port: 443,
        localUrl: window.location.origin + window.location.pathname,
        lanUrls: [window.location.href],
        supportedTimeframes: ['15m', '1h', '4h', '1d', '1wk', '1mo'],
      };
    }
    return request<NetworkInfo>('/api/network-info');
  },

  getNews: async (): Promise<{ items: MacroNewsEvent[] }> => {
    if (await isStaticMode()) {
      return fetchStaticJson<{ items: MacroNewsEvent[] }>('news.json');
    }
    return request<{ items: MacroNewsEvent[] }>('/api/news');
  },

  getMarket: async (timeframe: Timeframe, refresh = false): Promise<MarketResponse> => {
    if (await isStaticMode()) {
      const market = await fetchStaticJson<MarketResponse>(`market-${timeframe}.json`, refresh);
      if (refresh) {
        const spot = await fetchLiveSpotUsdJpy();
        if (spot) return mergeSpotRateIntoMarket(market, spot);
      }
      return market;
    }
    return request<MarketResponse>(`/api/market?timeframe=${timeframe}${refresh ? '&refresh=1' : ''}`);
  },

  getAnalyses: async (timeframe: Timeframe): Promise<{ items: AnalysisItem[] }> => {
    if (await isStaticMode()) {
      const auto = await fetchStaticJson<{ items: AnalysisItem[] }>(`analyses-${timeframe}.json`);
      const custom = readLS<AnalysisItem[]>(LS_KEYS.customAnalyses, []);
      const map = new Map<string, AnalysisItem>();
      for (const a of auto.items) map.set(a.id, a);
      for (const c of custom) map.set(c.id, c);
      return { items: Array.from(map.values()).sort((a, b) => b.anchorTime - a.anchorTime) };
    }
    return request<{ items: AnalysisItem[] }>(`/api/analyses?timeframe=${timeframe}`);
  },

  rescanAutoAnalyses: async (timeframe: Timeframe): Promise<{ items: AnalysisItem[] }> => {
    if (await isStaticMode()) {
      return api.getAnalyses(timeframe);
    }
    return request<{ items: AnalysisItem[] }>('/api/analyses/auto', {
      method: 'POST',
      body: JSON.stringify({ timeframe }),
    });
  },

  runDeepAnalysis: async (payload: {
    timeframe: Timeframe;
    startTime: number;
    endTime: number;
    userPrompt?: string;
    existingId?: string;
  }): Promise<{ item: AnalysisItem }> => {
    if (await isStaticMode()) {
      const [market, newsRes] = await Promise.all([
        fetchStaticJson<MarketResponse>(`market-${payload.timeframe}.json`),
        fetchStaticJson<{ items: MacroNewsEvent[] }>('news.json'),
      ]);
      const item = buildLocalDeepAnalysis(
        payload.timeframe,
        payload.startTime,
        payload.endTime,
        market,
        newsRes.items,
        payload.userPrompt,
        payload.existingId
      );
      const custom = readLS<AnalysisItem[]>(LS_KEYS.customAnalyses, []).filter((x) => x.id !== item.id);
      custom.unshift(item);
      writeLS(LS_KEYS.customAnalyses, custom);
      void autoPushCloudIfConnected();
      return { item };
    }
    return request<{ item: AnalysisItem }>('/api/analyses/deep', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteAnalysis: async (id: string): Promise<{ ok: boolean }> => {
    if (await isStaticMode()) {
      const custom = readLS<AnalysisItem[]>(LS_KEYS.customAnalyses, []).filter((x) => x.id !== id);
      writeLS(LS_KEYS.customAnalyses, custom);
      void autoPushCloudIfConnected();
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/analyses/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  getNotes: async (): Promise<{ items: NoteItem[] }> => {
    if (await isStaticMode()) {
      return { items: readLS<NoteItem[]>(LS_KEYS.notes, []) };
    }
    return request<{ items: NoteItem[] }>('/api/notes');
  },

  createNote: async (payload: {
    timeframe: Timeframe;
    anchorTime: number;
    anchorPrice: number;
    title: string;
    content: string;
    sentiment: NoteSentiment;
    tags: string[];
  }): Promise<{ item: NoteItem }> => {
    if (await isStaticMode()) {
      const now = Date.now();
      const item: NoteItem = {
        id: `note-${Math.random().toString(36).slice(2, 10)}`,
        ...payload,
        createdAt: now,
        updatedAt: now,
      };
      const list = readLS<NoteItem[]>(LS_KEYS.notes, []);
      list.unshift(item);
      writeLS(LS_KEYS.notes, list);
      void autoPushCloudIfConnected();
      return { item };
    }
    return request<{ item: NoteItem }>('/api/notes', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateNote: async (
    id: string,
    payload: Partial<{
      title: string;
      content: string;
      sentiment: NoteSentiment;
      tags: string[];
    }>
  ): Promise<{ item: NoteItem }> => {
    if (await isStaticMode()) {
      const list = readLS<NoteItem[]>(LS_KEYS.notes, []);
      const idx = list.findIndex((n) => n.id === id);
      if (idx < 0) throw new Error('未找到该笔记');
      list[idx] = { ...list[idx], ...payload, updatedAt: Date.now() };
      writeLS(LS_KEYS.notes, list);
      void autoPushCloudIfConnected();
      return { item: list[idx] };
    }
    return request<{ item: NoteItem }>(`/api/notes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deleteNote: async (id: string): Promise<{ ok: boolean }> => {
    if (await isStaticMode()) {
      const list = readLS<NoteItem[]>(LS_KEYS.notes, []).filter((n) => n.id !== id);
      writeLS(LS_KEYS.notes, list);
      void autoPushCloudIfConnected();
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  getDrawings: async (): Promise<{ items: DrawingItem[] }> => {
    if (await isStaticMode()) {
      return { items: readLS<DrawingItem[]>(LS_KEYS.drawings, []) };
    }
    return request<{ items: DrawingItem[] }>('/api/drawings');
  },

  createDrawing: async (payload: {
    timeframe: Timeframe;
    tool: DrawingItem['tool'];
    color: string;
    p1Time: number;
    p1Price: number;
    p2Time?: number | null;
    p2Price?: number | null;
    label?: string | null;
  }): Promise<{ item: DrawingItem }> => {
    if (await isStaticMode()) {
      const item: DrawingItem = {
        id: `draw-${Math.random().toString(36).slice(2, 10)}`,
        timeframe: payload.timeframe,
        tool: payload.tool,
        color: payload.color,
        p1Time: payload.p1Time,
        p1Price: payload.p1Price,
        p2Time: payload.p2Time ?? null,
        p2Price: payload.p2Price ?? null,
        label: payload.label ?? null,
        createdAt: Date.now(),
      };
      const list = readLS<DrawingItem[]>(LS_KEYS.drawings, []);
      list.push(item);
      writeLS(LS_KEYS.drawings, list);
      void autoPushCloudIfConnected();
      return { item };
    }
    return request<{ item: DrawingItem }>('/api/drawings', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteDrawing: async (id: string): Promise<{ ok: boolean }> => {
    if (await isStaticMode()) {
      const list = readLS<DrawingItem[]>(LS_KEYS.drawings, []).filter((d) => d.id !== id);
      writeLS(LS_KEYS.drawings, list);
      void autoPushCloudIfConnected();
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/drawings/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  clearDrawings: async (): Promise<{ ok: boolean }> => {
    if (await isStaticMode()) {
      writeLS(LS_KEYS.drawings, []);
      void autoPushCloudIfConnected();
      return { ok: true };
    }
    return request<{ ok: boolean }>('/api/drawings', { method: 'DELETE' });
  },

  getTrades: async (): Promise<{ items: DmmTradeItem[] }> => {
    if (await isStaticMode()) {
      return { items: readLS<DmmTradeItem[]>(LS_KEYS.trades, []) };
    }
    return request<{ items: DmmTradeItem[] }>('/api/trades');
  },

  importTrades: async (items: DmmTradeItem[]): Promise<{ items: DmmTradeItem[]; importedCount: number }> => {
    if (await isStaticMode()) {
      const existing = readLS<DmmTradeItem[]>(LS_KEYS.trades, []);
      const map = new Map<string, DmmTradeItem>();
      for (const e of existing) map.set(e.id, e);
      for (const t of items) map.set(t.id, t);
      const merged = Array.from(map.values()).sort((a, b) => b.timestamp - a.timestamp);
      writeLS(LS_KEYS.trades, merged);
      await autoPushCloudIfConnected();
      return { items: merged, importedCount: items.length };
    }
    return request<{ items: DmmTradeItem[]; importedCount: number }>('/api/trades/import', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  deleteTrade: async (id: string): Promise<{ ok: boolean }> => {
    if (await isStaticMode()) {
      const list = readLS<DmmTradeItem[]>(LS_KEYS.trades, []).filter((t) => t.id !== id);
      writeLS(LS_KEYS.trades, list);
      await autoPushCloudIfConnected();
      return { ok: true };
    }
    return request<{ ok: boolean }>(`/api/trades/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  clearTrades: async (): Promise<{ ok: boolean }> => {
    if (await isStaticMode()) {
      writeLS(LS_KEYS.trades, []);
      await autoPushCloudIfConnected();
      return { ok: true };
    }
    return request<{ ok: boolean }>('/api/trades', { method: 'DELETE' });
  },

  connectCloud: async (token: string) => {
    const { config, pulled } = await connectCloudSync(token, getAllLocalSyncData());
    if (pulled) {
      writeLS(LS_KEYS.trades, pulled.trades);
      writeLS(LS_KEYS.notes, pulled.notes);
      writeLS(LS_KEYS.drawings, pulled.drawings);
      writeLS(LS_KEYS.customAnalyses, pulled.customAnalyses);
      if (pulled.tradeReviews) writeLS(LS_KEYS.tradeReviews, pulled.tradeReviews);
    }
    return { config, pulled };
  },

  syncFromCloud: async () => {
    const pulled = await pullCloudSnapshot();
    if (!pulled) return null;
    writeLS(LS_KEYS.trades, pulled.trades);
    writeLS(LS_KEYS.notes, pulled.notes);
    writeLS(LS_KEYS.drawings, pulled.drawings);
    writeLS(LS_KEYS.customAnalyses, pulled.customAnalyses);
    if (pulled.tradeReviews) writeLS(LS_KEYS.tradeReviews, pulled.tradeReviews);
    return pulled;
  },

  getTradeReviews: (): TradeReviewRecord[] => {
    return readLS<TradeReviewRecord[]>(LS_KEYS.tradeReviews, []);
  },

  saveTradeReview: async (record: TradeReviewRecord): Promise<TradeReviewRecord[]> => {
    const list = readLS<TradeReviewRecord[]>(LS_KEYS.tradeReviews, []).filter((r) => r.id !== record.id);
    list.unshift({ ...record, updatedAt: Date.now() });
    writeLS(LS_KEYS.tradeReviews, list);
    await autoPushCloudIfConnected();
    return list;
  },

  deleteTradeReview: async (id: string): Promise<TradeReviewRecord[]> => {
    const list = readLS<TradeReviewRecord[]>(LS_KEYS.tradeReviews, []).filter((r) => r.id !== id);
    writeLS(LS_KEYS.tradeReviews, list);
    await autoPushCloudIfConnected();
    return list;
  },

  pushToCloud: async () => {
    return pushCloudSnapshot(getAllLocalSyncData());
  },

  getSettings: async (): Promise<SettingsState> => {
    if (await isStaticMode()) {
      return readLS<SettingsState>(LS_KEYS.settings, {
        aiProvider: '',
        aiModel: '',
        aiBaseUrl: '',
        hasApiKey: false,
      });
    }
    return request<SettingsState>('/api/settings');
  },

  saveSettings: async (payload: {
    aiProvider: string;
    aiApiKey?: string;
    aiModel: string;
    aiBaseUrl: string;
  }): Promise<SettingsState & { ok: boolean }> => {
    if (await isStaticMode()) {
      const next: SettingsState = {
        aiProvider: payload.aiProvider,
        aiModel: payload.aiModel,
        aiBaseUrl: payload.aiBaseUrl,
        hasApiKey: Boolean(payload.aiApiKey && payload.aiApiKey !== '__UNCHANGED__'),
      };
      writeLS(LS_KEYS.settings, next);
      return { ...next, ok: true };
    }
    return request<SettingsState & { ok: boolean }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
};
