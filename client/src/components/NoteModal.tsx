import { useState } from 'react';
import { X, StickyNote, Trash2, Save, Clock, Tag } from 'lucide-react';
import type { NoteItem, NoteSentiment, Timeframe } from '../types';
import { formatTimestamp } from '../utils/indicators';

interface NoteModalProps {
  existingNote: NoteItem | null;
  anchorTime: number;
  anchorPrice: number;
  timeframe: Timeframe;
  defaultTitle?: string;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    timeframe: Timeframe;
    anchorTime: number;
    anchorPrice: number;
    title: string;
    content: string;
    sentiment: NoteSentiment;
    tags: string[];
  }) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

const SENTIMENTS: { id: NoteSentiment; label: string; style: string }[] = [
  { id: 'review', label: '复盘思考', style: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  { id: 'bullish', label: '看涨 USD/JPY', style: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
  { id: 'bearish', label: '看跌 USD/JPY', style: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
  { id: 'neutral', label: '观望/备忘', style: 'bg-slate-700/60 text-slate-300 border-slate-600/50' },
];

export default function NoteModal({
  existingNote,
  anchorTime,
  anchorPrice,
  timeframe,
  defaultTitle,
  onClose,
  onSave,
  onDelete,
}: NoteModalProps) {
  const [title, setTitle] = useState(existingNote?.title || defaultTitle || '');
  const [content, setContent] = useState(existingNote?.content || '');
  const [sentiment, setSentiment] = useState<NoteSentiment>(existingNote?.sentiment || 'review');
  const [tagsInput, setTagsInput] = useState((existingNote?.tags || []).join(', '));
  const [saving, setSaving] = useState(false);

  const showTime = timeframe === '15m' || timeframe === '1h' || timeframe === '4h';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const tags = tagsInput
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      await onSave({
        id: existingNote?.id,
        timeframe,
        anchorTime,
        anchorPrice,
        title: title.trim() || `USD/JPY @ ${anchorPrice.toFixed(2)} 复盘笔记`,
        content: content.trim(),
        sentiment,
        tags,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-lg bg-[#121826] border border-amber-500/35 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 bg-[#171e2f] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300">
              <StickyNote className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100">
                {existingNote ? '查看 / 编辑思考笔记' : '新增图表锚点笔记'}
              </h2>
              <div className="text-[11px] text-slate-400 font-mono flex items-center gap-2">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {formatTimestamp(anchorTime, showTime)}
                </span>
                <span>·</span>
                <span className="text-amber-300">点位 {anchorPrice.toFixed(3)}</span>
              </div>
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

        {/* Form Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto">
          <div>
            <label className="block text-xs text-slate-400 mb-1">笔记标题</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：160 关口日本央行干预后的结构反思"
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              autoFocus
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">观点标签</label>
            <div className="flex items-center gap-1.5 flex-wrap">
              {SENTIMENTS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSentiment(s.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition cursor-pointer ${
                    sentiment === s.id
                      ? s.style
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">详细思考与复盘记录（电脑与手机自动同步）</label>
            <textarea
              rows={6}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="记录当时的宏观逻辑、关键支撑阻力、情绪判断或交易复盘..."
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500 resize-y leading-relaxed"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
              <Tag className="w-3 h-3" />
              自定义标签（逗号或空格分隔）
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="如：BOJ, 外汇干预, 美日利差, 情绪反转"
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-800 bg-[#171e2f] flex items-center justify-between">
          {existingNote && onDelete ? (
            <button
              type="button"
              onClick={async () => {
                await onDelete(existingNote.id);
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-rose-400 hover:bg-rose-500/15 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>删除笔记</span>
            </button>
          ) : (
            <span className="text-[11px] text-slate-500">将在图表对应位置生成小记号</span>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? '保存中...' : '保存并同步'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
