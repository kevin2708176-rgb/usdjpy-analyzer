import { useState } from 'react';
import {
  X,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Target,
  Bookmark,
  Send,
  Loader2,
  KeyRound,
  ExternalLink,
  Trash2,
  Copy,
  Check,
  History,
  ListChecks,
  Crosshair,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';
import type {
  Candle,
  DmmTradeItem,
  HighlightedTradeTarget,
  KeyTradeItem,
  MacroNewsEvent,
  TradeReviewMessage,
  TradeReviewRecord,
  TradeReviewReport,
} from '../types';
import { computeDmmStats, formatYen } from '../utils/dmmStats';
import {
  buildBuiltinTradeReview,
  followUpGeminiTradeReview,
  getStoredGeminiConfig,
  runGeminiTradeReview,
  saveStoredGeminiConfig,
} from '../utils/geminiTradeReview';

interface GeminiTradeReviewModalProps {
  trades: DmmTradeItem[];
  candles: Candle[];
  newsEvents: MacroNewsEvent[];
  initialRange?: { startDate: string; endDate: string } | null;
  savedReviews: TradeReviewRecord[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  onClose: () => void;
  onSaveReview: (record: TradeReviewRecord) => Promise<void>;
  onDeleteReview: (id: string) => Promise<void>;
  onFocusTrade: (target: HighlightedTradeTarget) => void;
}

const QUICK_FOLLOWUPS = [
  '逐笔点评我这区间里最该改进的 2-3 笔操作',
  '帮我设计一套适合 USD/JPY 的分批加仓和止损规则',
  '结合当时的日本汇市干预和利率事件，我有没有逆势扛单？',
];

function inferDefaultRange(trades: DmmTradeItem[]): { startDate: string; endDate: string } {
  if (trades.length === 0) {
    return { startDate: '2026-01-01', endDate: '2026-12-28' };
  }
  const sorted = [...trades].sort((a, b) => a.timestamp - b.timestamp);
  const fmt = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
  return {
    startDate: fmt(sorted[0].timestamp),
    endDate: fmt(sorted[sorted.length - 1].timestamp),
  };
}

function resolveKeyTradeTarget(kt: KeyTradeItem, trades: DmmTradeItem[]): HighlightedTradeTarget | null {
  // 1. Exact orderNo match
  if (kt.orderNo) {
    const byOrder = trades.find((t) => t.orderNo === kt.orderNo);
    if (byOrder) {
      return {
        timestamp: byOrder.timestamp,
        rate: byOrder.rate,
        label: kt.label,
        executedAt: byOrder.executedAt,
        side: byOrder.side,
        tradeType: byOrder.tradeType,
      };
    }
  }
  // 2. Direct timestamp + rate on KeyTradeItem
  if (typeof kt.timestamp === 'number' && typeof kt.rate === 'number') {
    return {
      timestamp: kt.timestamp,
      rate: kt.rate,
      label: kt.label,
      executedAt: kt.executedAt,
    };
  }
  // 3. Parse date & optional rate from executedAt / tradeRef
  const text = `${kt.executedAt || ''} ${kt.tradeRef || ''}`;
  const dateMatch = text.match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
  const rateMatch = text.match(/\b(1\d{2}\.\d{1,3}|[789]\d\.\d{1,3})\b/);
  const parsedRate = typeof kt.rate === 'number' ? kt.rate : rateMatch ? Number(rateMatch[1]) : null;

  if (dateMatch) {
    const [, y, m, d] = dateMatch;
    const dayPrefix = `${y}/${m.padStart(2, '0')}/${d.padStart(2, '0')}`;
    const sameDay = trades.filter((t) => t.executedAt.replace(/-/g, '/').startsWith(dayPrefix));
    if (sameDay.length > 0) {
      let best = sameDay[0];
      if (parsedRate !== null) {
        best = sameDay.reduce((a, b) =>
          Math.abs(b.rate - parsedRate) < Math.abs(a.rate - parsedRate) ? b : a
        );
      }
      return {
        timestamp: best.timestamp,
        rate: best.rate,
        label: kt.label,
        executedAt: best.executedAt,
        side: best.side,
        tradeType: best.tradeType,
      };
    }
    // Fallback to day noon UTC+9 if no exact trade matched
    const ts = Math.floor(Date.parse(`${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T12:00:00+09:00`) / 1000);
    if (Number.isFinite(ts) && parsedRate !== null) {
      return { timestamp: ts, rate: parsedRate, label: kt.label, executedAt: dayPrefix };
    }
  }
  return null;
}

export default function GeminiTradeReviewModal({
  trades,
  candles,
  newsEvents,
  initialRange,
  savedReviews,
  collapsed,
  onToggleCollapse,
  onClose,
  onSaveReview,
  onDeleteReview,
  onFocusTrade,
}: GeminiTradeReviewModalProps) {
  const defaults = initialRange?.startDate && initialRange?.endDate ? initialRange : inferDefaultRange(trades);
  const storedCfg = getStoredGeminiConfig();

  const [tab, setTab] = useState<'review' | 'history'>('review');
  const [startDate, setStartDate] = useState(defaults.startDate);
  const [endDate, setEndDate] = useState(defaults.endDate);
  const [userFocus, setUserFocus] = useState('');

  const [apiKey, setApiKey] = useState(storedCfg.apiKey);
  const [model, setModel] = useState(storedCfg.model);
  const [showKeyBox, setShowKeyBox] = useState(!storedCfg.apiKey);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [report, setReport] = useState<TradeReviewReport | null>(null);
  const [reportSource, setReportSource] = useState<'gemini' | 'builtin'>('gemini');
  const [messages, setMessages] = useState<TradeReviewMessage[]>([]);
  const [followUpInput, setFollowUpInput] = useState('');
  const [sendingFollowUp, setSendingFollowUp] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

  const rangeTrades = trades.filter((t) => {
    if (startDate) {
      const s = Math.floor(new Date(`${startDate}T00:00:00+09:00`).getTime() / 1000);
      if (Number.isFinite(s) && t.timestamp < s) return false;
    }
    if (endDate) {
      const e = Math.floor(new Date(`${endDate}T23:59:59+09:00`).getTime() / 1000);
      if (Number.isFinite(e) && t.timestamp > e) return false;
    }
    return true;
  });

  const stats = computeDmmStats(rangeTrades);

  async function handleRunAnalysis(useBuiltinFallback = false) {
    if (rangeTrades.length === 0) {
      setError('当前选定时间区间内没有 DMM 交易记录，请调整起止日期。');
      return;
    }
    setError(null);

    if (!useBuiltinFallback && !apiKey.trim()) {
      setShowKeyBox(true);
      setError('请先粘贴你的免费 Gemini API Key（或点击下方「内置量化快速预览」先体验界面）。');
      return;
    }

    if (apiKey.trim()) {
      saveStoredGeminiConfig(apiKey.trim(), model);
      setShowKeyBox(false);
    }

    setRunning(true);
    try {
      const result = useBuiltinFallback
        ? buildBuiltinTradeReview({ startDate, endDate, trades: rangeTrades, candles, newsEvents })
        : await runGeminiTradeReview({
            apiKey: apiKey.trim(),
            model,
            startDate,
            endDate,
            trades: rangeTrades,
            candles,
            newsEvents,
            userFocus: userFocus.trim() || undefined,
          });
      setActiveId(`review-${Math.random().toString(36).slice(2, 10)}`);
      setReport(result);
      setReportSource(useBuiltinFallback ? 'builtin' : 'gemini');
      setMessages([]);
      setSavedFlag(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '分析失败');
    } finally {
      setRunning(false);
    }
  }

  async function handleSendFollowUp(questionText?: string) {
    const q = (questionText ?? followUpInput).trim();
    if (!q || !report) return;
    if (!apiKey.trim()) {
      setShowKeyBox(true);
      setError('多轮追问需要填写 Gemini API Key。');
      return;
    }
    setError(null);
    setFollowUpInput('');
    const userMsg: TradeReviewMessage = { role: 'user', text: q, createdAt: Date.now() };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setSendingFollowUp(true);
    try {
      const reply = await followUpGeminiTradeReview({
        apiKey: apiKey.trim(),
        model,
        startDate,
        endDate,
        trades: rangeTrades,
        candles,
        newsEvents,
        report,
        history: messages,
        question: q,
      });
      const updatedMsgs: TradeReviewMessage[] = [
        ...nextHistory,
        { role: 'model', text: reply, createdAt: Date.now() },
      ];
      setMessages(updatedMsgs);
      setSavedFlag(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '追问失败');
    } finally {
      setSendingFollowUp(false);
    }
  }

  async function handleSaveCurrent() {
    if (!report) return;
    const now = Date.now();
    const record: TradeReviewRecord = {
      id: activeId || `review-${Math.random().toString(36).slice(2, 10)}`,
      startDate,
      endDate,
      tradeCount: rangeTrades.length,
      settlementPnl: stats.totalSettlementPnl,
      winRate: stats.winRate,
      userFocus: userFocus.trim() || undefined,
      model: reportSource === 'gemini' ? model : 'builtin',
      source: reportSource,
      report,
      messages,
      createdAt: now,
      updatedAt: now,
    };
    setActiveId(record.id);
    await onSaveReview(record);
    setSavedFlag(true);
  }

  function handleCopyMarkdown() {
    if (!report) return;
    const lines = [
      `# USD/JPY DMM 实盘复盘 (${startDate} ~ ${endDate})`,
      `- 综合评分: **${report.overallScore}/100**`,
      `- 总评: ${report.overallVerdict}`,
      '',
      '## ✅ 成功之处',
      ...report.strengths.map((s) => `- ${s}`),
      '',
      '## ⚠️ 不足之处',
      ...report.weaknesses.map((w) => `- ${w}`),
      '',
      '## 🎯 改善建议',
      ...report.improvements.map((im) => `- ${im}`),
    ];
    if (messages.length > 0) {
      lines.push('', '## 💬 追问记录');
      for (const m of messages) {
        lines.push(`**${m.role === 'user' ? '我' : 'Gemini'}**: ${m.text}`);
      }
    }
    navigator.clipboard?.writeText(lines.join('\n'));
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 2000);
  }

  function openSavedRecord(rec: TradeReviewRecord) {
    setActiveId(rec.id);
    setStartDate(rec.startDate);
    setEndDate(rec.endDate);
    setUserFocus(rec.userFocus || '');
    setReport(rec.report);
    setReportSource(rec.source);
    setMessages(rec.messages || []);
    setSavedFlag(true);
    setTab('review');
  }

  if (collapsed) {
    return (
      <button
        onClick={onToggleCollapse}
        className="fixed bottom-9 right-3 z-40 inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 text-white text-xs font-semibold shadow-2xl border border-indigo-300/60 cursor-pointer"
        title="展开 Gemini 实盘复盘分屏"
      >
        <Sparkles className="w-3.5 h-3.5" />
        <span>展开 Gemini 复盘</span>
      </button>
    );
  }

  return (
    <aside className="w-full h-[50%] md:h-full md:w-[440px] lg:w-[490px] shrink-0 flex flex-col bg-[#121826] border-t md:border-t-0 md:border-l border-indigo-500/45 shadow-2xl overflow-hidden z-20">
        {/* Header */}
        <div className="px-3.5 py-2.5 border-b border-slate-800 bg-[#151d30] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500 to-sky-500 flex items-center justify-center text-white shrink-0">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                Gemini 实盘复盘（分屏联动）
              </h2>
              <p className="text-[10px] text-slate-400 truncate">
                点击关键交易「📍 定位到图表」同步高亮 K 线
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <div className="flex items-center bg-slate-900 p-0.5 rounded-lg border border-slate-800 text-[10px]">
              <button
                onClick={() => setTab('review')}
                className={`px-2 py-1 rounded-md font-medium cursor-pointer ${
                  tab === 'review' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                复盘
              </button>
              <button
                onClick={() => setTab('history')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium cursor-pointer ${
                  tab === 'history' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <History className="w-3 h-3" />
                <span>{savedReviews.length}</span>
              </button>
            </div>
            <button
              onClick={onToggleCollapse}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              title="折叠复盘面板（保留当前内容）"
            >
              <ChevronRight className="w-4 h-4 hidden md:block" />
              <ChevronDown className="w-4 h-4 md:hidden" />
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              title="关闭复盘分屏"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {tab === 'history' ? (
          <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
            {savedReviews.length === 0 ? (
              <div className="text-center py-12 text-xs text-slate-500">
                还没有保存的复盘报告。生成分析后点击「保存并云同步」，即可在电脑、手机和 iPad 随时回看。
              </div>
            ) : (
              savedReviews.map((rec) => (
                <div
                  key={rec.id}
                  className="p-3.5 rounded-xl bg-[#0d121c] hover:bg-slate-800/70 border border-slate-800 hover:border-indigo-500/40 transition flex items-start justify-between gap-3"
                >
                  <button
                    onClick={() => openSavedRecord(rec)}
                    className="flex-1 text-left cursor-pointer space-y-1 min-w-0"
                  >
                    <div className="flex items-center gap-2 flex-wrap text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-mono font-bold">
                        {rec.report.overallScore} 分
                      </span>
                      <span className="font-mono text-slate-300">
                        {rec.startDate} ~ {rec.endDate}
                      </span>
                      <span className="text-slate-400 font-mono">{rec.tradeCount} 笔</span>
                      <span className={`font-mono font-semibold ${rec.settlementPnl >= 0 ? 'text-yellow-300' : 'text-fuchsia-400'}`}>
                        {formatYen(rec.settlementPnl)}
                      </span>
                      {rec.messages?.length > 0 && (
                        <span className="text-[10px] text-sky-400">{Math.ceil(rec.messages.length / 2)} 轮追问</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-200 line-clamp-2 leading-relaxed">
                      {rec.report.overallVerdict}
                    </p>
                  </button>
                  <button
                    onClick={() => onDeleteReview(rec.id)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/15 cursor-pointer shrink-0"
                    title="删除该复盘报告"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* Range + Gemini Key Controls */}
            <div className="p-3 rounded-xl bg-[#0e1420] border border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                />
                <span className="text-slate-500 text-xs">至</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                />
                <div className="text-[11px] font-mono text-slate-300 bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-800">
                  共 <strong className="text-sky-300">{rangeTrades.length}</strong> 笔 · 结算{' '}
                  <strong className={stats.totalSettlementPnl >= 0 ? 'text-yellow-300' : 'text-fuchsia-400'}>
                    {formatYen(stats.totalSettlementPnl)}
                  </strong>
                </div>
                <button
                  type="button"
                  onClick={() => setShowKeyBox((v) => !v)}
                  className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 cursor-pointer"
                >
                  <KeyRound className="w-3 h-3 text-amber-400" />
                  <span>{apiKey ? 'Gemini Key 已就绪' : '配置 Gemini Key'}</span>
                </button>
              </div>

              {showKeyBox && (
                <div className="p-2.5 rounded-lg bg-slate-900/90 border border-indigo-500/30 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300 font-medium">Gemini API Key（仅存于本机浏览器，直连 Google API）</span>
                    <a
                      href="https://aistudio.google.com/app/apikey"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 underline"
                    >
                      <span>免费获取 API Key</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="password"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder="粘贴 AIza... Gemini API Key"
                      className="flex-1 bg-[#0b0e14] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                    />
                    <select
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      className="bg-[#0b0e14] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite（推荐・最新免费）</option>
                      <option value="gemini-3.5-flash">gemini-3.5-flash（均衡深度）</option>
                      <option value="gemini-3.5-pro">gemini-3.5-pro（最强推理）</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={userFocus}
                  onChange={(e) => setUserFocus(e.target.value)}
                  placeholder="可选：补充你想重点分析的问题（如：5月初那波加仓是否太急？止盈是不是太早？）"
                  className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => handleRunAnalysis(false)}
                    disabled={running}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 text-white text-xs font-semibold shadow-md cursor-pointer disabled:opacity-50"
                  >
                    {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    <span>{running ? 'Gemini 分析中...' : '开始 Gemini 复盘'}</span>
                  </button>
                  {!apiKey && (
                    <button
                      onClick={() => handleRunAnalysis(true)}
                      disabled={running}
                      className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
                      title="暂无 API Key 时可先用内置引擎预览复盘报告结构"
                    >
                      快速预览
                    </button>
                  )}
                </div>
              </div>

              {error && <p className="text-xs text-rose-400">{error}</p>}
            </div>

            {/* Structured Review Report */}
            {report && (
              <div className="space-y-3.5">
                {/* Score & Verdict */}
                <div className="p-3.5 rounded-xl bg-gradient-to-r from-indigo-950/70 to-slate-900 border border-indigo-500/40 flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-indigo-300">
                        {reportSource === 'gemini' ? `Gemini (${model}) 综合诊断` : '内置量化初评预览'}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {startDate} ~ {endDate}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-100 leading-relaxed">{report.overallVerdict}</p>
                  </div>
                  <div className="shrink-0 text-center px-3 py-1.5 rounded-xl bg-indigo-500/20 border border-indigo-400/40">
                    <div className="text-lg font-mono font-bold text-white">{report.overallScore}</div>
                    <div className="text-[10px] text-indigo-300">操作评分</div>
                  </div>
                </div>

                {/* Strengths / Weaknesses / Improvements */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-emerald-950/25 border border-emerald-500/35 space-y-2">
                    <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>成功之处（做得好的地方）</span>
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-200 list-disc pl-4 leading-relaxed">
                      {report.strengths.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-3.5 rounded-xl bg-rose-950/25 border border-rose-500/35 space-y-2">
                    <div className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" />
                      <span>不足之处（暴露的风险与问题）</span>
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-200 list-disc pl-4 leading-relaxed">
                      {report.weaknesses.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-sky-950/25 border border-sky-500/35 space-y-2">
                  <div className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                    <Target className="w-4 h-4" />
                    <span>具体可执行改善建议（入场 / 止盈止损 / 加仓节奏）</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-200 list-disc pl-4 leading-relaxed">
                    {report.improvements.map((im, i) => (
                      <li key={i}>{im}</li>
                    ))}
                  </ul>
                </div>

                {/* Key Trades Spotlight with 1-Click Jump to Chart */}
                {report.keyTrades?.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-amber-300 flex items-center justify-between">
                      <span>关键交易点评</span>
                      <span className="text-[10px] font-normal text-slate-400">点击按钮直接锁定对应 K 线</span>
                    </div>
                    <div className="space-y-2">
                      {report.keyTrades.map((kt, i) => {
                        const target = resolveKeyTradeTarget(kt, trades);
                        return (
                          <div
                            key={i}
                            className="p-3 rounded-xl bg-[#0d121c] border border-slate-800 hover:border-sky-500/45 transition space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-amber-300">{kt.label}</span>
                              {target && (
                                <button
                                  type="button"
                                  onClick={() => onFocusTrade(target)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/50 text-[10px] font-semibold text-sky-200 transition cursor-pointer shrink-0"
                                >
                                  <Crosshair className="w-3 h-3" />
                                  <span>📍 定位到图表</span>
                                </button>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-sky-300">{kt.tradeRef}</div>
                            <p className="text-xs text-slate-300 leading-relaxed">{kt.comment}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Next Trade Checklist */}
                {report.nextChecklist?.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1.5">
                    <div className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                      <ListChecks className="w-4 h-4" />
                      <span>下次开仓前检查清单</span>
                    </div>
                    <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                      {report.nextChecklist.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Multi-turn Follow-up Q&A */}
                <div className="p-3.5 rounded-xl bg-[#0d121d] border border-indigo-500/35 space-y-3">
                  <div className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>继续追问 Gemini（多轮对话复盘）</span>
                  </div>

                  {messages.length > 0 && (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {messages.map((m, i) => (
                        <div
                          key={i}
                          className={`p-2.5 rounded-xl text-xs leading-relaxed whitespace-pre-wrap ${
                            m.role === 'user'
                              ? 'bg-sky-600/20 border border-sky-500/35 text-sky-100 ml-6'
                              : 'bg-slate-900 border border-slate-800 text-slate-200 mr-4'
                          }`}
                        >
                          <div className="text-[10px] font-semibold mb-1 opacity-75">
                            {m.role === 'user' ? '我的追问' : 'Gemini 教练'}
                          </div>
                          {m.text}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_FOLLOWUPS.map((q, i) => (
                      <button
                        key={i}
                        type="button"
                        disabled={sendingFollowUp}
                        onClick={() => handleSendFollowUp(q)}
                        className="text-[10px] px-2 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                      >
                        {q}
                      </button>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={followUpInput}
                      onChange={(e) => setFollowUpInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendFollowUp();
                        }
                      }}
                      placeholder="继续追问具体的某笔订单、加仓点位或替代策略..."
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      disabled={sendingFollowUp || !followUpInput.trim()}
                      onClick={() => handleSendFollowUp()}
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {sendingFollowUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>发送</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        {tab === 'review' && report && (
          <div className="px-4 py-2.5 border-t border-slate-800 bg-[#151d30] flex items-center justify-between gap-2 flex-wrap">
            <button
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
            >
              {copiedMd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedMd ? '已复制 Markdown' : '复制报告'}</span>
            </button>

            <button
              onClick={handleSaveCurrent}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                savedFlag
                  ? 'bg-emerald-600/25 border border-emerald-500/45 text-emerald-300'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>{savedFlag ? '已保存并云同步' : '保存报告（同步至手机/iPad）'}</span>
            </button>
          </div>
        )}
    </aside>
  );
}
