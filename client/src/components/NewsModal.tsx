import { useState } from 'react';
import {
  X,
  Newspaper,
  Landmark,
  ShieldAlert,
  TrendingUp,
  TrendingDown,
  Activity,
  Sparkles,
  StickyNote,
  Calendar,
  Loader2,
} from 'lucide-react';
import type { Candle, MacroNewsEvent } from '../types';

interface NewsModalProps {
  event: MacroNewsEvent;
  candle: Candle | null;
  onClose: () => void;
  onAnalyzeAroundEvent: (event: MacroNewsEvent) => Promise<void>;
  onCreateNoteAtNews: (event: MacroNewsEvent, price: number) => void;
}

export default function NewsModal({
  event,
  candle,
  onClose,
  onAnalyzeAroundEvent,
  onCreateNoteAtNews,
}: NewsModalProps) {
  const [analyzing, setAnalyzing] = useState(false);

  const isPolitical = event.category.startsWith('政治');
  const isIntervention = event.category.includes('干预');
  const isRateCheck = event.verbalType === 'rate_check';
  const isVerbal = event.markGroup === 'verbal';
  const isFed = event.markGroup === 'fedRate';
  const isBoj = event.markGroup === 'bojRate';

  const biasConfig =
    event.bias === 'up'
      ? { label: '利多美元 / 日元承压', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35', Icon: TrendingUp }
      : event.bias === 'down'
      ? { label: '利空美元 / 日元走强', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35', Icon: TrendingDown }
      : { label: '双向剧烈波动', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35', Icon: Activity };

  const catStyle = isPolitical
    ? { cls: 'bg-purple-500/20 text-purple-300 border-purple-500/40', Icon: Landmark }
    : isIntervention
    ? { cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40', Icon: ShieldAlert }
    : isRateCheck
    ? { cls: 'bg-orange-500/20 text-orange-300 border-orange-500/40', Icon: ShieldAlert }
    : isVerbal
    ? { cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40', Icon: Newspaper }
    : isFed
    ? { cls: 'bg-blue-500/20 text-blue-300 border-blue-500/40', Icon: Landmark }
    : isBoj
    ? { cls: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/40', Icon: Landmark }
    : { cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40', Icon: Newspaper };

  const dayChangePct = candle ? ((candle.close - candle.open) / candle.open) * 100 : null;

  async function handleAnalyze() {
    setAnalyzing(true);
    try {
      await onAnalyzeAroundEvent(event);
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-[#121826] border border-slate-700/90 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 bg-[#151d2e] flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${catStyle.cls}`}>
                <catStyle.Icon className="w-3 h-3" />
                {event.category}
              </span>
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${biasConfig.cls}`}>
                <biasConfig.Icon className="w-3 h-3" />
                {biasConfig.label}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 font-mono">
                <Calendar className="w-3 h-3" />
                {event.date}
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-bold text-slate-100 leading-snug">
              {event.title}
            </h2>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-4 overflow-y-auto">
          {/* Impact meter */}
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0d121c] border border-slate-800">
            <div className="text-xs text-slate-400">历史走势影响力评级</div>
            <div className="flex items-center gap-2.5 flex-1 max-w-[220px]">
              <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    event.baseImpact >= 92 ? 'bg-rose-500' : event.baseImpact >= 85 ? 'bg-amber-400' : 'bg-sky-400'
                  }`}
                  style={{ width: `${Math.min(100, event.baseImpact)}%` }}
                />
              </div>
              <span className="text-xs font-mono font-bold text-slate-100">{event.baseImpact}/100</span>
            </div>
          </div>

          {/* Detailed Narrative */}
          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 text-xs sm:text-sm text-slate-200 leading-relaxed">
            {event.detail}
          </div>

          {/* Matched Candle Snapshot */}
          {candle && (
            <div className="p-3 rounded-xl bg-[#0d121c] border border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>当日/对应周期 K 线表现</span>
                {dayChangePct !== null && (
                  <span className={`font-mono font-semibold ${dayChangePct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {dayChangePct >= 0 ? '+' : ''}
                    {dayChangePct.toFixed(2)}%
                  </span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2 text-xs font-mono">
                <div className="bg-slate-900/80 rounded-lg px-2 py-1.5">
                  <div className="text-[10px] text-slate-500">开盘</div>
                  <div className="text-slate-200">{candle.open.toFixed(3)}</div>
                </div>
                <div className="bg-slate-900/80 rounded-lg px-2 py-1.5">
                  <div className="text-[10px] text-slate-500">最高</div>
                  <div className="text-emerald-400">{candle.high.toFixed(3)}</div>
                </div>
                <div className="bg-slate-900/80 rounded-lg px-2 py-1.5">
                  <div className="text-[10px] text-slate-500">最低</div>
                  <div className="text-rose-400">{candle.low.toFixed(3)}</div>
                </div>
                <div className="bg-slate-900/80 rounded-lg px-2 py-1.5">
                  <div className="text-[10px] text-slate-500">收盘</div>
                  <div className="text-slate-100 font-semibold">{candle.close.toFixed(3)}</div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-slate-800 bg-[#151d2e] flex items-center justify-between gap-2 flex-wrap">
          <button
            onClick={() => onCreateNoteAtNews(event, candle?.close ?? 150)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-medium transition cursor-pointer"
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span>在此日期记笔记</span>
          </button>

          <button
            onClick={handleAnalyze}
            disabled={analyzing}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
          >
            {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{analyzing ? 'AI 剖析中...' : 'AI 深度剖析前后行情'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
