import { useState } from 'react';
import {
  X,
  Sparkles,
  TrendingUp,
  TrendingDown,
  Clock,
  Layers,
  StickyNote,
  Send,
  Loader2,
  Trash2,
  Award,
  BookOpen,
  AlertCircle,
} from 'lucide-react';
import type { AnalysisItem } from '../types';
import { formatTimestamp } from '../utils/indicators';

interface EventModalProps {
  analysis: AnalysisItem;
  onClose: () => void;
  onDeepAnalyze: (analysis: AnalysisItem, userPrompt: string) => Promise<void>;
  onCreateNoteAtEvent: (analysis: AnalysisItem) => void;
  onDelete?: (id: string) => Promise<void>;
}

function getPriorityStyle(priority: string) {
  if (priority.includes('P0')) {
    return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
  }
  if (priority.includes('P1')) {
    return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  }
  return 'bg-slate-700/60 text-slate-300 border-slate-600/50';
}

function getCategoryStyle(category: string) {
  if (category.startsWith('政治')) {
    return 'bg-purple-500/20 text-purple-300 border-purple-500/30';
  }
  if (category.includes('干预')) {
    return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  }
  if (category.startsWith('技术')) {
    return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';
  }
  return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
}

export default function EventModal({
  analysis,
  onClose,
  onDeepAnalyze,
  onCreateNoteAtEvent,
  onDelete,
}: EventModalProps) {
  const [prompt, setPrompt] = useState(analysis.userPrompt || '');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isUp = analysis.direction === 'up';
  const showTime = analysis.timeframe === '15m' || analysis.timeframe === '1h' || analysis.timeframe === '4h';

  async function handleRunDeep() {
    setRunning(true);
    setError(null);
    try {
      await onDeepAnalyze(analysis, prompt);
    } catch (err) {
      setError(err instanceof Error ? err.message : '深度分析失败');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col bg-[#121826] border border-slate-700/80 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-start justify-between gap-3 bg-[#151c2c]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1.5">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  analysis.deepAnalysis
                    ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                    : 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                {analysis.deepAnalysis
                  ? analysis.source === 'llm'
                    ? 'AI 大模型深度归因'
                    : 'AI 深度复盘报告'
                  : 'AI 自动初步判断'}
              </span>

              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold ${
                  isUp ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {isUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                {analysis.priceStart.toFixed(2)} → {analysis.priceEnd.toFixed(2)} ({isUp ? '+' : ''}
                {analysis.changePct.toFixed(2)}%)
              </span>

              <span className="text-[11px] text-slate-400 inline-flex items-center gap-1 font-mono">
                <Clock className="w-3 h-3" />
                {formatTimestamp(analysis.startTime, showTime)} ~ {formatTimestamp(analysis.endTime, showTime)}
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-bold text-slate-100 leading-snug">
              {analysis.title}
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
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Summary */}
          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 text-xs sm:text-sm text-slate-200 leading-relaxed">
            {analysis.summary}
          </div>

          {/* Prioritized Impact Factors */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Award className="w-4 h-4 text-amber-400" />
                财经与政治影响因子（按相关度 × 出现时机排序）
              </h3>
              <span className="text-[11px] text-slate-500">共 {analysis.factors.length} 项</span>
            </div>

            <div className="space-y-2.5">
              {analysis.factors.map((f, idx) => (
                <div
                  key={f.id || idx}
                  className="p-3 rounded-xl bg-[#0e131e] border border-slate-800/90 hover:border-slate-700 transition"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap mb-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-mono font-bold text-slate-300">#{f.rank || idx + 1}</span>
                      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${getPriorityStyle(f.priority)}`}>
                        {f.priority}
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[11px] border ${getCategoryStyle(f.category)}`}>
                        {f.category}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {f.date ? `${f.date} · ` : ''}
                      <span className="text-sky-300">{f.timingLabel}</span>
                    </div>
                  </div>

                  <div className="text-xs sm:text-sm font-semibold text-slate-100 mb-1">
                    {f.title}
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{f.detail}</p>

                  {/* Score Bars */}
                  <div className="mt-2.5 pt-2 border-t border-slate-800/70 grid grid-cols-3 gap-2 text-[11px] font-mono">
                    <div>
                      <div className="flex justify-between text-slate-400 mb-0.5">
                        <span>相关度</span>
                        <span className="text-slate-200">{f.relevanceScore}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full bg-sky-500 rounded-full" style={{ width: `${Math.min(100, f.relevanceScore)}%` }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-slate-400 mb-0.5">
                        <span>时机权重</span>
                        <span className="text-slate-200">{f.timingScore}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${Math.min(100, f.timingScore)}%` }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-slate-400 mb-0.5">
                        <span>综合优先</span>
                        <span className="text-amber-300 font-semibold">{f.priorityScore}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full bg-amber-400 rounded-full" style={{ width: `${Math.min(100, f.priorityScore)}%` }} />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Deep Analysis Section (if available) */}
          {analysis.deepAnalysis && (
            <div className="space-y-3 pt-2 border-t border-slate-800">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                <Layers className="w-4 h-4" />
                追加深度判断详情
              </h3>

              {analysis.deepAnalysis.llmFallbackNote && (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{analysis.deepAnalysis.llmFallbackNote}</span>
                </div>
              )}

              {analysis.deepAnalysis.followUpAnswer && (
                <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-xs sm:text-sm text-indigo-100 leading-relaxed">
                  <div className="text-[11px] font-semibold text-indigo-300 mb-1">针对你的追问：</div>
                  {analysis.deepAnalysis.followUpAnswer}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5">
                <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                  <div className="text-xs font-semibold text-sky-300 mb-1">技术面与结构复盘</div>
                  <p className="text-xs text-slate-300 leading-relaxed">{analysis.deepAnalysis.technicalContext}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                  <div className="text-xs font-semibold text-emerald-300 mb-1">利差与资金面传导逻辑</div>
                  <p className="text-xs text-slate-300 leading-relaxed">{analysis.deepAnalysis.marketMechanism}</p>
                </div>
                {analysis.deepAnalysis.keyLessons?.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                    <div className="text-xs font-semibold text-amber-300 mb-1.5 flex items-center gap-1">
                      <BookOpen className="w-3.5 h-3.5" />
                      历史复盘启示
                    </div>
                    <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                      {analysis.deepAnalysis.keyLessons.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Follow-up Deep Analysis Prompt Box */}
          <div className="p-3.5 rounded-xl bg-[#0d121d] border border-indigo-500/30 space-y-2.5">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              {analysis.deepAnalysis ? '继续追问 / 重新生成深度分析' : '对该段行情进行追加深度分析'}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="可选：输入你关心的具体问题（如：日本央行是否干预？与美债利差的关系？）"
                className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <button
                onClick={handleRunDeep}
                disabled={running}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{running ? '分析中...' : '深度分析'}</span>
              </button>
            </div>
            {error && <p className="text-xs text-rose-400">{error}</p>}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-800 bg-[#151c2c] flex items-center justify-between gap-2">
          <button
            onClick={() => onCreateNoteAtEvent(analysis)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-medium transition cursor-pointer"
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span>在此行情处记笔记</span>
          </button>

          <div className="flex items-center gap-2">
            {analysis.type === 'custom' && onDelete && (
              <button
                onClick={async () => {
                  await onDelete(analysis.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-rose-400 hover:bg-rose-500/15 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>删除</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition cursor-pointer"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
