import { useState } from 'react';
import { X, Smartphone, Cpu, Check, Copy, Save, RefreshCw } from 'lucide-react';
import type { NetworkInfo, SettingsState } from '../types';

interface SettingsModalProps {
  settings: SettingsState;
  networkInfo: NetworkInfo | null;
  onClose: () => void;
  onSave: (payload: {
    aiProvider: string;
    aiApiKey?: string;
    aiModel: string;
    aiBaseUrl: string;
  }) => Promise<void>;
  onRescanAuto: () => Promise<void>;
}

export default function SettingsModal({
  settings,
  networkInfo,
  onClose,
  onSave,
  onRescanAuto,
}: SettingsModalProps) {
  const [aiProvider, setAiProvider] = useState(settings.aiProvider || '');
  const [aiApiKey, setAiApiKey] = useState('');
  const [aiModel, setAiModel] = useState(settings.aiModel || '');
  const [aiBaseUrl, setAiBaseUrl] = useState(settings.aiBaseUrl || '');
  const [saving, setSaving] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        aiProvider,
        aiApiKey: aiApiKey.trim() ? aiApiKey.trim() : '__UNCHANGED__',
        aiModel: aiModel.trim(),
        aiBaseUrl: aiBaseUrl.trim(),
      });
      setSavedMsg(true);
      setTimeout(() => setSavedMsg(false), 2000);
    } finally {
      setSaving(false);
    }
  }

  function copyText(text: string) {
    navigator.clipboard?.writeText(text);
    setCopiedUrl(text);
    setTimeout(() => setCopiedUrl(null), 1800);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[90vh] flex flex-col bg-[#121826] border border-slate-700/80 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-800 bg-[#151c2c] flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-100">AI 引擎与多端同步设置</h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-5 overflow-y-auto">
          {/* Multi-device sync section */}
          <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
              <Smartphone className="w-4 h-4" />
              <span>手机 & 电脑多端数据同步</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              所有行情缓存、AI 分析报告与个人笔记均保存在服务端 SQLite 数据库中。手机与电脑连接同一 Wi-Fi 后，直接在手机浏览器打开下方地址即可同步查看和编辑同一份数据：
            </p>
            <div className="space-y-1.5 pt-1">
              {(networkInfo?.lanUrls?.length ? networkInfo.lanUrls : [window.location.origin]).map((url) => (
                <div
                  key={url}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#0b0e14] border border-slate-800 font-mono text-xs text-slate-200"
                >
                  <span className="truncate">{url}</span>
                  <button
                    type="button"
                    onClick={() => copyText(url)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-sky-300 cursor-pointer shrink-0"
                  >
                    {copiedUrl === url ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedUrl === url ? '已复制' : '复制'}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* AI Model Config */}
          <form onSubmit={handleSave} className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
                <Cpu className="w-4 h-4" />
                <span>实时大模型 API（可选）</span>
              </div>
              <span className="text-[11px] text-slate-400">
                {settings.hasApiKey ? '✅ 已配置 API Key' : '当前使用内置量化+宏观引擎'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              不填 API Key 也能直接使用内置的 USD/JPY 历史财经政治事件库与量化归因引擎。填入 Gemini 或 OpenAI 兼容 API Key 后，区间深度分析将自动升级为实时大模型推理。
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">AI 提供商</label>
                <select
                  value={aiProvider}
                  onChange={(e) => setAiProvider(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                >
                  <option value="">内置引擎（免费免配置）</option>
                  <option value="gemini">Google Gemini API</option>
                  <option value="openai">OpenAI / 兼容接口 (DeepSeek等)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">模型名称（可选）</label>
                <input
                  type="text"
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  placeholder={aiProvider === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini'}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {aiProvider === 'openai' && (
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">API Base URL（可选）</label>
                <input
                  type="text"
                  value={aiBaseUrl}
                  onChange={(e) => setAiBaseUrl(e.target.value)}
                  placeholder="https://api.openai.com/v1"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
            )}

            {aiProvider && (
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  API Key {settings.hasApiKey ? '（留空保持现有密钥不变）' : ''}
                </label>
                <input
                  type="password"
                  value={aiApiKey}
                  onChange={(e) => setAiApiKey(e.target.value)}
                  placeholder="输入你的 API Key"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
                />
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                disabled={rescanning}
                onClick={async () => {
                  setRescanning(true);
                  try {
                    await onRescanAuto();
                  } finally {
                    setRescanning(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rescanning ? 'animate-spin' : ''}`} />
                <span>重扫当前周期大行情</span>
              </button>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savedMsg ? '已保存' : saving ? '保存中...' : '保存配置'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
