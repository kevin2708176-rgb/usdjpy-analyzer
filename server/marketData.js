import { getCache, setCache } from './db.js';

const YEAR_2000_SEC = 946684800; // 2000-01-01T00:00:00Z

const TIMEFRAME_CONFIG = {
  '15m': { yahooInterval: '15m', yahooRange: '1mo', usePeriodFrom2000: false, ttlMs: 10 * 60 * 1000, resampleHours: null },
  '1h': { yahooInterval: '1h', yahooRange: '6mo', usePeriodFrom2000: false, ttlMs: 15 * 60 * 1000, resampleHours: null },
  '4h': { yahooInterval: '1h', yahooRange: '1y', usePeriodFrom2000: false, ttlMs: 30 * 60 * 1000, resampleHours: 4 },
  '1d': { yahooInterval: '1d', yahooRange: 'max', usePeriodFrom2000: true, ttlMs: 60 * 60 * 1000, resampleHours: null },
  '1wk': { yahooInterval: '1wk', yahooRange: 'max', usePeriodFrom2000: true, ttlMs: 2 * 60 * 60 * 1000, resampleHours: null },
  '1mo': { yahooInterval: '1mo', yahooRange: 'max', usePeriodFrom2000: true, ttlMs: 6 * 60 * 60 * 1000, resampleHours: null },
};

export const SUPPORTED_TIMEFRAMES = Object.keys(TIMEFRAME_CONFIG);

function resampleCandles(candles, hours) {
  const bucketSec = hours * 3600;
  const buckets = new Map();
  for (const c of candles) {
    const bucketTime = Math.floor(c.time / bucketSec) * bucketSec;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

function sanitizeCandles(candles) {
  return candles
    .filter((c) => c.low > 50 && c.high < 250 && c.open > 50 && c.close > 50)
    .map((c) => {
      const open = Number(c.open.toFixed(3));
      const close = Number(c.close.toFixed(3));
      const high = Number(Math.max(c.high, open, close).toFixed(3));
      const low = Number(Math.min(c.low, open, close).toFixed(3));
      return { time: c.time, open, high, low, close };
    });
}

// Yahoo Finance's JPY=X daily (1d) feed has a known bug since ~2014 where `close` is set to the
// same-day 00:00 UTC open price (~95% flat doji bars), while `open`, `high`, `low` are real.
// Fix: (1) reconstruct historical bugged daily closes from next trading session's open clamped to [low, high],
// and (2) overlay exact UTC-day OHLC aggregated from Yahoo's clean 1h feed for the recent ~6 months.
function repairDailyCandles(dailyCandles, hourlyCandles = []) {
  const repaired = dailyCandles.map((c) => ({ ...c }));

  for (let i = 0; i < repaired.length - 1; i++) {
    const c = repaired[i];
    const next = repaired[i + 1];
    const range = c.high - c.low;
    const body = Math.abs(c.close - c.open);
    if (range > 0.08 && body <= Math.max(0.06, range * 0.12)) {
      const trueClose = Math.min(c.high, Math.max(c.low, next.open));
      c.close = Number(trueClose.toFixed(3));
    }
  }

  // Overlay exact daily OHLC aggregated from clean 1h bars for recent months
  if (hourlyCandles.length > 0) {
    const dailyFromHourly = resampleCandles(hourlyCandles, 24);
    const hourlyDayMap = new Map(dailyFromHourly.map((d) => [d.time, d]));
    for (let i = 0; i < repaired.length; i++) {
      const dayBucket = Math.floor(repaired[i].time / 86400) * 86400;
      const exact = hourlyDayMap.get(dayBucket);
      if (exact) {
        repaired[i] = {
          time: repaired[i].time,
          open: exact.open,
          high: exact.high,
          low: exact.low,
          close: exact.close,
        };
      }
    }
  }

  return sanitizeCandles(repaired);
}

function normalizeYahooResult(json, timeframe, resampleHours) {
  const result = json?.chart?.result?.[0];
  if (!result) {
    throw new Error('Yahoo Finance returned empty chart result');
  }
  const timestamps = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const opens = quote.open || [];
  const highs = quote.high || [];
  const lows = quote.low || [];
  const closes = quote.close || [];

  const dedup = new Map();
  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i];
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    if (
      typeof t !== 'number' ||
      typeof o !== 'number' ||
      typeof h !== 'number' ||
      typeof l !== 'number' ||
      typeof c !== 'number' ||
      !Number.isFinite(o) ||
      !Number.isFinite(c)
    ) {
      continue;
    }
    // Lightweight charts requires strictly ascending unique timestamps (in seconds)
    dedup.set(t, {
      time: t,
      open: Number(o.toFixed(3)),
      high: Number(h.toFixed(3)),
      low: Number(l.toFixed(3)),
      close: Number(c.toFixed(3)),
    });
  }

  let candles = Array.from(dedup.values()).sort((a, b) => a.time - b.time);
  if (resampleHours) {
    candles = resampleCandles(candles, resampleHours);
  }
  candles = sanitizeCandles(candles);

  const meta = result.meta || {};
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];

  return {
    symbol: 'USD/JPY',
    source: 'Yahoo Finance (JPY=X · Free Open Feed)',
    timeframe,
    currency: meta.currency || 'JPY',
    lastPrice: last ? last.close : null,
    prevClose: prev ? prev.close : null,
    change: last && prev ? Number((last.close - prev.close).toFixed(3)) : 0,
    changePct: last && prev ? Number((((last.close - prev.close) / prev.close) * 100).toFixed(2)) : 0,
    updatedAt: Date.now(),
    candles,
  };
}

