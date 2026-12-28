import { useRef, useState } from 'react';
import { X, Upload, Trash2, CheckCircle2, AlertCircle, Crosshair, TrendingUp, TrendingDown } from 'lucide-react';
import type { DmmTradeItem } from '../types';
import { parseDmmCsvFile } from '../utils/dmmParser';

interface DmmTradeModalProps {
  trades: DmmTradeItem[];
  onClose: () => void;
  onImport: (items: DmmTradeItem[]) => Promise<void>;
  onDeleteOne: (id: string) => Promise<void>;
  onClearAll: () => Promise<void>;
  onJumpToTrade: (trade: DmmTradeItem) => void;
}

export default function DmmTradeModal({
  trades,
  onClose,
  onImport,
  onDeleteOne,
  onClearAll,
  onJumpToTrade,
}: DmmTradeModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<'all' | 'open' | 'close'>('all');

  const closedTrades = trades.filter((t) => t.tradeType === 'close');
  const openTrades = trades.filter((t) => t.tradeType === 'open');
  const totalSettlementPnl = closedTrades.reduce((sum, t) => sum + (t.settlementPnl ?? 0), 0);
  const totalSwap = closedTrades.reduce((sum, t) => sum + (t.swap ?? 0), 0);
  const winCount = closedTrades.filter((t) => (t.settlementPnl ?? 0) > 0).length;
  const winRate = closedTrades.length > 0 ? Math.round((winCount / closedTrades.length) * 100) : 0;

  const displayed = trades.filter((t) => (filterType === 'all' ? true : t.tradeType === filterType));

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
        className="w-full sm:max-w-3xl max-h-[90vh] flex flex-col bg-[#121826] border border-slate-700/90 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 bg-[#151d2e] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-100">
                DMM FX 实盘交易履历（CSV 上传 / 删除）
              </h2>
              <p className="text-[11px] text-slate-400">
                支持 DMM FX 官方导出 CSV（Shift-JIS / UTF-8 自动识别），按实际约定价直接标在 K 线图上
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Upload Zone & Summary */}
        <div className="p-4 space-y-3.5 border-b border-slate-800/80 bg-[#0f141f]">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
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
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-emerald-600/20 transition cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              <span>{importing ? '正在解析导入...' : '一键上传 DMM FX CSV 文件'}</span>
            </button>

            {trades.length > 0 && (
              <button
                onClick={async () => {
                  await onClearAll();
                  setSuccessMsg(null);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-semibold transition cursor-pointer"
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

          {/* Summary KPIs */}
          {trades.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">总笔数（新規 / 決済）</div>
                <div className="text-sm font-mono font-bold text-slate-100 mt-0.5">
                  {trades.length}{' '}
                  <span className="text-[11px] font-normal text-slate-400">
                    ({openTrades.length}/{closedTrades.length})
                  </span>
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">累计決済損益（含スワップ）</div>
                <div
                  className={`text-sm font-mono font-bold mt-0.5 ${
                    totalSettlementPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {totalSettlementPnl >= 0 ? '+' : ''}
                  {totalSettlementPnl.toLocaleString('en-US')} 円
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">累计スワップ（隔夜息）</div>
                <div
                  className={`text-sm font-mono font-bold mt-0.5 ${
                    totalSwap >= 0 ? 'text-amber-300' : 'text-rose-400'
                  }`}
                >
                  {totalSwap >= 0 ? '+' : ''}
                  {totalSwap.toLocaleString('en-US')} 円
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">決済胜率</div>
                <div className="text-sm font-mono font-bold text-sky-300 mt-0.5">
                  {winRate}%{' '}
                  <span className="text-[11px] font-normal text-slate-400">
                    ({winCount}/{closedTrades.length})
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Trade List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {trades.length === 0 ? (
            <div className="text-center py-12 text-xs text-slate-500 space-y-2">
              <p className="text-slate-300 font-medium">尚未上传 DMM FX 实盘履历</p>
              <p>点击上方绿色按钮上传从 DMM FX 导出的約定履歴 CSV 文件，即可在 K 线图上精准标出每笔买卖点位与盈亏。</p>
              <div className="inline-flex items-center gap-3 pt-2 text-[11px] text-slate-400">
                <span className="text-emerald-400">▲ 買・新規</span>
                <span className="text-rose-400">▼ 売・新規</span>
                <span className="text-amber-300">◆ 決済(盈)</span>
                <span className="text-rose-400">◆ 決済(亏)</span>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 pb-1">
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: `全部 (${trades.length})` },
                      { id: 'open', label: `新規建仓 (${openTrades.length})` },
                      { id: 'close', label: `決済平仓 (${closedTrades.length})` },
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
                <span className="text-[11px] text-slate-500 hidden sm:inline">点击任意行可快速定位到对应 K 线</span>
              </div>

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
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                  : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                : isBuy
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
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
                              <div className={`text-xs font-bold ${pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {pnl >= 0 ? '+' : ''}
                                {pnl.toLocaleString('en-US')} 円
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
