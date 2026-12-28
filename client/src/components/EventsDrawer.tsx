import { useState } from 'react';
import { X, Sparkles, StickyNote, TrendingUp, TrendingDown, Clock, Newspaper, Landmark, ShieldAlert } from 'lucide-react';
import type { AnalysisItem, MacroNewsEvent, NoteItem } from '../types';
import { formatTimestamp } from '../utils/indicators';

interface EventsDrawerProps {
  open: boolean;
  onClose: () => void;
  analyses: AnalysisItem[];
  notes: NoteItem[];
  newsEvents: MacroNewsEvent[];
  onSelectAnalysis: (item: AnalysisItem) => void;
  onSelectNote: (note: NoteItem) => void;
  onSelectNews: (event: MacroNewsEvent) => void;
}

export default function EventsDrawer({
  open,
  onClose,
  analyses,
  notes,
  newsEvents,
  onSelectAnalysis,
  onSelectNote,
  onSelectNews,
}: EventsDrawerProps) {
  const [tab, setTab] = useState<'news' | 'analyses' | 'notes'>('news');
  const [newsFilter, setNewsFilter] = useState<'all' | 'intervention' | 'verbal' | 'rates' | 'macro'>('all');

  if (!open) return null;

  const filteredNews = newsEvents.filter((evt) => {
    if (newsFilter === 'all') return true;
    if (newsFilter === 'intervention') return evt.markGroup === 'intervention' || evt.category.includes('干预');
    if (newsFilter === 'verbal') return evt.markGroup === 'verbal';
    if (newsFilter === 'rates') return evt.markGroup === 'fedRate' || evt.markGroup === 'bojRate';
    return evt.markGroup === 'news' || (!evt.markGroup && !evt.category.includes('干预'));
  });
  const interventionCount = newsEvents.filter((e) => e.markGroup === 'intervention' || e.category.includes('干预')).length;
  const verbalCount = newsEvents.filter((e) => e.markGroup === 'verbal').length;
  const rateCount = newsEvents.filter((e) => e.markGroup === 'fedRate' || e.markGroup === 'bojRate').length;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-xs" onClick={onClose}>
      <aside
        className="w-full max-w-md h-full bg-[#111622] border-l border-slate-800 flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
            <button
              onClick={() => setTab('news')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                tab === 'news' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Newspaper className="w-3.5 h-3.5" />
              <span>新闻 ({newsEvents.length})</span>
            </button>
            <button
              onClick={() => setTab('analyses')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                tab === 'analyses' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI ({analyses.length})</span>
            </button>
            <button
              onClick={() => setTab('notes')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                tab === 'notes' ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <StickyNote className="w-3.5 h-3.5" />
              <span>笔记 ({notes.length})</span>
            </button>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {tab === 'news' ? (
            <>
              <div className="flex items-center gap-1.5 pb-1 overflow-x-auto no-scrollbar">
                {[
                  { id: 'all', label: `全部 (${newsEvents.length})` },
                  { id: 'intervention', label: `汇市干预 (${interventionCount})` },
                  { id: 'verbal', label: `口头/RateCheck (${verbalCount})` },
                  { id: 'rates', label: `美日利率 (${rateCount})` },
                  { id: 'macro', label: '重大新闻' },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setNewsFilter(f.id as typeof newsFilter)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium shrink-0 transition cursor-pointer border ${
                      newsFilter === f.id
                        ? 'bg-sky-500/20 text-sky-200 border-sky-500/45'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {filteredNews.map((evt) => {
                const isPolitical = evt.category.startsWith('政治');
                const isIntervention = evt.category.includes('干预');
                const IconComp = isPolitical ? Landmark : isIntervention ? ShieldAlert : Newspaper;
                const badgeCls = isPolitical
                  ? 'bg-purple-500/20 text-purple-300'
                  : isIntervention
                  ? evt.interventionAction === 'sell_jpy'
                    ? 'bg-teal-500/20 text-teal-300'
                    : 'bg-rose-500/20 text-rose-300'
                  : 'bg-sky-500/20 text-sky-300';
                return (
                  <button
                    key={evt.id}
                    onClick={() => {
                      onSelectNews(evt);
                      onClose();
                    }}
                    className="w-full text-left p-3 rounded-xl bg-[#0d121c] hover:bg-slate-800/70 border border-slate-800/90 hover:border-sky-500/40 transition cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-semibold ${badgeCls}`}>
                        <IconComp className="w-3 h-3" />
                        {evt.category}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">{evt.date}</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-100 leading-snug">{evt.title}</div>
                    <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">{evt.detail}</p>
                  </button>
                );
              })}
            </>
          ) : tab === 'analyses' ? (
            analyses.length === 0 ? (
              <div className="text-center py-12 text-xs text-slate-500">当前周期暂无 AI 行情记录</div>
            ) : (
              analyses.map((item) => {
                const isUp = item.direction === 'up';
                const topFactor = item.factors?.[0];
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onSelectAnalysis(item);
                      onClose();
                    }}
                    className="w-full text-left p-3 rounded-xl bg-[#0d121c] hover:bg-slate-800/70 border border-slate-800/90 hover:border-indigo-500/40 transition cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                          item.deepAnalysis
                            ? 'bg-indigo-500/20 text-indigo-300'
                            : 'bg-sky-500/15 text-sky-300'
                        }`}
                      >
                        {item.deepAnalysis ? 'AI 深度' : 'AI 初判'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 text-xs font-mono font-semibold ${
                          isUp ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {isUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {isUp ? '+' : ''}
                        {item.changePct.toFixed(2)}%
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-100 line-clamp-2">{item.title}</div>
                    {topFactor && (
                      <div className="text-[11px] text-slate-400 truncate">
                        主因 [{topFactor.priority}]: {topFactor.title}
                      </div>
                    )}
                    <div className="text-[10px] text-slate-500 font-mono flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatTimestamp(item.startTime)} ~ {formatTimestamp(item.endTime)}
                    </div>
                  </button>
                );
              })
            )
          ) : notes.length === 0 ? (
            <div className="text-center py-12 text-xs text-slate-500 space-y-1">
              <p>还没有思考笔记</p>
              <p className="text-slate-600">点击顶部「打点记笔记」后，轻触图表任意 K 线即可添加</p>
            </div>
          ) : (
            notes.map((note) => (
              <button
                key={note.id}
                onClick={() => {
                  onSelectNote(note);
                  onClose();
                }}
                className="w-full text-left p-3 rounded-xl bg-[#0d121c] hover:bg-slate-800/70 border border-slate-800/90 hover:border-amber-500/40 transition cursor-pointer space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-amber-200 truncate">{note.title}</span>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    @{note.anchorPrice.toFixed(2)}
                  </span>
                </div>
                {note.content && (
                  <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">{note.content}</p>
                )}
                <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono">
                  <span>{formatTimestamp(note.anchorTime)}</span>
                  {note.tags?.length > 0 && (
                    <span className="truncate max-w-[160px] text-amber-400/70">
                      #{note.tags.join(' #')}
                    </span>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
