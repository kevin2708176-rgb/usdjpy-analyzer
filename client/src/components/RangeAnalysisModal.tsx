import { useState } from 'react';
import { X, ScanSearch, Sparkles, Loader2 } from 'lucide-react';
import type { Timeframe } from '../types';
import { formatTimestamp } from '../utils/indicators';

interface RangeAnalysisModalProps {
  startTime: number;
  endTime: number;
  timeframe: Timeframe;
  onClose: () => void;
  onSubmit: (userPrompt: string) => Promise<void>;
}

const QUICK_PROMPTS = [
  '详细拆解这段行情的财经与政治核心驱动及优先级',
  '这段走势中日本央行政策与美债利差分别起了什么作用？',
  '分析技术面突破与市场套息交易平仓的共振逻辑',
];

export default function RangeAnalysisModal({
  startTime,
  endTime,
  timeframe,
  onClose,
  onSubmit,
}: RangeAnalysisModalProps) {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const minT = Math.min(startTime, endTime);
  const maxT = Math.max(startTime, endTime);
  const showTime = timeframe === '15m' || timeframe === '1h' || timeframe === '4h';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await onSubmit(prompt);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '分析失败');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-lg bg-[#121826] border border-sky-500/40 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-800 bg-[#151d2e] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-sky-300">
              <ScanSearch className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100">AI 指定区间深度分析</h2>
              <p className="text-[11px] text-sky-300 font-mono">
                {formatTimestamp(minT, showTime)} → {formatTimestamp(maxT, showTime)} ({timeframe})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">
              你想让 AI 重点分析什么？（留空则自动执行全维度财经/政治/技术归因）
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="例如：为什么这几天突然大跌？和日本财务省干预还是美国非农有关？"
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              autoFocus
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((q, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setPrompt(q)}
                className="text-[11px] px-2.5 py-1 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-300 border border-slate-700 transition cursor-pointer text-left"
              >
                {q}
              </button>
            ))}
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}
        </div>

        <div className="px-4 py-3 border-t border-slate-800 bg-[#151d2e] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{loading ? 'AI 分析中...' : '开始深度分析'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
