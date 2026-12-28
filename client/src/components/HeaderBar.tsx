import {
  Sparkles,
  StickyNote,
  ScanSearch,
  Settings,
  RefreshCw,
  ListTree,
  TrendingUp,
  TrendingDown,
  X,
  Upload,
} from 'lucide-react';
import type { IndicatorConfig, MarketResponse, Timeframe } from '../types';

interface HeaderBarProps {
  market: MarketResponse | null;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  indicators: IndicatorConfig;
  onToggleIndicator: (key: keyof IndicatorConfig) => void;
  interactionMode: 'normal' | 'note' | 'range';
  onSetInteractionMode: (mode: 'normal' | 'note' | 'range') => void;
  rangeStartTime: number | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenDrawer: () => void;
  onOpenSettings: () => void;
  onOpenDmmUpload: () => void;
  eventsCount: number;
  notesCount: number;
  dmmTradesCount: number;
}

const TIMEFRAMES: { id: Timeframe; label: string; shortLabel: string }[] = [
  { id: '15m', label: '15分', shortLabel: '15m' },
  { id: '1h', label: '1小时', shortLabel: '1H' },
  { id: '4h', label: '4小时', shortLabel: '4H' },
  { id: '1d', label: '日线', shortLabel: '日' },
  { id: '1wk', label: '周线', shortLabel: '周' },
  { id: '1mo', label: '月线', shortLabel: '月' },
];

const INDICATORS: { key: keyof IndicatorConfig; label: string; group: 'overlay' | 'sub' }[] = [
  { key: 'ma', label: 'MA', group: 'overlay' },
  { key: 'ema', label: 'EMA', group: 'overlay' },
  { key: 'boll', label: 'BOLL', group: 'overlay' },
  { key: 'macd', label: 'MACD', group: 'sub' },
  { key: 'rsi', label: 'RSI', group: 'sub' },
  { key: 'atr', label: 'ATR', group: 'sub' },
];

