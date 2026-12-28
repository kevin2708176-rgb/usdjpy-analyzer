import { useRef, useState } from 'react';
import {
  X,
  Upload,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Crosshair,
  TrendingUp,
  TrendingDown,
  CalendarRange,
  Sparkles,
} from 'lucide-react';
import type { DmmTradeItem } from '../types';
import { parseDmmCsvFile } from '../utils/dmmParser';
import { computeDmmStats, formatRatio, formatYen } from '../utils/dmmStats';

interface DmmTradeModalProps {
  trades: DmmTradeItem[];
  chartRange?: { startDate: string; endDate: string } | null;
  initialDateRange?: { startDate: string; endDate: string } | null;
  onClose: () => void;
  onImport: (items: DmmTradeItem[]) => Promise<void>;
  onDeleteOne: (id: string) => Promise<void>;
  onClearAll: () => Promise<void>;
  onJumpToTrade: (trade: DmmTradeItem) => void;
  onOpenGeminiReview: (range: { startDate: string; endDate: string }) => void;
}

export default function DmmTradeModal({
  trades,
  chartRange,
  initialDateRange,
  onClose,
  onImport,
  onDeleteOne,
  onClearAll,
  onJumpToTrade,
  onOpenGeminiReview,
}: DmmTradeModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<'all' | 'open' | 'close'>('all');
  const [startDate, setStartDate] = useState<string>(initialDateRange?.startDate || '');
  const [endDate, setEndDate] = useState<string>(initialDateRange?.endDate || '');

  // Filter by arbitrary date range
  const rangeTrades = trades.filter((t) => {
    if (startDate) {
      const startSec = Math.floor(new Date(`${startDate}T00:00:00+09:00`).getTime() / 1000);
      if (Number.isFinite(startSec) && t.timestamp < startSec) return false;
    }
    if (endDate) {
      const endSec = Math.floor(new Date(`${endDate}T23:59:59+09:00`).getTime() / 1000);
      if (Number.isFinite(endSec) && t.timestamp > endSec) return false;
    }
    return true;
  });

  const stats = computeDmmStats(rangeTrades);
  const displayed = rangeTrades.filter((t) => (filterType === 'all' ? true : t.tradeType === filterType));

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSuccessMsg(null);
    setImporting(true);
    try {
      const { trades: parsed, skippedNonUsdJpy } = await parseDmmCsvFile(file);
      await onImport(parsed);
      setSuccessMsg(
        `成功导入 ${parsed.length} 笔 USD/JPY 实盘履历${skippedNonUsdJpy > 0 ? `（已跳过 ${skippedNonUsdJpy} 笔非 USD/JPY 记录）` : ''}，已自动在图表标出。`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '解析 CSV 失败');
    } finally {
      setImporting(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-3xl max-h-[92vh] flex flex-col bg-[#121826] border border-slate-700/90 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 bg-[#151d2e] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-sky-300">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-100">
                DMM FX 实盘交易履历与区间统计
              </h2>
              <div className="flex items-center gap-2.5 text-[10px] text-slate-400 flex-wrap">
                <span className="text-sky-400 font-semibold">▲ 買·新規</span>
                <span className="text-orange-400 font-semibold">▼ 売·新規</span>
                <span className="text-yellow-300 font-semibold">◆ 決済(盈)</span>
                <span className="text-fuchsia-400 font-semibold">◆ 決済(亏)</span>
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Upload Zone, Date Range Filter & KPIs */}
        <div className="p-4 space-y-3 border-b border-slate-800/80 bg-[#0f141f]">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              onClick={() => inputRef.current?.click()}
              disabled={importing}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-sky-600/20 transition cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              <span>{importing ? '正在解析导入...' : '一键上传 DMM FX CSV 文件'}</span>
            </button>

            {trades.length > 0 && (
              <button
                onClick={async () => {
                  await onClearAll();
                  setSuccessMsg(null);
                  setStartDate('');
                  setEndDate('');
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-semibold transition cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>一键删除全部 ({trades.length})</span>
              </button>
            )}
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Arbitrary Date Range Picker for Statistics */}
          {trades.length > 0 && (
            <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-300 shrink-0">
                <CalendarRange className="w-3.5 h-3.5" />
                <span>统计区间:</span>
              </div>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="bg-[#0b0e14] border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
              />
              <span className="text-slate-500 text-xs">至</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="bg-[#0b0e14] border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
              />

              <div className="flex items-center gap-1.5 ml-auto flex-wrap">
                {chartRange && (
                  <button
                    onClick={() => {
                      setStartDate(chartRange.startDate);
                      setEndDate(chartRange.endDate);
                    }}
                    className="px-2 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-[11px] text-sky-300 cursor-pointer"
                  >
                    同步图表视野
                  </button>
                )}
                {(startDate || endDate) && (
                  <button
                    onClick={() => {
                      setStartDate('');
                      setEndDate('');
                    }}
                    className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 cursor-pointer"
                  >
                    全部记录
                  </button>
                )}
                <button
                  onClick={() => {
                    const sorted = [...rangeTrades].sort((a, b) => a.timestamp - b.timestamp);
                    const s =
                      startDate ||
                      (sorted[0] ? new Date(sorted[0].timestamp * 1000).toISOString().slice(0, 10) : '2026-01-01');
                    const e =
                      endDate ||
                      (sorted[sorted.length - 1]
                        ? new Date(sorted[sorted.length - 1].timestamp * 1000).toISOString().slice(0, 10)
                        : '2026-12-28');
                    onClose();
                    onOpenGeminiReview({ startDate: s, endDate: e });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 text-white text-[11px] font-semibold cursor-pointer shadow"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Gemini 复盘此区间</span>
                </button>
              </div>
            </div>
          )}

          {/* Full 8-Metric KPI Grid */}
          {trades.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">区间笔数（新規 / 決済）</div>
                <div className="text-sm font-mono font-bold text-slate-100 mt-0.5">
                  {stats.totalCount}{' '}
                  <span className="text-[11px] font-normal text-slate-400">
                    ({stats.openCount}/{stats.closeCount})
                  </span>
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">累计決済損益（含Swap）</div>
                <div
                  className={`text-sm font-mono font-bold mt-0.5 ${
                    stats.totalSettlementPnl >= 0 ? 'text-yellow-300' : 'text-fuchsia-400'
                  }`}
                >
                  {formatYen(stats.totalSettlementPnl)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">累计スワップ（隔夜息）</div>
                <div className="text-sm font-mono font-bold text-amber-300 mt-0.5">
                  {formatYen(stats.totalSwap)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">決済胜率</div>
                <div className="text-sm font-mono font-bold text-sky-300 mt-0.5">
                  {stats.winRate}%{' '}
                  <span className="text-[11px] font-normal text-slate-400">
                    ({stats.winCount}盈/{stats.lossCount}亏)
                  </span>
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">盈亏比（总盈 / 总亏）</div>
                <div className="text-sm font-mono font-bold text-indigo-300 mt-0.5">
                  {formatRatio(stats.profitFactor)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">平均每笔決済盈亏</div>
                <div
                  className={`text-sm font-mono font-bold mt-0.5 ${
                    stats.avgPnl >= 0 ? 'text-yellow-300' : 'text-fuchsia-400'
                  }`}
                >
                  {stats.closeCount > 0 ? formatYen(stats.avgPnl) : '-'}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">最大单笔盈利</div>
                <div className="text-sm font-mono font-bold text-yellow-300 mt-0.5">
                  {formatYen(stats.maxWin)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">最大单笔亏损</div>
                <div className="text-sm font-mono font-bold text-fuchsia-400 mt-0.5">
                  {formatYen(stats.maxLoss)}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Trade List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {trades.length === 0 ? (
            <div className="text-center py-10 text-xs text-slate-500 space-y-2">
              <p className="text-slate-300 font-medium">尚未上传 DMM FX 实盘履历</p>
              <p>上传从 DMM FX 导出的約定履歴 CSV 后，可在任意时间周期与任意时间区间查看买卖点位与收益统计。</p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 pb-1">
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: `全部 (${rangeTrades.length})` },
                      { id: 'open', label: `新規建仓 (${stats.openCount})` },
                      { id: 'close', label: `決済平仓 (${stats.closeCount})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setFilterType(f.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition cursor-pointer ${
                        filterType === f.id
                          ? 'bg-sky-500/20 text-sky-200 border-sky-500/45'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-slate-500 hidden sm:inline">点击任意行快速定位到对应 K 线</span>
              </div>

              {displayed.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500">当前筛选区间内暂无交易记录</div>
              ) : (
                <div className="space-y-1.5">
                  {displayed.map((t) => {
                    const isBuy = t.side === 'buy';
                    const isClose = t.tradeType === 'close';
                    const pnl = t.settlementPnl ?? t.positionPnl;
                    return (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0d121c] hover:bg-slate-800/70 border border-slate-800/90 transition"
                      >
                        <button
                          onClick={() => {
                            onJumpToTrade(t);
                            onClose();
                          }}
                          className="flex-1 flex items-center justify-between gap-2 text-left cursor-pointer min-w-0"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                isClose
                                  ? (pnl ?? 0) >= 0
                                    ? 'bg-yellow-400/20 text-yellow-300 border border-yellow-400/40'
                                    : 'bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/40'
                                  : isBuy
                                  ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                                  : 'bg-orange-500/20 text-orange-300 border border-orange-400/40'
                              }`}
                            >
                              {isBuy ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
                              {isBuy ? '買' : '売'}·{isClose ? '決済' : '新規'}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-mono text-slate-100 flex items-center gap-2">
                                <span className="font-semibold">{t.rate.toFixed(3)}</span>
                                <span className="text-[11px] text-slate-400">{t.lots} Lot</span>
                              </div>
                              <div className="text-[10px] font-mono text-slate-500 truncate">{t.executedAt}</div>
                            </div>
                          </div>

                          <div className="text-right font-mono shrink-0">
                            {isClose && pnl !== null ? (
                              <>
                                <div className={`text-xs font-bold ${pnl >= 0 ? 'text-yellow-300' : 'text-fuchsia-400'}`}>
                                  {formatYen(pnl)}
                                </div>
                                {t.swap !== null && t.swap !== 0 && (
                                  <div className="text-[10px] text-amber-300/80">
                                    Swap {t.swap >= 0 ? '+' : ''}
                                    {t.swap.toLocaleString('en-US')}
                                  </div>
                                )}
                              </>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] text-sky-400">
                                <Crosshair className="w-3 h-3" />
                                定位
                              </span>
                            )}
                          </div>
                        </button>

                        <button
                          onClick={() => onDeleteOne(t.id)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/15 transition cursor-pointer shrink-0"
                          title="删除此条记录"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