export async function fetchUsdJpyCandles(timeframe = '1d', forceRefresh = false) {
  const tf = SUPPORTED_TIMEFRAMES.includes(timeframe) ? timeframe : '1d';
  const cfg = TIMEFRAME_CONFIG[tf];
  const cacheKey = `usdjpy_2000_v3_${tf}`;

  const cached = getCache(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < cfg.ttlMs) {
    return { ...cached.data, fromCache: true };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const url = cfg.usePeriodFrom2000
    ? `https://query1.finance.yahoo.com/v8/finance/chart/JPY=X?interval=${cfg.yahooInterval}&period1=${YEAR_2000_SEC}&period2=${nowSec}`
    : `https://query1.finance.yahoo.com/v8/finance/chart/JPY=X?interval=${cfg.yahooInterval}&range=${cfg.yahooRange}`;
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      throw new Error(`Yahoo Finance HTTP ${res.status}`);
    }
    const json = await res.json();
    const normalized = normalizeYahooResult(json, tf, cfg.resampleHours);

    // Repair Yahoo Finance's 1d close-price bug using 1h exact aggregation + continuous FX close reconstruction
    if (tf === '1d') {
      let hourlyCandles = [];
      try {
        const hRes = await fetch(
          'https://query1.finance.yahoo.com/v8/finance/chart/JPY=X?interval=1h&range=6mo',
          {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(10000),
          }
        );
        if (hRes.ok) {
          const hJson = await hRes.json();
          hourlyCandles = normalizeYahooResult(hJson, '1h', null).candles;
        }
      } catch {
        // Fall back to continuous-open daily close reconstruction alone
      }
      normalized.candles = repairDailyCandles(normalized.candles, hourlyCandles);
      const last = normalized.candles[normalized.candles.length - 1];
      const prev = normalized.candles[normalized.candles.length - 2];
      normalized.lastPrice = last ? last.close : null;
      normalized.prevClose = prev ? prev.close : null;
      normalized.change = last && prev ? Number((last.close - prev.close).toFixed(3)) : 0;
      normalized.changePct =
        last && prev ? Number((((last.close - prev.close) / prev.close) * 100).toFixed(2)) : 0;
    }

    setCache(cacheKey, tf, normalized);
    return { ...normalized, fromCache: false };
  } catch (err) {
    if (cached) {
      return {
        ...cached.data,
        fromCache: true,
        staleWarning: `实时刷新失败，当前展示本地缓存数据 (${err.message})`,
      };
    }
    throw err;
  }
}