export default function HeaderBar({
  market,
  timeframe,
  onTimeframeChange,
  indicators,
  onToggleIndicator,
  interactionMode,
  onSetInteractionMode,
  rangeStartTime,
  loading,
  onRefresh,
  onOpenDrawer,
  onOpenSettings,
  onOpenDmmUpload,
  eventsCount,
  notesCount,
  dmmTradesCount,
}: HeaderBarProps) {
  const isUp = (market?.change ?? 0) >= 0;

  return (
    <header className="border-b border-slate-800/90 bg-[#111622] px-2.5 py-1.5 sm:px-4 sm:py-2 select-none shrink-0 z-20">
      {/* Row 1: Compact Pair + Live Price + Quick Utility Icons (never wraps on mobile portrait) */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center font-bold text-[10px] sm:text-xs text-white shadow-sm shrink-0">
            ¥/$
          </div>
          <div className="flex items-baseline gap-1.5 sm:gap-2 min-w-0">
            <h1 className="font-bold text-xs sm:text-base tracking-tight text-slate-100 shrink-0">
              USD/JPY
            </h1>
            {market?.lastPrice && (
              <>
                <span className="text-sm sm:text-lg font-mono font-semibold text-white shrink-0">
                  {market.lastPrice.toFixed(3)}
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 text-[11px] sm:text-xs font-mono font-medium shrink-0 ${
                    isUp ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {isUp ? <TrendingUp className="w-3 h-3 hidden sm:inline" /> : <TrendingDown className="w-3 h-3 hidden sm:inline" />}
                  {isUp ? '+' : ''}
                  {market.changePct.toFixed(2)}%
                </span>
              </>
            )}
          </div>
        </div>

        {/* Desktop full action bar / Mobile compact top-right icons */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Desktop-only inline action buttons (on mobile these move to slim scrollable strip below) */}
          <button
            onClick={() => onSetInteractionMode(interactionMode === 'range' ? 'normal' : 'range')}
            className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
              interactionMode === 'range'
                ? 'bg-sky-500 text-white shadow-md shadow-sky-500/25'
                : 'bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 border border-sky-500/30'
            }`}
            title="在图表上依次点击起点和终点，让 AI 进行区间深度归因分析"
          >
            <ScanSearch className="w-3.5 h-3.5" />
            <span>{interactionMode === 'range' ? '取消框选' : 'AI 区间深析'}</span>
          </button>

          <button
            onClick={() => onSetInteractionMode(interactionMode === 'note' ? 'normal' : 'note')}
            className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
              interactionMode === 'note'
                ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/25'
                : 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30'
            }`}
            title="点击图表任意 K 线位置打上小记号并记录思考"
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span>{interactionMode === 'note' ? '取消打点' : '打点记笔记'}</span>
          </button>

          <button
            onClick={onOpenDmmUpload}
            className={`inline-flex items-center gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-medium transition cursor-pointer border ${
              dmmTradesCount > 0
                ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 border-emerald-500/40'
                : 'bg-slate-800/90 hover:bg-slate-700 text-slate-200 border-slate-700/80'
            }`}
            title="一键上传或删除 DMM FX 实盘交易履历 CSV"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-400" />
            <span>DMM</span>
            {dmmTradesCount > 0 && (
              <span className="text-[10px] px-1 rounded-full bg-emerald-500/30 text-emerald-200 font-mono">
                {dmmTradesCount}
              </span>
            )}
          </button>

          <button
            onClick={onOpenDrawer}
            className="inline-flex items-center gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition cursor-pointer"
            title="查看全部 AI 大行情与个人笔记目录"
          >
            <ListTree className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden sm:inline">目录</span>
            <span className="hidden sm:inline text-[10px] px-1.5 rounded-full bg-slate-900 text-slate-300 font-mono">
              {eventsCount + notesCount}
            </span>
          </button>

          <button
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700/80 text-[11px] sm:text-xs font-medium transition cursor-pointer disabled:opacity-50"
            title="每 1 小时自动更新最新汇率，也可点击立即手动更新"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-sky-400' : 'text-sky-400'}`} />
            <span className="hidden sm:inline">{loading ? '更新中' : '更新'}</span>
            {market?.updatedAt && !loading && (
              <span className="hidden md:inline text-[10px] font-mono text-slate-400">
                {new Date(market.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </button>

          <button
            onClick={onOpenSettings}
            className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700/70 transition cursor-pointer"
            title="AI 模型配置 & 跨端云同步"
          >
            <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>
      </div>

      {/* Row 2: Single horizontally scrollable strip for Timeframes + Indicators + Mobile AI/Note shortcuts */}
      <div className="mt-1.5 pt-1.5 border-t border-slate-800/70 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1 shrink-0">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf.id}
              onClick={() => onTimeframeChange(tf.id)}
              className={`px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md text-[11px] sm:text-xs font-medium transition cursor-pointer ${
                timeframe === tf.id
                  ? 'bg-slate-100 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/80'
              }`}
            >
              <span className="sm:hidden">{tf.shortLabel}</span>
              <span className="hidden sm:inline">{tf.label}</span>
            </button>
          ))}
        </div>

        <div className="h-3.5 w-px bg-slate-800 shrink-0" />

        {/* Mobile quick AI / Note pills inside Row 2 so header stays ultra-compact */}
        <div className="flex md:hidden items-center gap-1 shrink-0">
          <button
            onClick={() => onSetInteractionMode(interactionMode === 'range' ? 'normal' : 'range')}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer ${
              interactionMode === 'range'
                ? 'bg-sky-500 text-white border-sky-400'
                : 'bg-sky-500/15 text-sky-300 border-sky-500/35'
            }`}
          >
            <ScanSearch className="w-3 h-3" />
            <span>AI深析</span>
          </button>
          <button
            onClick={() => onSetInteractionMode(interactionMode === 'note' ? 'normal' : 'note')}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer ${
              interactionMode === 'note'
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
            }`}
          >
            <StickyNote className="w-3 h-3" />
            <span>笔记</span>
          </button>
          <div className="h-3.5 w-px bg-slate-800 mx-0.5" />
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[11px] text-slate-500 mr-0.5 hidden sm:inline">指标:</span>
          {INDICATORS.map((ind) => {
            const active = indicators[ind.key];
            return (
              <button
                key={ind.key}
                onClick={() => onToggleIndicator(ind.key)}
                className={`px-1.5 sm:px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-mono transition cursor-pointer border ${
                  active
                    ? ind.group === 'overlay'
                      ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-transparent text-slate-500 border-slate-800 hover:text-slate-300 hover:border-slate-700'
                }`}
              >
                {ind.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Mode Helper Banner */}
      {interactionMode !== 'normal' && (
        <div
          className={`mt-1.5 px-2.5 py-1 rounded-lg text-[11px] sm:text-xs flex items-center justify-between gap-2 ${
            interactionMode === 'range'
              ? 'bg-sky-500/15 border border-sky-500/35 text-sky-200'
              : 'bg-amber-500/15 border border-amber-500/35 text-amber-200'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            {interactionMode === 'range' ? (
              <span>
                {rangeStartTime
                  ? '已选起点！请点选终点 K 线触发 AI 深度分析。'
                  : 'AI 深析模式：请先点击某段行情的起点 K 线。'}
              </span>
            ) : (
              <span>笔记模式：请点击任意一根 K 线打点记思考。</span>
            )}
          </div>
          <button
            onClick={() => onSetInteractionMode('normal')}
            className="p-0.5 rounded hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </header>
  );
}
