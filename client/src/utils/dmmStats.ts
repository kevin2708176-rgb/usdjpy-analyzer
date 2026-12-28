import type { DmmTradeItem } from '../types';

export interface DmmStatsSummary {
  totalCount: number;
  openCount: number;
  closeCount: number;
  totalLots: number;
  totalSettlementPnl: number;
  totalSwap: number;
  winCount: number;
  lossCount: number;
  winRate: number;
  avgPnl: number;
  maxWin: number | null;
  maxLoss: number | null;
  profitFactor: number | null; // totalWin / |totalLoss|
  payoffRatio: number | null;  // avgWin / |avgLoss|
}

export function computeDmmStats(trades: DmmTradeItem[]): DmmStatsSummary {
  const openTrades = trades.filter((t) => t.tradeType === 'open');
  const closedTrades = trades.filter((t) => t.tradeType === 'close');
  const totalLots = trades.reduce((s, t) => s + (t.lots || 0), 0);

  let totalSettlementPnl = 0;
  let totalSwap = 0;
  let winCount = 0;
  let lossCount = 0;
  let sumWin = 0;
  let sumLossAbs = 0;
  let maxWin: number | null = null;
  let maxLoss: number | null = null;

  for (const t of closedTrades) {
    const pnl = t.settlementPnl ?? t.positionPnl ?? 0;
    const swap = t.swap ?? 0;
    totalSettlementPnl += pnl;
    totalSwap += swap;
    if (pnl > 0) {
      winCount++;
      sumWin += pnl;
      if (maxWin === null || pnl > maxWin) maxWin = pnl;
    } else if (pnl < 0) {
      lossCount++;
      sumLossAbs += Math.abs(pnl);
      if (maxLoss === null || pnl < maxLoss) maxLoss = pnl;
    }
  }

  const closeCount = closedTrades.length;
  const winRate = closeCount > 0 ? Math.round((winCount / closeCount) * 100) : 0;
  const avgPnl = closeCount > 0 ? Math.round(totalSettlementPnl / closeCount) : 0;
  const profitFactor =
    sumLossAbs > 0 ? Number((sumWin / sumLossAbs).toFixed(2)) : sumWin > 0 ? Infinity : null;
  const avgWin = winCount > 0 ? sumWin / winCount : 0;
  const avgLoss = lossCount > 0 ? sumLossAbs / lossCount : 0;
  const payoffRatio =
    avgLoss > 0 ? Number((avgWin / avgLoss).toFixed(2)) : avgWin > 0 ? Infinity : null;

  return {
    totalCount: trades.length,
    openCount: openTrades.length,
    closeCount,
    totalLots: Number(totalLots.toFixed(2)),
    totalSettlementPnl: Math.round(totalSettlementPnl),
    totalSwap: Math.round(totalSwap),
    winCount,
    lossCount,
    winRate,
    avgPnl,
    maxWin: maxWin !== null ? Math.round(maxWin) : null,
    maxLoss: maxLoss !== null ? Math.round(maxLoss) : null,
    profitFactor,
    payoffRatio,
  };
}

export function formatRatio(val: number | null): string {
  if (val === null) return '-';
  if (!Number.isFinite(val)) return '∞';
  return val.toFixed(2);
}

export function formatYen(val: number | null): string {
  if (val === null) return '-';
  return `${val >= 0 ? '+' : ''}${val.toLocaleString('en-US')} 円`;
}
