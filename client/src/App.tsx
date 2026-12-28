import { useEffect, useState, useCallback } from 'react';
import { Loader2, AlertTriangle, Wifi, Cloud } from 'lucide-react';
import { api } from './api';
import { consumeSyncHashOnBoot, getCloudSyncConfig } from './utils/cloudSync';
import type {
  AnalysisItem,
  Candle,
  DmmTradeItem,
  DrawingItem,
  HighlightedTradeTarget,
  IndicatorConfig,
  MacroNewsEvent,
  MarkVisibility,
  MarketResponse,
  NetworkInfo,
  NoteItem,
  NoteSentiment,
  SettingsState,
  Timeframe,
  TradeReviewRecord,
} from './types';
import HeaderBar from './components/HeaderBar';
import ChartWorkspace from './components/ChartWorkspace';
import EventModal from './components/EventModal';
import NoteModal from './components/NoteModal';
import NewsModal from './components/NewsModal';
import RangeAnalysisModal from './components/RangeAnalysisModal';
import EventsDrawer from './components/EventsDrawer';
import SettingsModal from './components/SettingsModal';
import DmmTradeModal from './components/DmmTradeModal';
import GeminiTradeReviewModal from './components/GeminiTradeReviewModal';

export default function App() {
  const [timeframe, setTimeframe] = useState<Timeframe>('1d');
  const [market, setMarket] = useState<MarketResponse | null>(null);
  const [analyses, setAnalyses] = useState<AnalysisItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [drawings, setDrawings] = useState<DrawingItem[]>([]);
  const [dmmTrades, setDmmTrades] = useState<DmmTradeItem[]>([]);
  const [dmmModalOpen, setDmmModalOpen] = useState(false);
  const [dmmInitialRange, setDmmInitialRange] = useState<{ startDate: string; endDate: string } | null>(null);
  const [tradeReviews, setTradeReviews] = useState<TradeReviewRecord[]>(() => api.getTradeReviews());
  const [geminiReviewRange, setGeminiReviewRange] = useState<{ startDate: string; endDate: string } | null>(null);
  const [geminiReviewOpen, setGeminiReviewOpen] = useState(false);
  const [geminiReviewCollapsed, setGeminiReviewCollapsed] = useState(false);
  const [highlightedTrade, setHighlightedTrade] = useState<HighlightedTradeTarget | null>(null);
  const [newsEvents, setNewsEvents] = useState<MacroNewsEvent[]>([]);
  const [markVisibility, setMarkVisibility] = useState<MarkVisibility>({
    intervention: true,
    verbal: false,
    fedRate: false,
    bojRate: false,
    news: false,
    aiMoves: false,
    notes: false,
    dmmTrades: true,
  });
  const [selectedNews, setSelectedNews] = useState<{ event: MacroNewsEvent; candle: Candle | null } | null>(null);
  const [settings, setSettings] = useState<SettingsState>({
    aiProvider: '',
    aiModel: '',
    aiBaseUrl: '',
    hasApiKey: false,
  });
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);

  const [indicators, setIndicators] = useState<IndicatorConfig>({
    ma: false,
    ema: false,
    boll: false,
    macd: false,
    rsi: false,
    atr: false,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [interactionMode, setInteractionMode] = useState<'normal' | 'note' | 'range'>('normal');
  const [rangeStartTime, setRangeStartTime] = useState<number | null>(null);
  const [pendingRange, setPendingRange] = useState<{ start: number; end: number } | null>(null);

  const [selectedAnalysis, setSelectedAnalysis] = useState<AnalysisItem | null>(null);
  const [noteModalState, setNoteModalState] = useState<{
    existingNote: NoteItem | null;
    anchorTime: number;
    anchorPrice: number;
    defaultTitle?: string;
  } | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [focusTime, setFocusTime] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [cloudConnected, setCloudConnected] = useState<boolean>(() => Boolean(getCloudSyncConfig()));

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2800);
  }, []);

  const loadTimeframeData = useCallback(
    async (tf: Timeframe, forceRefresh = false, notifyReason?: 'manual' | 'auto') => {
      setLoading(true);
      setError(null);
      try {
        const m = await api.getMarket(tf, forceRefresh);
        setMarket(m);
        const [aRes, nRes] = await Promise.all([api.getAnalyses(tf), api.getNotes()]);
        setAnalyses(aRes.items);
        setNotes(nRes.items);
        if (notifyReason && m.lastPrice) {
          const timeStr = new Date(m.updatedAt).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
          showToast(
            `${notifyReason === 'manual' ? '已手动更新' : '每小时自动更新'}最新汇率：${m.lastPrice.toFixed(3)} (${timeStr})`
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载数据失败');
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    loadTimeframeData(timeframe, false);
  }, [timeframe, loadTimeframeData]);

  // Automatic 1-hour live exchange rate refresh
  useEffect(() => {
    const ONE_HOUR_MS = 60 * 60 * 1000;
    const hourlyTimer = setInterval(() => {
      loadTimeframeData(timeframe, true, 'auto');
    }, ONE_HOUR_MS);
    return () => clearInterval(hourlyTimer);
  }, [timeframe, loadTimeframeData]);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(() => {});
    api.getNetworkInfo().then(setNetworkInfo).catch(() => {});
    api.getNews().then((res) => setNewsEvents(res.items)).catch(() => {});

    // Handle `#sync=...` one-click mobile/iPad cloud sync link on boot
    const linkedFromHash = consumeSyncHashOnBoot();
    if (linkedFromHash || getCloudSyncConfig()) {
      setCloudConnected(true);
      api
        .syncFromCloud()
        .then((pulled) => {
          if (pulled) {
            setDmmTrades(pulled.trades);
            setNotes(pulled.notes);
            setDrawings(pulled.drawings);
            if (pulled.tradeReviews) setTradeReviews(pulled.tradeReviews);
            if (linkedFromHash) {
              showToast(`✅ 已绑定云同步，已拉取 ${pulled.trades.length} 笔 DMM 履历`);
            }
          }
        })
        .catch(() => {
          api.getDrawings().then((res) => setDrawings(res.items)).catch(() => {});
          api.getTrades().then((res) => setDmmTrades(res.items)).catch(() => {});
        });
    } else {
      api.getDrawings().then((res) => setDrawings(res.items)).catch(() => {});
      api.getTrades().then((res) => setDmmTrades(res.items)).catch(() => {});
    }
  }, [showToast]);

  // Periodic background sync (every 25s) so PC, phone & iPad stay in sync automatically
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        if (getCloudSyncConfig()) {
          const pulled = await api.syncFromCloud();
          if (pulled) {
            setDmmTrades(pulled.trades);
            setNotes(pulled.notes);
            setDrawings(pulled.drawings);
            if (pulled.tradeReviews) setTradeReviews(pulled.tradeReviews);
          }
          return;
        }
        const [aRes, nRes, dRes, tRes] = await Promise.all([
          api.getAnalyses(timeframe),
          api.getNotes(),
          api.getDrawings(),
          api.getTrades(),
        ]);
        setAnalyses(aRes.items);
        setNotes(nRes.items);
        setDrawings(dRes.items);
        setDmmTrades(tRes.items);
      } catch {
        // Ignore transient poll errors
      }
    }, 25000);
    return () => clearInterval(timer);
  }, [timeframe]);

  function handleSetMode(mode: 'normal' | 'note' | 'range') {
    setInteractionMode(mode);
    setRangeStartTime(null);
  }

  function handleCandleClick(candle: Candle) {
    if (interactionMode === 'note') {
      setNoteModalState({
        existingNote: null,
        anchorTime: candle.time,
        anchorPrice: candle.close,
      });
      setInteractionMode('normal');
      return;
    }

    if (interactionMode === 'range') {
      if (rangeStartTime === null) {
        setRangeStartTime(candle.time);
      } else {
        setPendingRange({ start: rangeStartTime, end: candle.time });
        setRangeStartTime(null);
        setInteractionMode('normal');
      }
    }
  }

  async function handleSaveNote(payload: {
    id?: string;
    timeframe: Timeframe;
    anchorTime: number;
    anchorPrice: number;
    title: string;
    content: string;
    sentiment: NoteSentiment;
    tags: string[];
  }) {
    if (payload.id) {
      await api.updateNote(payload.id, payload);
      showToast('笔记已更新并同步');
    } else {
      await api.createNote(payload);
      showToast('已在图表打上笔记记号并同步');
    }
    const nRes = await api.getNotes();
    setNotes(nRes.items);
  }

  async function handleDeleteNote(id: string) {
    await api.deleteNote(id);
    const nRes = await api.getNotes();
    setNotes(nRes.items);
    showToast('笔记已删除');
  }

  async function handleDeepAnalyzeExisting(analysis: AnalysisItem, userPrompt: string) {
    const res = await api.runDeepAnalysis({
      timeframe,
      startTime: analysis.startTime,
      endTime: analysis.endTime,
      userPrompt,
      existingId: analysis.id,
    });
    const aRes = await api.getAnalyses(timeframe);
    setAnalyses(aRes.items);
    setSelectedAnalysis(res.item);
    showToast('AI 深度归因已生成并同步');
  }

  async function handleRangeDeepSubmit(userPrompt: string) {
    if (!pendingRange) return;
    const res = await api.runDeepAnalysis({
      timeframe,
      startTime: pendingRange.start,
      endTime: pendingRange.end,
      userPrompt,
    });
    const aRes = await api.getAnalyses(timeframe);
    setAnalyses(aRes.items);
    setSelectedAnalysis(res.item);
    showToast('区间深度分析已完成并固定在图表上');
  }

  async function handleDeleteAnalysis(id: string) {
    await api.deleteAnalysis(id);
    const aRes = await api.getAnalyses(timeframe);
    setAnalyses(aRes.items);
    showToast('已删除自定义分析');
  }

  function handleCreateNoteAtEvent(analysis: AnalysisItem) {
    setSelectedAnalysis(null);
    setNoteModalState({
      existingNote: null,
      anchorTime: analysis.anchorTime,
      anchorPrice: analysis.priceEnd,
      defaultTitle: `复盘：${analysis.title.slice(0, 28)}`,
    });
  }

  async function handleAnalyzeAroundNews(event: MacroNewsEvent) {
    const startTime = event.timestamp - 3 * 86400;
    const endTime = event.timestamp + 7 * 86400;
    const res = await api.runDeepAnalysis({
      timeframe,
      startTime,
      endTime,
      userPrompt: `请结合「${event.date} ${event.title}」这一重大${event.category}事件，深度剖析前后一段时期的 USD/JPY 走势与影响因子优先级。`,
    });
    const aRes = await api.getAnalyses(timeframe);
    setAnalyses(aRes.items);
    setSelectedNews(null);
    setSelectedAnalysis(res.item);
    showToast('已生成该新闻事件前后走势的 AI 深度剖析');
  }

  function handleCreateNoteAtNews(event: MacroNewsEvent, price: number) {
    setSelectedNews(null);
    setNoteModalState({
      existingNote: null,
      anchorTime: event.timestamp,
      anchorPrice: price,
      defaultTitle: `${event.date} ${event.title.slice(0, 24)}`,
    });
  }

  async function handleCreateDrawing(payload: {
    tool: DrawingItem['tool'];
    color: string;
    p1Time: number;
    p1Price: number;
    p2Time?: number | null;
    p2Price?: number | null;
  }) {
    const res = await api.createDrawing({ timeframe, ...payload });
    setDrawings((prev) => [...prev, res.item]);
    showToast('画线已保存并同步');
  }

  async function handleDeleteDrawing(id: string) {
    await api.deleteDrawing(id);
    setDrawings((prev) => prev.filter((d) => d.id !== id));
    showToast('已删除该画线');
  }

  async function handleClearDrawings() {
    await api.clearDrawings();
    setDrawings([]);
    showToast('已清空全部画线');
  }

  async function handleImportTrades(items: DmmTradeItem[]) {
    const res = await api.importTrades(items);
    setDmmTrades(res.items);
    setMarkVisibility((prev) => ({ ...prev, dmmTrades: true }));
    showToast(`已导入 ${res.importedCount} 笔 DMM 实盘履历并标在图表上`);
  }

  async function handleDeleteTrade(id: string) {
    await api.deleteTrade(id);
    setDmmTrades((prev) => prev.filter((t) => t.id !== id));
    showToast('已删除该条交易记录');
  }

  async function handleClearTrades() {
    await api.clearTrades();
    setDmmTrades([]);
    showToast('已清空全部 DMM 实盘履历');
  }

  return (
    <div className="h-dvh w-screen flex flex-col bg-[#0b0e14] text-slate-100 overflow-hidden">
      <HeaderBar
        market={market}
        timeframe={timeframe}
        onTimeframeChange={(tf) => {
          setTimeframe(tf);
          setRangeStartTime(null);
        }}
        indicators={indicators}
        onToggleIndicator={(key) => setIndicators((prev) => ({ ...prev, [key]: !prev[key] }))}
        interactionMode={interactionMode}
        onSetInteractionMode={handleSetMode}
        rangeStartTime={rangeStartTime}
        loading={loading}
        onRefresh={() => loadTimeframeData(timeframe, true, 'manual')}
        onOpenDrawer={() => setDrawerOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenDmmUpload={() => {
          setDmmInitialRange(null);
          setDmmModalOpen(true);
        }}
        eventsCount={analyses.length}
        notesCount={notes.length}
        dmmTradesCount={dmmTrades.length}
      />

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-h-0 relative">
        {error && (
          <div className="m-4 p-4 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading && !market ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-400">
            <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
            <p className="text-xs">正在加载免费 USD/JPY 历史行情与 AI 初判归因...</p>
          </div>
        ) : (
          <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
            <ChartWorkspace
              candles={market?.candles || []}
              timeframe={timeframe}
              indicators={indicators}
              analyses={analyses}
              notes={notes}
              drawings={drawings}
              dmmTrades={dmmTrades}
              newsEvents={newsEvents}
              markVisibility={markVisibility}
              onChangeMarkVisibility={setMarkVisibility}
              onOpenDmmModal={(range) => {
                setDmmInitialRange(range || null);
                setDmmModalOpen(true);
              }}
              onOpenGeminiTradeReview={(range) => {
                setGeminiReviewRange(range);
                setGeminiReviewOpen(true);
                setGeminiReviewCollapsed(false);
              }}
              onCreateDrawing={handleCreateDrawing}
              onDeleteDrawing={handleDeleteDrawing}
              onClearDrawings={handleClearDrawings}
              interactionMode={interactionMode}
              rangeStartTime={rangeStartTime}
              focusTime={focusTime}
              highlightedTrade={highlightedTrade}
              onClearHighlightedTrade={() => setHighlightedTrade(null)}
              onCandleClick={handleCandleClick}
              onSelectAnalysis={(item) => setSelectedAnalysis(item)}
              onSelectNote={(note) =>
                setNoteModalState({
                  existingNote: note,
                  anchorTime: note.anchorTime,
                  anchorPrice: note.anchorPrice,
                })
              }
              onSelectNews={(event, candle) => setSelectedNews({ event, candle })}
            />

            {geminiReviewOpen && (
              <GeminiTradeReviewModal
                trades={dmmTrades}
                candles={market?.candles || []}
                newsEvents={newsEvents}
                initialRange={geminiReviewRange}
                savedReviews={tradeReviews}
                collapsed={geminiReviewCollapsed}
                onToggleCollapse={() => setGeminiReviewCollapsed((v) => !v)}
                onClose={() => {
                  setGeminiReviewOpen(false);
                  setHighlightedTrade(null);
                }}
                onSaveReview={async (record) => {
                  const updated = await api.saveTradeReview(record);
                  setTradeReviews(updated);
                  showToast('Gemini 复盘报告已保存并同步');
                }}
                onDeleteReview={async (id) => {
                  const updated = await api.deleteTradeReview(id);
                  setTradeReviews(updated);
                  showToast('已删除该复盘报告');
                }}
                onFocusTrade={(target) => {
                  setMarkVisibility((prev) => ({ ...prev, dmmTrades: true }));
                  setHighlightedTrade({ ...target });
                }}
              />
            )}
          </div>
        )}

        {/* Bottom Status Strip */}
        <footer className="px-3 py-1 border-t border-slate-800/80 bg-[#0f141e] text-[10px] text-slate-500 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 truncate">
            <span className="truncate">{market?.source || 'Yahoo Finance (JPY=X)'}</span>
            <span className="hidden sm:inline">·</span>
            <span className="hidden sm:inline text-slate-400">
              图表右上角可自由开关：汇市干预 · 口头警告/RateCheck · 美/日加息降息 · 重大新闻 · AI归因 · 笔记
            </span>
          </div>
          <button
            onClick={() => setSettingsOpen(true)}
            className={`flex items-center gap-1.5 shrink-0 cursor-pointer hover:underline ${
              cloudConnected ? 'text-emerald-400' : 'text-amber-300'
            }`}
            title="点击配置或查看跨设备云同步状态"
          >
            {cloudConnected ? <Cloud className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
            <span>{cloudConnected ? '☁️ 跨端云同步已开启' : '开启电脑↔手机云同步'}</span>
          </button>
        </footer>
      </main>

      {/* Modals & Drawer */}
      {selectedAnalysis && (
        <EventModal
          analysis={selectedAnalysis}
          onClose={() => setSelectedAnalysis(null)}
          onDeepAnalyze={handleDeepAnalyzeExisting}
          onCreateNoteAtEvent={handleCreateNoteAtEvent}
          onDelete={handleDeleteAnalysis}
        />
      )}

      {noteModalState && (
        <NoteModal
          existingNote={noteModalState.existingNote}
          anchorTime={noteModalState.anchorTime}
          anchorPrice={noteModalState.anchorPrice}
          timeframe={timeframe}
          defaultTitle={noteModalState.defaultTitle}
          onClose={() => setNoteModalState(null)}
          onSave={handleSaveNote}
          onDelete={handleDeleteNote}
        />
      )}

      {pendingRange && (
        <RangeAnalysisModal
          startTime={pendingRange.start}
          endTime={pendingRange.end}
          timeframe={timeframe}
          onClose={() => setPendingRange(null)}
          onSubmit={handleRangeDeepSubmit}
        />
      )}

      {selectedNews && (
        <NewsModal
          event={selectedNews.event}
          candle={selectedNews.candle}
          onClose={() => setSelectedNews(null)}
          onAnalyzeAroundEvent={handleAnalyzeAroundNews}
          onCreateNoteAtNews={handleCreateNoteAtNews}
        />
      )}

      <EventsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        analyses={analyses}
        notes={notes}
        newsEvents={newsEvents}
        onSelectAnalysis={(item) => {
          setFocusTime(item.anchorTime);
          setSelectedAnalysis(item);
        }}
        onSelectNote={(note) => {
          setFocusTime(note.anchorTime);
          setNoteModalState({
            existingNote: note,
            anchorTime: note.anchorTime,
            anchorPrice: note.anchorPrice,
          });
        }}
        onSelectNews={(evt) => {
          setFocusTime(evt.timestamp);
          const candles = market?.candles || [];
          const matched =
            candles.reduce<Candle | null>((best, c) => {
              if (!best) return c;
              return Math.abs(c.time - evt.timestamp) < Math.abs(best.time - evt.timestamp) ? c : best;
            }, null);
          setSelectedNews({ event: evt, candle: matched });
        }}
      />

      {dmmModalOpen && (
        <DmmTradeModal
          trades={dmmTrades}
          chartRange={dmmInitialRange}
          initialDateRange={dmmInitialRange}
          onClose={() => setDmmModalOpen(false)}
          onImport={handleImportTrades}
          onDeleteOne={handleDeleteTrade}
          onClearAll={handleClearTrades}
          onJumpToTrade={(trade) => {
            setFocusTime(trade.timestamp);
            setMarkVisibility((prev) => ({ ...prev, dmmTrades: true }));
          }}
          onOpenGeminiReview={(range) => {
            setGeminiReviewRange(range);
            setGeminiReviewOpen(true);
            setGeminiReviewCollapsed(false);
          }}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          networkInfo={networkInfo}
          onClose={() => setSettingsOpen(false)}
          onSave={async (payload) => {
            const updated = await api.saveSettings(payload);
            setSettings(updated);
            showToast('AI 配置已保存');
          }}
          onRescanAuto={async () => {
            const res = await api.rescanAutoAnalyses(timeframe);
            setAnalyses(res.items);
            showToast('已重新扫描当前周期大行情');
          }}
          onConnectCloud={async (token) => {
            const { pulled } = await api.connectCloud(token);
            setCloudConnected(true);
            if (pulled) {
              setDmmTrades(pulled.trades);
              setNotes(pulled.notes);
              setDrawings(pulled.drawings);
              if (pulled.tradeReviews) setTradeReviews(pulled.tradeReviews);
              showToast(`云同步已连接，拉取 ${pulled.trades.length} 笔 DMM 履历`);
            } else {
              showToast('云同步已连接并已上传本地数据');
            }
          }}
          onSyncCloudNow={async () => {
            await api.pushToCloud();
            const pulled = await api.syncFromCloud();
            if (pulled) {
              setDmmTrades(pulled.trades);
              setNotes(pulled.notes);
              setDrawings(pulled.drawings);
              if (pulled.tradeReviews) setTradeReviews(pulled.tradeReviews);
            }
            showToast('云端数据已同步');
          }}
          onDisconnectCloud={() => {
            setCloudConnected(false);
            showToast('已断开云同步');
          }}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-10 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-slate-800/95 border border-slate-700 text-xs text-slate-100 shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
