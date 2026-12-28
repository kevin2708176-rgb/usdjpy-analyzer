import type { Candle } from '../types';

export interface LinePoint {
  time: number;
  value: number;
}

export interface HistogramPoint {
  time: number;
  value: number;
  color: string;
}

export function calcSMA(candles: Candle[], period: number): LinePoint[] {
  const result: LinePoint[] = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= period) {
      sum -= candles[i - period].close;
    }
    if (i >= period - 1) {
      result.push({
        time: candles[i].time,
        value: Number((sum / period).toFixed(3)),
      });
    }
  }
  return result;
}

export function calcEMA(candles: Candle[], period: number): LinePoint[] {
  const result: LinePoint[] = [];
  if (candles.length < period) return result;
  const k = 2 / (period + 1);
  let ema = 0;
  for (let i = 0; i < period; i++) {
    ema += candles[i].close;
  }
  ema /= period;
  result.push({ time: candles[period - 1].time, value: Number(ema.toFixed(3)) });

  for (let i = period; i < candles.length; i++) {
    ema = candles[i].close * k + ema * (1 - k);
    result.push({ time: candles[i].time, value: Number(ema.toFixed(3)) });
  }
  return result;
}

export function calcBollinger(candles: Candle[], period = 20, mult = 2) {
  const upper: LinePoint[] = [];
  const middle: LinePoint[] = [];
  const lower: LinePoint[] = [];

  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += candles[j].close;
    }
    const mean = sum / period;
    let sqSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = candles[j].close - mean;
      sqSum += diff * diff;
    }
    const std = Math.sqrt(sqSum / period);
    const t = candles[i].time;
    middle.push({ time: t, value: Number(mean.toFixed(3)) });
    upper.push({ time: t, value: Number((mean + mult * std).toFixed(3)) });
    lower.push({ time: t, value: Number((mean - mult * std).toFixed(3)) });
  }
  return { upper, middle, lower };
}

export function calcMACD(candles: Candle[], fast = 12, slow = 26, signal = 9) {
  const emaFast = calcEMA(candles, fast);
  const emaSlow = calcEMA(candles, slow);
  const fastMap = new Map(emaFast.map((p) => [p.time, p.value]));

  const macdLine: LinePoint[] = [];
  for (const s of emaSlow) {
    const f = fastMap.get(s.time);
    if (f !== undefined) {
      macdLine.push({ time: s.time, value: Number((f - s.value).toFixed(4)) });
    }
  }

  const signalLine: LinePoint[] = [];
  const histogram: HistogramPoint[] = [];
  if (macdLine.length >= signal) {
    const k = 2 / (signal + 1);
    let sig = 0;
    for (let i = 0; i < signal; i++) sig += macdLine[i].value;
    sig /= signal;

    for (let i = signal - 1; i < macdLine.length; i++) {
      if (i > signal - 1) {
        sig = macdLine[i].value * k + sig * (1 - k);
      }
      const histVal = macdLine[i].value - sig;
      signalLine.push({ time: macdLine[i].time, value: Number(sig.toFixed(4)) });
      histogram.push({
        time: macdLine[i].time,
        value: Number(histVal.toFixed(4)),
        color: histVal >= 0 ? 'rgba(34, 197, 94, 0.65)' : 'rgba(239, 68, 68, 0.65)',
      });
    }
  }

  return { macdLine, signalLine, histogram };
}

export function calcRSI(candles: Candle[], period = 14): LinePoint[] {
  const result: LinePoint[] = [];
  if (candles.length <= period) return result;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff > 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;

  const firstRsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  result.push({ time: candles[period].time, value: Number(firstRsi.toFixed(2)) });

  for (let i = period + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    const rsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    result.push({ time: candles[i].time, value: Number(rsi.toFixed(2)) });
  }
  return result;
}

export function calcATR(candles: Candle[], period = 14): LinePoint[] {
  const result: LinePoint[] = [];
  if (candles.length <= period) return result;

  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
    trs.push(tr);
  }

  let atr = 0;
  for (let i = 0; i < period; i++) atr += trs[i];
  atr /= period;
  result.push({ time: candles[period].time, value: Number(atr.toFixed(3)) });

  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
    result.push({ time: candles[i + 1].time, value: Number(atr.toFixed(3)) });
  }
  return result;
}

export function formatTimestamp(unixSec: number, includeTime = false): string {
  const d = new Date(unixSec * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (!includeTime) return `${y}-${m}-${day}`;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}
