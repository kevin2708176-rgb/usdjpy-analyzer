import { useEffect, useRef, useState, useCallback } from 'react';
import {
  createChart,
  ColorType,
  CrosshairMode,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
  type LogicalRange,
} from 'lightweight-charts';
import {
  Sparkles,
  StickyNote,
  Newspaper,
  Landmark,
  ShieldAlert,
  Megaphone,
  Radio,
  SlidersHorizontal,
  Check,
  TrendingUp,
  TrendingDown,
  CalendarRange,
  ZoomIn,
  Pencil,
  Minus,
  Square,
  Trash2,
  Undo2,
  X,
  BarChart3,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  AnalysisItem,
  Candle,
  DmmTradeItem,
  DrawingItem,
  DrawingTool,
  HighlightedTradeTarget,
  IndicatorConfig,
  MacroNewsEvent,
  MarkVisibility,
  NoteItem,
  Timeframe,
} from '../types';
import { computeDmmStats, formatRatio, formatYen } from '../utils/dmmStats';
import {
  calcATR,
  calcBollinger,
  calcEMA,
  calcMACD,
  calcRSI,
  calcSMA,
  formatTimestamp,
} from '../utils/indicators';

interface ChartWorkspaceProps {
  candles: Candle[];
  timeframe: Timeframe;
  indicators: IndicatorConfig;
  analyses: AnalysisItem[];
  notes: NoteItem[];
  drawings: DrawingItem[];
  dmmTrades: DmmTradeItem[];
  newsEvents: MacroNewsEvent[];
  markVisibility: MarkVisibility;
  onChangeMarkVisibility: (next: MarkVisibility) => void;
  onOpenDmmModal: (range?: { startDate: string; endDate: string }) => void;
  onOpenGeminiTradeReview: (range: { startDate: string; endDate: string }) => void;
  onCreateDrawing: (payload: {
    tool: DrawingItem['tool'];
    color: string;
    p1Time: number;
    p1Price: number;
    p2Time?: number | null;
    p2Price?: number | null;
  }) => Promise<void>;
  onDeleteDrawing: (id: string) => Promise<void>;
  onClearDrawings: () => Promise<void>;
  interactionMode: 'normal' | 'note' | 'range';
  rangeStartTime: number | null;
  focusTime: number | null;
  highlightedTrade: HighlightedTradeTarget | null;
  onClearHighlightedTrade: () => void;
  onCandleClick: (candle: Candle) => void;
  onSelectAnalysis: (item: AnalysisItem) => void;
  onSelectNote: (note: NoteItem) => void;
  onSelectNews: (event: MacroNewsEvent, candle: Candle) => void;
}

type MarkKind = 'intervention' | 'verbal' | 'fedRate' | 'bojRate' | 'news' | 'aiMove' | 'note';

interface UnifiedPin {
  id: string;
  kind: MarkKind;
  x: number;
  badgeY: number; // center-ish Y of the badge in top/bottom clear lane
  targetY: number; // exact candle high/low Y that this mark points to
  placement: 'top' | 'bottom';
  accentHex: string;
  compact: boolean;
  label: string;
  compactChar: string;
  badgeCls: string;
  compactCls: string;
  candle: Candle;
  dateStr: string;
  categoryLabel: string;
  title: string;
  previewText: string;
  isRateCheck?: boolean;
  isBuyJpy?: boolean;
  isHike?: boolean;
  analysis?: AnalysisItem;
  note?: NoteItem;
  newsEvent?: MacroNewsEvent;
}

function findNearestCandle(candles: Candle[], targetTime: number): Candle | null {
  if (candles.length === 0) return null;
  if (targetTime < candles[0].time || targetTime > candles[candles.length - 1].time + 86400 * 7) {
    return null;
  }
  let lo = 0;
  let hi = candles.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (candles[mid].time < targetTime) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(candles[lo - 1].time - targetTime) < Math.abs(candles[lo].time - targetTime)) {
    return candles[lo - 1];
  }
  return candles[lo];
}

export default function ChartWorkspace({
  candles,
  timeframe,
  indicators,
  analyses,
  notes,
  drawings,
  dmmTrades,
  newsEvents,
  markVisibility,
  onChangeMarkVisibility,
  onOpenDmmModal,
  onOpenGeminiTradeReview,
  onCreateDrawing,
  onDeleteDrawing,
  onClearDrawings,
  interactionMode,
  rangeStartTime,
  focusTime,
  highlightedTrade,
  onClearHighlightedTrade,
  onCandleClick,
  onSelectAnalysis,
  onSelectNote,
  onSelectNews,
}: ChartWorkspaceProps) {
  const mainContainerRef = useRef<HTMLDivElement | null>(null);
  const macdContainerRef = useRef<HTMLDivElement | null>(null);
  const rsiContainerRef = useRef<HTMLDivElement | null>(null);
  const atrContainerRef = useRef<HTMLDivElement | null>(null);

  const mainChartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const subChartsRef = useRef<IChartApi[]>([]);

  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);
  const [pins, setPins] = useState<UnifiedPin[]>([]);
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);
  const [tradeClusters, setTradeClusters] = useState<
    { key: string; x: number; y: number; trades: DmmTradeItem[] }[]
  >([]);
  const [hoveredTradeCluster, setHoveredTradeCluster] = useState<{
    x: number;
    y: number;
    trades: DmmTradeItem[];
  } | null>(null);
  const [visibleTimeBounds, setVisibleTimeBounds] = useState<{
    startSec: number;
    endSec: number;
    startDate: string;
    endDate: string;
  } | null>(null);
  const [statsBarMode, setStatsBarMode] = useState<'collapsed' | 'compact' | 'expanded'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 'collapsed' : 'compact'
  );
  const [chartSize, setChartSize] = useState<{ w: number; h: number }>({ w: 800, h: 500 });
  const [rangeStartX, setRangeStartX] = useState<number | null>(null);
  const [activePopover, setActivePopover] = useState<null | 'range' | 'zoom' | 'filter' | 'draw'>(null);
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [startDateInput, setStartDateInput] = useState<string>('2024-01-01');
  const [endDateInput, setEndDateInput] = useState<string>('2026-12-28');
  const [rangeError, setRangeError] = useState<string | null>(null);

  // Drawing tools state
  const [drawingTool, setDrawingTool] = useState<DrawingTool>('none');
  const [drawColor, setDrawColor] = useState<string>('#38bdf8');
  const [draftP1, setDraftP1] = useState<{ time: number; price: number } | null>(null);
  const [cursorPt, setCursorPt] = useState<{ x: number; y: number; time: number; price: number } | null>(null);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [coordVersion, setCoordVersion] = useState<number>(0);

  const candlesRef = useRef(candles);
  candlesRef.current = candles;
  const analysesRef = useRef(analyses);
  analysesRef.current = analyses;
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const newsEventsRef = useRef(newsEvents);
  newsEventsRef.current = newsEvents;
  const dmmTradesRef = useRef(dmmTrades);
  dmmTradesRef.current = dmmTrades;
  const markVisRef = useRef(markVisibility);
  markVisRef.current = markVisibility;
  const rangeStartRef = useRef(rangeStartTime);
  rangeStartRef.current = rangeStartTime;
  const onCandleClickRef = useRef(onCandleClick);
  onCandleClickRef.current = onCandleClick;
  const drawingToolRef = useRef(drawingTool);
  drawingToolRef.current = drawingTool;
  const drawColorRef = useRef(drawColor);
  drawColorRef.current = drawColor;
  const draftP1Ref = useRef(draftP1);
  draftP1Ref.current = draftP1;
  const onCreateDrawingRef = useRef(onCreateDrawing);
  onCreateDrawingRef.current = onCreateDrawing;

  const updateOverlayPositions = useCallback(() => {
    const chart = mainChartRef.current;
    const series = candleSeriesRef.current;
    const container = mainContainerRef.current;
    const list = candlesRef.current;
    if (!chart || !series || !container || list.length === 0) return;

    const width = container.clientWidth;
    const height = container.clientHeight;
    setChartSize({ w: width, h: height });

    const ts = chart.timeScale();
    const vis = markVisRef.current;
    const showTime = timeframe === '15m' || timeframe === '1h' || timeframe === '4h';
    const maxGap = timeframe === '1mo' ? 86400 * 35 : timeframe === '1wk' ? 86400 * 10 : 86400 * 5;

    // Dedicated candle-free top & bottom annotation lanes (extra top clearance on mobile portrait)
    const isNarrow = width < 640;
    const LANE_TOP_1 = isNarrow ? 66 : 46; // FX Buy-JPY Interventions & Rate Checks / Verbal Warnings
    const LANE_TOP_2 = isNarrow ? 88 : 70; // Fed Hike / BOJ Cut / AI Up Moves / Notes
    const LANE_BOT_1 = Math.max(130, height - 80); // FX Sell-JPY Interventions / Fed Cut / BOJ Hike / AI Down
    const LANE_BOT_2 = Math.max(155, height - 54); // Major Financial & Political News

    type CandidatePin = Omit<UnifiedPin, 'compact'> & { priority: number; minGapPx: number };
    const candidates: CandidatePin[] = [];

    // 1. News / Interventions / Verbal / Fed & BOJ Rate Decisions
    for (const evt of newsEventsRef.current) {
      const group = evt.markGroup || (evt.category.includes('干预') ? 'intervention' : 'news');
      if (group === 'intervention' && !vis.intervention) continue;
      if (group === 'verbal' && !vis.verbal) continue;
      if (group === 'fedRate' && !vis.fedRate) continue;
      if (group === 'bojRate' && !vis.bojRate) continue;
      if (group === 'news' && !vis.news) continue;

      const c = findNearestCandle(list, evt.timestamp);
      if (!c || Math.abs(c.time - evt.timestamp) > maxGap) continue;
      const x = ts.timeToCoordinate(c.time as UTCTimestamp);
      if (x === null || x < 16 || x > width - 68) continue;

      if (group === 'intervention') {
        const isBuyJpy = evt.interventionAction === 'buy_jpy' || evt.bias === 'down';
        const targetY = series.priceToCoordinate(isBuyJpy ? c.high : c.low);
        if (targetY === null) continue;
        candidates.push({
          id: evt.id,
          kind: 'intervention',
          x,
          badgeY: isBuyJpy ? LANE_TOP_1 : LANE_BOT_1,
          targetY,
          placement: isBuyJpy ? 'top' : 'bottom',
          accentHex: isBuyJpy ? '#f43f5e' : '#14b8a6',
          label: `${evt.interventionLabel || (isBuyJpy ? '买日元' : '卖日元')}`,
          compactChar: '干',
          badgeCls: isBuyJpy
            ? 'bg-rose-600/95 text-white border-rose-300 shadow-rose-600/35'
            : 'bg-teal-600/95 text-white border-teal-300 shadow-teal-600/35',
          compactCls: isBuyJpy
            ? 'bg-rose-600 text-white border-rose-200'
            : 'bg-teal-500 text-slate-950 border-teal-200',
          candle: c,
          dateStr: evt.date,
          categoryLabel: evt.category,
          title: evt.title,
          previewText: evt.detail,
          isBuyJpy,
          newsEvent: evt,
          priority: 1000 + (evt.amount100mYen || 0) / 1000,
          minGapPx: 92,
        });
      } else if (group === 'verbal') {
        const isRateCheck = evt.verbalType === 'rate_check';
        const isTop = evt.bias === 'down';
        const targetY = series.priceToCoordinate(isTop ? c.high : c.low);
        if (targetY === null) continue;
        candidates.push({
          id: evt.id,
          kind: 'verbal',
          x,
          badgeY: isTop ? LANE_TOP_1 : LANE_BOT_1,
          targetY,
          placement: isTop ? 'top' : 'bottom',
          accentHex: isRateCheck ? '#f97316' : '#f59e0b',
          label: evt.verbalLabel || (isRateCheck ? 'Rate Check' : '口头警告'),
          compactChar: isRateCheck ? 'R' : '警',
          badgeCls: isRateCheck
            ? 'bg-orange-500 text-white border-orange-200 shadow-orange-500/35'
            : 'bg-amber-500/95 text-slate-950 border-amber-200 shadow-amber-500/30',
          compactCls: isRateCheck
            ? 'bg-orange-500 text-white border-orange-200'
            : 'bg-amber-400 text-slate-950 border-amber-200',
          candle: c,
          dateStr: evt.date,
          categoryLabel: evt.category,
          title: evt.title,
          previewText: evt.detail,
          isRateCheck,
          newsEvent: evt,
          priority: isRateCheck ? 920 : 820,
          minGapPx: 82,
        });
      } else if (group === 'fedRate' || group === 'bojRate') {
        const isFed = group === 'fedRate';
        const isHike = evt.rateAction === 'hike';
        const isTop = (isFed && isHike) || (!isFed && !isHike);
        const targetY = series.priceToCoordinate(isTop ? c.high : c.low);
        if (targetY === null) continue;
        candidates.push({
          id: evt.id,
          kind: isFed ? 'fedRate' : 'bojRate',
          x,
          badgeY: isTop ? LANE_TOP_2 : LANE_BOT_1,
          targetY,
          placement: isTop ? 'top' : 'bottom',
          accentHex: isFed ? (isHike ? '#3b82f6' : '#06b6d4') : isHike ? '#d946ef' : '#8b5cf6',
          label: `${evt.rateLabel || ''}${isHike ? '↑' : '↓'}`,
          compactChar: isFed ? (isHike ? '美+' : '美-') : isHike ? '日+' : '日-',
          badgeCls: isFed
            ? isHike
              ? 'bg-blue-600/95 text-white border-blue-300'
              : 'bg-cyan-600/95 text-white border-cyan-300'
            : isHike
            ? 'bg-fuchsia-600/95 text-white border-fuchsia-300'
            : 'bg-violet-600/95 text-white border-violet-300',
          compactCls: isFed
            ? isHike
              ? 'bg-blue-600 text-white border-blue-200'
              : 'bg-cyan-600 text-white border-cyan-200'
            : isHike
            ? 'bg-fuchsia-600 text-white border-fuchsia-200'
            : 'bg-violet-600 text-white border-violet-200',
          candle: c,
          dateStr: evt.date,
          categoryLabel: `${evt.category}${evt.newRate ? ` · ${evt.newRate}` : ''}`,
          title: evt.title,
          previewText: evt.detail,
          isHike,
          newsEvent: evt,
          priority: (isFed ? 740 : 780) + evt.baseImpact,
          minGapPx: 68,
        });
      } else {
        const targetY = series.priceToCoordinate(c.low);
        if (targetY === null) continue;
        const isPolitical = evt.category.startsWith('政治');
        candidates.push({
          id: evt.id,
          kind: 'news',
          x,
          badgeY: LANE_BOT_2,
          targetY,
          placement: 'bottom',
          accentHex: isPolitical ? '#a855f7' : '#0ea5e9',
          label: isPolitical ? '政' : '财',
          compactChar: isPolitical ? '政' : '财',
          badgeCls: isPolitical
            ? 'bg-purple-600/95 text-white border-purple-300/80'
            : 'bg-sky-600/95 text-white border-sky-300/80',
          compactCls: isPolitical
            ? 'bg-purple-600 text-white border-purple-200'
            : 'bg-sky-600 text-white border-sky-200',
          candle: c,
          dateStr: evt.date,
          categoryLabel: evt.category,
          title: evt.title,
          previewText: evt.detail,
          newsEvent: evt,
          priority: 600 + evt.baseImpact,
          minGapPx: 26,
        });
      }
    }

    // 2. AI Major Move Pins
    if (vis.aiMoves) {
      for (const item of analysesRef.current) {
        const c = findNearestCandle(list, item.anchorTime);
        if (!c) continue;
        const x = ts.timeToCoordinate(c.time as UTCTimestamp);
        if (x === null || x < 16 || x > width - 68) continue;
        const isUp = item.direction === 'up';
        const targetY = series.priceToCoordinate(isUp ? c.high : c.low);
        if (targetY === null) continue;
        const isDeep = Boolean(item.deepAnalysis);
        candidates.push({
          id: item.id,
          kind: 'aiMove',
          x,
          badgeY: isUp ? LANE_TOP_2 : LANE_BOT_1,
          targetY,
          placement: isUp ? 'top' : 'bottom',
          accentHex: isDeep ? '#6366f1' : isUp ? '#10b981' : '#fb7185',
          label: `${isUp ? '+' : ''}${item.changePct.toFixed(1)}%`,
          compactChar: 'AI',
          badgeCls: isDeep
            ? 'bg-indigo-600/95 text-white border-indigo-300'
            : isUp
            ? 'bg-emerald-950/95 text-emerald-300 border-emerald-500/80'
            : 'bg-rose-950/95 text-rose-300 border-rose-500/80',
          compactCls: isDeep
            ? 'bg-indigo-600 text-white border-indigo-200'
            : isUp
            ? 'bg-emerald-500 text-slate-950 border-emerald-200'
            : 'bg-rose-500 text-white border-rose-200',
          candle: c,
          dateStr: `${formatTimestamp(item.startTime, showTime)} ~ ${formatTimestamp(item.endTime, showTime)}`,
          categoryLabel: isDeep ? 'AI 深度归因' : 'AI 自动初判',
          title: item.title,
          previewText: item.summary,
          analysis: item,
          priority: isDeep ? 880 : 700,
          minGapPx: 64,
        });
      }
    }

    // 3. Personal Thinking Notes
    if (vis.notes) {
      for (const note of notesRef.current) {
        const c = findNearestCandle(list, note.anchorTime);
        if (!c) continue;
        const x = ts.timeToCoordinate(c.time as UTCTimestamp);
        if (x === null || x < 16 || x > width - 68) continue;
        const targetY = series.priceToCoordinate(c.high);
        if (targetY === null) continue;
        candidates.push({
          id: note.id,
          kind: 'note',
          x,
          badgeY: LANE_TOP_2,
          targetY,
          placement: 'top',
          accentHex: '#fbbf24',
          label: '笔记',
          compactChar: '记',
          badgeCls: 'bg-amber-400 text-slate-950 border-amber-100',
          compactCls: 'bg-amber-400 text-slate-950 border-amber-100',
          candle: c,
          dateStr: formatTimestamp(note.anchorTime, showTime),
          categoryLabel: `个人笔记 · @${note.anchorPrice.toFixed(2)}`,
          title: note.title,
          previewText: note.content || '（点击编辑详细复盘思考）',
          note,
          priority: 950,
          minGapPx: 30,
        });
      }
    }

    // Per-lane de-overlapping so badges in the same clear lane never collide with each other
    const laneSlots = new Map<number, number[]>();
    const sorted = [...candidates].sort((a, b) => b.priority - a.priority);
    const fullIds = new Set<string>();

    for (const pin of sorted) {
      const laneKey = Math.round(pin.badgeY / 10);
      const occupied = laneSlots.get(laneKey) || [];
      if (occupied.every((ox) => Math.abs(ox - pin.x) >= pin.minGapPx)) {
        fullIds.add(pin.id);
        occupied.push(pin.x);
        laneSlots.set(laneKey, occupied);
      }
    }

    const finalPins: UnifiedPin[] = candidates.map(({ priority: _p, minGapPx: _g, ...rest }) => ({
      ...rest,
      compact: rest.kind === 'news' || rest.kind === 'note' ? false : !fullIds.has(rest.id),
    }));

    if (rangeStartRef.current !== null) {
      const rc = findNearestCandle(list, rangeStartRef.current);
      if (rc) {
        const rx = ts.timeToCoordinate(rc.time as UTCTimestamp);
        setRangeStartX(rx !== null && rx >= 0 && rx <= width - 56 ? rx : null);
      } else {
        setRangeStartX(null);
      }
    } else {
      setRangeStartX(null);
    }

    setPins(finalPins);

    // Compute visible chart time range for live DMM range statistics
    const visRange = ts.getVisibleLogicalRange();
    if (visRange && list.length > 0) {
      const iStart = Math.max(0, Math.min(list.length - 1, Math.floor(visRange.from)));
      const iEnd = Math.max(0, Math.min(list.length - 1, Math.ceil(visRange.to)));
      const startSec = list[iStart].time;
      const endSec = list[iEnd].time + (timeframe === '1d' ? 86399 : timeframe === '1wk' ? 7 * 86400 : 3600);
      setVisibleTimeBounds({
        startSec,
        endSec,
        startDate: formatTimestamp(list[iStart].time, false),
        endDate: formatTimestamp(list[iEnd].time, false),
      });
    }

    // Compute DMM FX trade marker clusters cleanly inside updateOverlayPositions (eliminates timeframe-switch ghosting!)
    const nextClusters: { key: string; x: number; y: number; trades: DmmTradeItem[] }[] = [];
    if (vis.dmmTrades && dmmTradesRef.current.length > 0) {
      const plotW = Math.max(0, width - 64);
      const plotH = Math.max(0, height - 28);
      // Allow up to 72h snap tolerance for weekend/holiday executions on hourly/4h charts
      const tradeMaxGap =
        timeframe === '15m'
          ? 72 * 3600
          : timeframe === '1h' || timeframe === '4h'
          ? 72 * 3600
          : timeframe === '1d'
          ? 5 * 86400
          : timeframe === '1wk'
          ? 10 * 86400
          : 35 * 86400;

      const clusterMap = new Map<string, { key: string; x: number; y: number; trades: DmmTradeItem[] }>();
      for (const t of dmmTradesRef.current) {
        const c = findNearestCandle(list, t.timestamp);
        if (!c || Math.abs(c.time - t.timestamp) > tradeMaxGap) continue;
        const x = ts.timeToCoordinate(c.time as UTCTimestamp);
        const y = series.priceToCoordinate(t.rate);
        if (x === null || y === null || x < 10 || x > plotW || y < 10 || y > plotH) continue;
        const key = `${Math.round(x / 6)}_${Math.round(y / 6)}`;
        const existing = clusterMap.get(key);
        if (existing) {
          existing.trades.push(t);
        } else {
          clusterMap.set(key, { key, x, y, trades: [t] });
        }
      }
      nextClusters.push(...clusterMap.values());
    }
    setTradeClusters(nextClusters);
    setCoordVersion((v) => v + 1);
  }, [timeframe]);

  // Build & sync charts whenever candles or indicator visibility changes
  useEffect(() => {
    // Immediately clear stale overlays & hover state on timeframe/data switch to prevent ghosting
    setPins([]);
    setTradeClusters([]);
    setHoveredPinId(null);
    setHoveredTradeCluster(null);

    const mainEl = mainContainerRef.current;
    if (!mainEl || candles.length === 0) return;

    const commonChartOptions = {
      layout: {
        background: { type: ColorType.Solid, color: '#0b0e14' },
        textColor: '#94a3b8',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(30, 41, 59, 0.45)' },
        horzLines: { color: 'rgba(30, 41, 59, 0.45)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: 'rgba(148, 163, 184, 0.35)', labelBackgroundColor: '#1e293b' },
        horzLine: { color: 'rgba(148, 163, 184, 0.35)', labelBackgroundColor: '#1e293b' },
      },
      rightPriceScale: {
        borderColor: '#1e293b',
      },
      timeScale: {
        borderColor: '#1e293b',
        timeVisible: timeframe === '15m' || timeframe === '1h' || timeframe === '4h',
        secondsVisible: false,
        minBarSpacing: 0.2,
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
    };

    const mainChart = createChart(mainEl, {
      ...commonChartOptions,
      rightPriceScale: {
        borderColor: '#1e293b',
        // Guaranteed candle-free top & bottom lanes so marks NEVER obscure candlesticks or top toolbar!
        scaleMargins: { top: 0.25, bottom: 0.23 },
      },
      width: mainEl.clientWidth,
      height: mainEl.clientHeight,
    });
    mainChartRef.current = mainChart;

    const candleSeries = mainChart.addCandlestickSeries({
      upColor: '#10b981',
      downColor: '#f43f5e',
      borderUpColor: '#10b981',
      borderDownColor: '#f43f5e',
      wickUpColor: '#10b981',
      wickDownColor: '#f43f5e',
      priceFormat: { type: 'price', precision: 3, minMove: 0.001 },
    });
    candleSeriesRef.current = candleSeries;
    candleSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    if (indicators.ma) {
      const ma5 = mainChart.addLineSeries({ color: '#f59e0b', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      const ma20 = mainChart.addLineSeries({ color: '#38bdf8', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      const ma60 = mainChart.addLineSeries({ color: '#a855f7', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      ma5.setData(calcSMA(candles, 5).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
      ma20.setData(calcSMA(candles, 20).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
      ma60.setData(calcSMA(candles, 60).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    }

    if (indicators.ema) {
      const ema12 = mainChart.addLineSeries({ color: '#22d3ee', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false });
      const ema26 = mainChart.addLineSeries({ color: '#fb7185', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false });
      ema12.setData(calcEMA(candles, 12).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
      ema26.setData(calcEMA(candles, 26).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    }

    if (indicators.boll) {
      const boll = calcBollinger(candles, 20, 2);
      const upper = mainChart.addLineSeries({ color: 'rgba(129, 140, 248, 0.7)', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      const mid = mainChart.addLineSeries({ color: 'rgba(129, 140, 248, 0.35)', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false });
      const lower = mainChart.addLineSeries({ color: 'rgba(129, 140, 248, 0.7)', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      upper.setData(boll.upper.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
      mid.setData(boll.middle.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
      lower.setData(boll.lower.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    }

    const createdSubs: IChartApi[] = [];

    if (indicators.macd && macdContainerRef.current) {
      const el = macdContainerRef.current;
      const sub = createChart(el, { ...commonChartOptions, width: el.clientWidth, height: el.clientHeight });
      const macdData = calcMACD(candles);
      const hist = sub.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
      const dif = sub.addLineSeries({ color: '#38bdf8', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      const dea = sub.addLineSeries({ color: '#f59e0b', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      hist.setData(macdData.histogram.map((p) => ({ time: p.time as UTCTimestamp, value: p.value, color: p.color })));
      dif.setData(macdData.macdLine.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
      dea.setData(macdData.signalLine.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
      createdSubs.push(sub);
    }

    if (indicators.rsi && rsiContainerRef.current) {
      const el = rsiContainerRef.current;
      const sub = createChart(el, { ...commonChartOptions, width: el.clientWidth, height: el.clientHeight });
      const rsiSeries = sub.addLineSeries({ color: '#c084fc', lineWidth: 2, priceLineVisible: false });
      rsiSeries.setData(calcRSI(candles, 14).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
      rsiSeries.createPriceLine({ price: 70, color: 'rgba(244,63,94,0.45)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '' });
      rsiSeries.createPriceLine({ price: 30, color: 'rgba(16,185,129,0.45)', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '' });
      createdSubs.push(sub);
    }

    if (indicators.atr && atrContainerRef.current) {
      const el = atrContainerRef.current;
      const sub = createChart(el, { ...commonChartOptions, width: el.clientWidth, height: el.clientHeight });
      const atrSeries = sub.addAreaSeries({
        lineColor: '#f97316',
        topColor: 'rgba(249, 115, 22, 0.25)',
        bottomColor: 'rgba(249, 115, 22, 0.0)',
        lineWidth: 2,
        priceLineVisible: false,
      });
      atrSeries.setData(calcATR(candles, 14).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
      createdSubs.push(sub);
    }

    subChartsRef.current = createdSubs;

    let syncing = false;
    const syncAll = (source: IChartApi, range: LogicalRange | null) => {
      if (syncing || !range) return;
      syncing = true;
      for (const target of [mainChart, ...createdSubs]) {
        if (target !== source) {
          target.timeScale().setVisibleLogicalRange(range);
        }
      }
      syncing = false;
      requestAnimationFrame(updateOverlayPositions);
    };

    mainChart.timeScale().subscribeVisibleLogicalRangeChange((range) => syncAll(mainChart, range));
    for (const sub of createdSubs) {
      sub.timeScale().subscribeVisibleLogicalRangeChange((range) => syncAll(sub, range));
    }

    const candleMap = new Map(candles.map((c) => [c.time, c]));
    mainChart.subscribeCrosshairMove((param) => {
      if (param.time && typeof param.time === 'number') {
        setHoveredCandle(candleMap.get(param.time) || null);
        if (drawingToolRef.current !== 'none' && param.point) {
          const p = candleSeries.coordinateToPrice(param.point.y);
          if (p !== null) {
            setCursorPt({ x: param.point.x, y: param.point.y, time: param.time, price: Number(p.toFixed(3)) });
          }
        }
      } else {
        setHoveredCandle(null);
        if (drawingToolRef.current !== 'none') setCursorPt(null);
      }
    });

    mainChart.subscribeClick((param) => {
      if (!param.time || typeof param.time !== 'number') return;

      // Active drawing tool intercepts click before note/range mode
      const activeTool = drawingToolRef.current;
      if (activeTool !== 'none' && param.point) {
        const clickedPrice = candleSeries.coordinateToPrice(param.point.y);
        if (clickedPrice === null) return;
        const priceVal = Number(clickedPrice.toFixed(3));
        const timeVal = param.time;

        if (activeTool === 'hline' || activeTool === 'vline') {
          onCreateDrawingRef.current({
            tool: activeTool,
            color: drawColorRef.current,
            p1Time: timeVal,
            p1Price: priceVal,
          });
          return;
        }

        if (!draftP1Ref.current) {
          setDraftP1({ time: timeVal, price: priceVal });
        } else {
          const p1 = draftP1Ref.current;
          setDraftP1(null);
          onCreateDrawingRef.current({
            tool: activeTool,
            color: drawColorRef.current,
            p1Time: p1.time,
            p1Price: p1.price,
            p2Time: timeVal,
            p2Price: priceVal,
          });
        }
        return;
      }

      setSelectedDrawingId(null);
      const clicked = candleMap.get(param.time);
      if (clicked) {
        onCandleClickRef.current(clicked);
      }
    });

    if (candles.length > 180) {
      mainChart.timeScale().setVisibleLogicalRange({
        from: candles.length - 180,
        to: candles.length + 6,
      });
    } else {
      mainChart.timeScale().fitContent();
    }

    const ro = new ResizeObserver(() => {
      if (mainEl) {
        mainChart.applyOptions({ width: mainEl.clientWidth, height: mainEl.clientHeight });
      }
      const pairs: [HTMLDivElement | null, IChartApi | undefined][] = [];
      let idx = 0;
      if (indicators.macd) pairs.push([macdContainerRef.current, createdSubs[idx++]]);
      if (indicators.rsi) pairs.push([rsiContainerRef.current, createdSubs[idx++]]);
      if (indicators.atr) pairs.push([atrContainerRef.current, createdSubs[idx++]]);
      for (const [el, ch] of pairs) {
        if (el && ch) {
          ch.applyOptions({ width: el.clientWidth, height: el.clientHeight });
        }
      }
      requestAnimationFrame(updateOverlayPositions);
    });
    ro.observe(mainEl);

    requestAnimationFrame(updateOverlayPositions);

    return () => {
      ro.disconnect();
      mainChart.remove();
      for (const sub of createdSubs) sub.remove();
      mainChartRef.current = null;
      candleSeriesRef.current = null;
      subChartsRef.current = [];
    };
  }, [candles, timeframe, indicators.ma, indicators.ema, indicators.boll, indicators.macd, indicators.rsi, indicators.atr, updateOverlayPositions]);

  useEffect(() => {
    requestAnimationFrame(updateOverlayPositions);
  }, [analyses, notes, drawings, dmmTrades, newsEvents, markVisibility, rangeStartTime, updateOverlayPositions]);

  // ESC exits drawing mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawingTool('none');
        setDraftP1(null);
        setCursorPt(null);
        setSelectedDrawingId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!focusTime || !mainChartRef.current || candles.length === 0) return;
    const idx = candles.findIndex((c) => c.time >= focusTime);
    if (idx < 0) return;
    const half = 45;
    mainChartRef.current.timeScale().setVisibleLogicalRange({
      from: Math.max(0, idx - half),
      to: Math.min(candles.length + 5, idx + half),
    });
  }, [focusTime, candles]);

  // Center & zoom cleanly onto a highlighted trade jumped from Gemini Review
  useEffect(() => {
    if (!highlightedTrade || !mainChartRef.current || candles.length === 0) return;
    const c = findNearestCandle(candles, highlightedTrade.timestamp);
    if (!c) return;
    const idx = candles.findIndex((item) => item.time === c.time);
    if (idx < 0) return;
    const half = 22;
    mainChartRef.current.timeScale().setVisibleLogicalRange({
      from: Math.max(0, idx - half),
      to: Math.min(candles.length + 4, idx + half),
    });
    requestAnimationFrame(updateOverlayPositions);
  }, [highlightedTrade, candles, updateOverlayPositions]);

  const activeCandle = hoveredCandle || candles[candles.length - 1] || null;
  const showTime = timeframe === '15m' || timeframe === '1h' || timeframe === '4h';
  const hoveredPin = hoveredPinId ? pins.find((p) => p.id === hoveredPinId) || null : null;

  // Map a (time, price) anchor to pixel coordinates on the current chart viewport
  const projectPoint = (t: number, p: number): { x: number; y: number } | null => {
    void coordVersion;
    const chart = mainChartRef.current;
    const series = candleSeriesRef.current;
    if (!chart || !series || candles.length === 0) return null;
    const c = findNearestCandle(candles, t);
    const ts = chart.timeScale();
    const x = c ? ts.timeToCoordinate(c.time as UTCTimestamp) : ts.timeToCoordinate(t as UTCTimestamp);
    const y = series.priceToCoordinate(p);
    if (x === null || y === null) return null;
    return { x, y };
  };

  function handlePinClick(pin: UnifiedPin) {
    if (pin.analysis) onSelectAnalysis(pin.analysis);
    else if (pin.note) onSelectNote(pin.note);
    else if (pin.newsEvent) onSelectNews(pin.newsEvent, pin.candle);
  }

  function applyZoomPct(pct: number) {
    setZoomPct(pct);
    setActivePopover(null);
    const chart = mainChartRef.current;
    const container = mainContainerRef.current;
    if (!chart || !container || candles.length === 0) return;

    const ts = chart.timeScale();
    const barSpacing = Math.max(0.3, (pct / 100) * 6);
    const usableWidth = Math.max(200, container.clientWidth - 65);
    const desiredBars = usableWidth / barSpacing;

    const cur = ts.getVisibleLogicalRange();
    const center = cur ? (cur.from + cur.to) / 2 : candles.length - desiredBars / 2;
    let from = center - desiredBars / 2;
    let to = center + desiredBars / 2;

    if (to > candles.length + 5) {
      to = candles.length + 5;
      from = to - desiredBars;
    }
    if (from < -2) {
      from = -2;
      to = Math.min(candles.length + 5, from + desiredBars);
    }

    ts.applyOptions({ barSpacing, minBarSpacing: 0.2 });
    ts.setVisibleLogicalRange({ from, to });
    requestAnimationFrame(updateOverlayPositions);
  }

  function applyDateRange(startStr: string, endStr: string) {
    setRangeError(null);
    if (!startStr || !endStr) {
      setRangeError('请输入有效的开始和结束日期');
      return;
    }
    const startSec = Math.floor(new Date(`${startStr}T00:00:00Z`).getTime() / 1000);
    const endSec = Math.floor(new Date(`${endStr}T23:59:59Z`).getTime() / 1000);
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec > endSec) {
      setRangeError('开始日期不能晚于结束日期');
      return;
    }
    const chart = mainChartRef.current;
    if (!chart || candles.length === 0) return;

    let fromIdx = candles.findIndex((c) => c.time >= startSec);
    if (fromIdx < 0) fromIdx = 0;
    let toIdx = candles.length - 1;
    for (let i = candles.length - 1; i >= 0; i--) {
      if (candles[i].time <= endSec) {
        toIdx = i;
        break;
      }
    }
    if (toIdx <= fromIdx) {
      setRangeError('当前周期数据中该时间段无足够 K 线（可切换至日线/周线/月线）');
      return;
    }

    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, fromIdx - 1),
      to: Math.min(candles.length + 2, toIdx + 1),
    });
    setActivePopover(null);
    requestAnimationFrame(updateOverlayPositions);
  }

  function renderPinIcon(pin: UnifiedPin) {
    if (pin.kind === 'intervention') return <ShieldAlert className="w-2.5 h-2.5 shrink-0" />;
    if (pin.kind === 'verbal') {
      return pin.isRateCheck ? <Radio className="w-2.5 h-2.5 shrink-0" /> : <Megaphone className="w-2.5 h-2.5 shrink-0" />;
    }
    if (pin.kind === 'aiMove') return <Sparkles className="w-2.5 h-2.5 shrink-0" />;
    if (pin.kind === 'note') return <StickyNote className="w-2.5 h-2.5 shrink-0" />;
    if (pin.kind === 'news') {
      return pin.newsEvent?.category.startsWith('政治') ? (
        <Landmark className="w-2.5 h-2.5 shrink-0" />
      ) : (
        <Newspaper className="w-2.5 h-2.5 shrink-0" />
      );
    }
    return null;
  }

  // Compute smart non-clipping position for hover preview card
  const previewCardStyle = (() => {
    if (!hoveredPin) return undefined;
    const cardW = 288;
    const preferRight = hoveredPin.x < chartSize.w - cardW - 90;
    const left = preferRight
      ? Math.min(chartSize.w - cardW - 68, hoveredPin.x + 18)
      : Math.max(12, hoveredPin.x - cardW - 18);
    const top =
      hoveredPin.placement === 'top'
        ? Math.min(chartSize.h - 190, Math.max(82, hoveredPin.badgeY + 18))
        : Math.max(46, Math.min(chartSize.h - 210, hoveredPin.badgeY - 175));
    return { left: `${left}px`, top: `${top}px`, width: `${cardW}px` };
  })();

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0b0e14] relative overflow-hidden">
      {/* Main Candlestick Pane */}
      <div className="relative flex-1 min-h-[320px]">
        {/* Floating OHLC & Indicator Legend (compact single-line on mobile portrait) */}
        {activeCandle && (
          <div className="pointer-events-none absolute top-1.5 left-2 right-14 sm:right-auto sm:top-2 sm:left-2.5 z-20 flex flex-wrap items-center gap-x-2 sm:gap-x-3 gap-y-0.5 text-[10px] sm:text-[11px] font-mono bg-[#0b0e14]/85 backdrop-blur-xs px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg border border-slate-800/70">
            <span className="text-slate-400">{formatTimestamp(activeCandle.time, showTime)}</span>
            <span>
              <span className="text-slate-500">O</span>
              <span className="text-slate-200 ml-0.5">{activeCandle.open.toFixed(2)}</span>
            </span>
            <span>
              <span className="text-slate-500">H</span>
              <span className="text-emerald-400 ml-0.5">{activeCandle.high.toFixed(2)}</span>
            </span>
            <span>
              <span className="text-slate-500">L</span>
              <span className="text-rose-400 ml-0.5">{activeCandle.low.toFixed(2)}</span>
            </span>
            <span>
              <span className="text-slate-500">C</span>
              <span className={`ml-0.5 ${activeCandle.close >= activeCandle.open ? 'text-emerald-400' : 'text-rose-400'}`}>
                {activeCandle.close.toFixed(2)}
              </span>
            </span>
            {indicators.ma && (
              <span className="hidden sm:inline text-[10px] space-x-1.5">
                <span className="text-amber-400">MA5</span>
                <span className="text-sky-400">MA20</span>
                <span className="text-purple-400">MA60</span>
              </span>
            )}
          </div>
        )}

        {/* Chart Canvas */}
        <div
          ref={mainContainerRef}
          className={`w-full h-full ${interactionMode !== 'normal' || drawingTool !== 'none' ? 'cursor-crosshair' : ''}`}
        />

        {/* Active Drawing Mode Floating Hint Pill */}
        {drawingTool !== 'none' && (
          <div className="absolute bottom-9 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1 rounded-full bg-sky-600/95 text-white text-[11px] font-medium shadow-xl border border-sky-300/60">
            <Pencil className="w-3 h-3" />
            <span>
              {drawingTool === 'hline'
                ? '水平线：点击任意价格位置画线'
                : drawingTool === 'vline'
                ? '垂直线：点击任意日期位置画线'
                : draftP1
                ? '请点击终点完成画线（ESC 取消）'
                : drawingTool === 'trend'
                ? '趋势线：点击起点，再点击终点'
                : '价格箱体：点击第一个角点，再点击对角点'}
            </span>
            <button
              onClick={() => {
                setDrawingTool('none');
                setDraftP1(null);
                setCursorPt(null);
              }}
              className="p-0.5 rounded-full hover:bg-white/20 cursor-pointer"
              title="退出画线模式"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* SVG Layer: Stronger Mark Leader Lines + Exact Target K-Line Pointers + User Drawings */}
        <svg className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-hidden">
          {/* Illuminated vertical K-line spotlight when hovering any Mark */}
          {hoveredPin && (
            <rect
              x={hoveredPin.x - 5}
              y={0}
              width={10}
              height={Math.max(0, chartSize.h - 28)}
              fill={hoveredPin.accentHex}
              fillOpacity={0.16}
            />
          )}

          {/* Mark-to-K-line Leader Lines (more visible & crisp) */}
          {pins.map((pin) => {
            const isHovered = hoveredPinId === pin.id;
            const y1 = pin.placement === 'top' ? pin.badgeY + 9 : pin.badgeY - 9;
            const y2 = pin.targetY;
            const isActive = isHovered || !pin.compact;
            return (
              <g key={`line-${pin.id}`}>
                <line
                  x1={pin.x}
                  y1={y1}
                  x2={pin.x}
                  y2={y2}
                  stroke={pin.accentHex}
                  strokeWidth={isHovered ? 2.6 : isActive ? 1.7 : 1.1}
                  strokeDasharray={isHovered ? undefined : '4 3'}
                  strokeOpacity={isHovered ? 1 : isActive ? 0.82 : 0.48}
                />
                {/* Subtle outer halo so exact K-line tip stands out immediately */}
                {isActive && (
                  <circle
                    cx={pin.x}
                    cy={y2}
                    r={isHovered ? 9.5 : 5.5}
                    fill="none"
                    stroke={pin.accentHex}
                    strokeWidth={isHovered ? 1.8 : 1}
                    strokeOpacity={isHovered ? 0.85 : 0.35}
                  />
                )}
                {/* Exact K-line tip target dot */}
                <circle
                  cx={pin.x}
                  cy={y2}
                  r={isHovered ? 5 : isActive ? 3.3 : 2.2}
                  fill={pin.accentHex}
                  fillOpacity={isHovered ? 1 : isActive ? 0.95 : 0.65}
                  stroke={isHovered ? '#ffffff' : '#0b0e14'}
                  strokeWidth={isHovered ? 1.6 : 1}
                />
              </g>
            );
          })}

          {/* Saved User Drawings (Synced via SQLite across PC & Mobile) */}
          {drawings.map((d) => {
            const isSelected = selectedDrawingId === d.id;
            const plotW = Math.max(0, chartSize.w - 60);
            const plotH = Math.max(0, chartSize.h - 28);

            if (d.tool === 'hline') {
              const y = candleSeriesRef.current?.priceToCoordinate(d.p1Price);
              if (y === null || y === undefined || y < 0 || y > plotH) return null;
              return (
                <g key={d.id} className="pointer-events-auto cursor-pointer" onClick={() => setSelectedDrawingId(isSelected ? null : d.id)}>
                  <line x1={0} y1={y} x2={plotW} y2={y} stroke="transparent" strokeWidth={12} />
                  <line
                    x1={0}
                    y1={y}
                    x2={plotW}
                    y2={y}
                    stroke={d.color}
                    strokeWidth={isSelected ? 2.6 : 1.8}
                    strokeDasharray={isSelected ? undefined : '6 4'}
                  />
                  <rect x={plotW - 56} y={y - 9} width={54} height={18} rx={4} fill={d.color} />
                  <text x={plotW - 29} y={y + 3.5} textAnchor="middle" fill="#0b0e14" fontSize="10" fontWeight="700" fontFamily="monospace">
                    {d.p1Price.toFixed(2)}
                  </text>
                </g>
              );
            }

            if (d.tool === 'vline') {
              const pt = projectPoint(d.p1Time, d.p1Price);
              if (!pt || pt.x < 0 || pt.x > plotW) return null;
              return (
                <g key={d.id} className="pointer-events-auto cursor-pointer" onClick={() => setSelectedDrawingId(isSelected ? null : d.id)}>
                  <line x1={pt.x} y1={0} x2={pt.x} y2={plotH} stroke="transparent" strokeWidth={12} />
                  <line
                    x1={pt.x}
                    y1={0}
                    x2={pt.x}
                    y2={plotH}
                    stroke={d.color}
                    strokeWidth={isSelected ? 2.6 : 1.8}
                    strokeDasharray={isSelected ? undefined : '6 4'}
                  />
                </g>
              );
            }

            if ((d.tool === 'trend' || d.tool === 'rect') && d.p2Time !== null && d.p2Price !== null) {
              const p1 = projectPoint(d.p1Time, d.p1Price);
              const p2 = projectPoint(d.p2Time, d.p2Price);
              if (!p1 || !p2) return null;

              if (d.tool === 'trend') {
                return (
                  <g key={d.id} className="pointer-events-auto cursor-pointer" onClick={() => setSelectedDrawingId(isSelected ? null : d.id)}>
                    <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="transparent" strokeWidth={14} />
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke={d.color}
                      strokeWidth={isSelected ? 3 : 2}
                    />
                    <circle cx={p1.x} cy={p1.y} r={3.5} fill={d.color} stroke="#0b0e14" strokeWidth={1} />
                    <circle cx={p2.x} cy={p2.y} r={3.5} fill={d.color} stroke="#0b0e14" strokeWidth={1} />
                  </g>
                );
              }

              const rx = Math.min(p1.x, p2.x);
              const ry = Math.min(p1.y, p2.y);
              const rw = Math.abs(p2.x - p1.x);
              const rh = Math.abs(p2.y - p1.y);
              const diffPct = (((d.p2Price - d.p1Price) / d.p1Price) * 100).toFixed(2);
              return (
                <g key={d.id} className="pointer-events-auto cursor-pointer" onClick={() => setSelectedDrawingId(isSelected ? null : d.id)}>
                  <rect
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    fill={d.color}
                    fillOpacity={isSelected ? 0.22 : 0.12}
                    stroke={d.color}
                    strokeWidth={isSelected ? 2.4 : 1.5}
                  />
                  {rw > 40 && rh > 18 && (
                    <text
                      x={rx + rw / 2}
                      y={ry + 13}
                      textAnchor="middle"
                      fill={d.color}
                      fontSize="10"
                      fontWeight="700"
                      fontFamily="monospace"
                    >
                      {d.p1Price.toFixed(2)} → {d.p2Price.toFixed(2)} ({Number(diffPct) >= 0 ? '+' : ''}{diffPct}%)
                    </text>
                  )}
                </g>
              );
            }
            return null;
          })}

          {/* DMM FX Actual Trade Execution Markers (high-contrast non-candle colors, ghost-free state) */}
          {markVisibility.dmmTrades &&
            tradeClusters.map((cl) => {
              const primary = cl.trades[0];
              const isClose = primary.tradeType === 'close';
              const isBuy = primary.side === 'buy';
              const pnl = primary.settlementPnl ?? primary.positionPnl ?? 0;
              // Distinct non-candle colors: Sky Cyan (Buy Open), Vivid Orange (Sell Open), Gold Yellow (Close Profit), Electric Violet (Close Loss)
              const fill = isClose
                ? pnl >= 0
                  ? '#fde047'
                  : '#e879f9'
                : isBuy
                ? '#38bdf8'
                : '#fb923c';
              const stroke = isClose && pnl >= 0 ? '#0b0e14' : '#ffffff';
              const s = cl.trades.length > 1 ? 7.5 : 6.5;
              return (
                <g
                  key={`dmm-${cl.key}`}
                  className="pointer-events-auto cursor-pointer"
                  onMouseEnter={() => setHoveredTradeCluster(cl)}
                  onMouseLeave={() => setHoveredTradeCluster((cur) => (cur === cl ? null : cur))}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenDmmModal(
                      visibleTimeBounds
                        ? { startDate: visibleTimeBounds.startDate, endDate: visibleTimeBounds.endDate }
                        : undefined
                    );
                  }}
                >
                  {isClose ? (
                    <polygon
                      points={`${cl.x},${cl.y - s} ${cl.x + s},${cl.y} ${cl.x},${cl.y + s} ${cl.x - s},${cl.y}`}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={1.5}
                    />
                  ) : isBuy ? (
                    <polygon
                      points={`${cl.x},${cl.y - s} ${cl.x + s},${cl.y + s} ${cl.x - s},${cl.y + s}`}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={1.5}
                    />
                  ) : (
                    <polygon
                      points={`${cl.x},${cl.y + s} ${cl.x + s},${cl.y - s} ${cl.x - s},${cl.y - s}`}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={1.5}
                    />
                  )}
                  {cl.trades.length > 1 && (
                    <text
                      x={cl.x + 9}
                      y={cl.y - 4}
                      fill={fill}
                      fontSize="9.5"
                      fontWeight="700"
                      fontFamily="monospace"
                    >
                      ×{cl.trades.length}
                    </text>
                  )}
                </g>
              );
            })}

          {/* Highlighted Trade Spotlight Ring (jumped from Gemini Trade Review) */}
          {highlightedTrade && (() => {
            const pt = projectPoint(highlightedTrade.timestamp, highlightedTrade.rate);
            if (!pt) return null;
            const plotH = Math.max(0, chartSize.h - 28);
            const plotW = Math.max(0, chartSize.w - 64);
            if (pt.x < 4 || pt.x > plotW || pt.y < 4 || pt.y > plotH) return null;
            return (
              <g>
                <rect x={pt.x - 8} y={0} width={16} height={plotH} fill="#38bdf8" fillOpacity={0.14} />
                <line x1={pt.x} y1={0} x2={pt.x} y2={plotH} stroke="#38bdf8" strokeWidth={1.4} strokeDasharray="4 3" />
                <line x1={0} y1={pt.y} x2={plotW} y2={pt.y} stroke="#38bdf8" strokeWidth={1.2} strokeDasharray="4 3" strokeOpacity={0.75} />
                <circle cx={pt.x} cy={pt.y} r={18} fill="#38bdf8" fillOpacity={0.18} stroke="#38bdf8" strokeWidth={1.8}>
                  <animate attributeName="r" values="12;24;12" dur="1.8s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.9;0.25;0.9" dur="1.8s" repeatCount="indefinite" />
                </circle>
                <circle cx={pt.x} cy={pt.y} r={6} fill="#fde047" stroke="#ffffff" strokeWidth={2} />
              </g>
            );
          })()}

          {/* Live Rubber-Band Preview while drawing 2-point Trendline or Rect */}
          {draftP1 && cursorPt && (drawingTool === 'trend' || drawingTool === 'rect') && (() => {
            const p1 = projectPoint(draftP1.time, draftP1.price);
            if (!p1) return null;
            if (drawingTool === 'trend') {
              return (
                <g>
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={cursorPt.x}
                    y2={cursorPt.y}
                    stroke={drawColor}
                    strokeWidth={2}
                    strokeDasharray="5 4"
                  />
                  <circle cx={p1.x} cy={p1.y} r={4} fill={drawColor} />
                  <circle cx={cursorPt.x} cy={cursorPt.y} r={4} fill={drawColor} />
                </g>
              );
            }
            return (
              <rect
                x={Math.min(p1.x, cursorPt.x)}
                y={Math.min(p1.y, cursorPt.y)}
                width={Math.abs(cursorPt.x - p1.x)}
                height={Math.abs(cursorPt.y - p1.y)}
                fill={drawColor}
                fillOpacity={0.14}
                stroke={drawColor}
                strokeWidth={1.6}
                strokeDasharray="5 4"
              />
            );
          })()}
        </svg>

        {/* Highlighted Trade Floating Callout Tag */}
        {highlightedTrade && (() => {
          const pt = projectPoint(highlightedTrade.timestamp, highlightedTrade.rate);
          if (!pt) return null;
          const left = Math.max(12, Math.min(chartSize.w - 240, pt.x + 16));
          const top = Math.max(54, Math.min(chartSize.h - 90, pt.y - 24));
          return (
            <div
              style={{ left: `${left}px`, top: `${top}px` }}
              className="absolute z-30 flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#0f172a]/95 border border-sky-400 shadow-xl text-[11px] backdrop-blur-md"
            >
              <span className="font-semibold text-amber-300">📍 {highlightedTrade.label}</span>
              <span className="font-mono font-bold text-white">{highlightedTrade.rate.toFixed(3)}</span>
              {highlightedTrade.executedAt && (
                <span className="hidden sm:inline font-mono text-[10px] text-slate-400">
                  {highlightedTrade.executedAt.slice(0, 16)}
                </span>
              )}
              <button
                onClick={onClearHighlightedTrade}
                className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                title="关闭定位高亮"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })()}

        {/* Floating Delete Pill when a drawn line is selected */}
        {selectedDrawingId && (
          <div className="absolute bottom-9 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900/95 border border-rose-500/60 shadow-xl text-xs">
            <span className="text-slate-300">已选中画线</span>
            <button
              onClick={async () => {
                const id = selectedDrawingId;
                setSelectedDrawingId(null);
                await onDeleteDrawing(id);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>删除</span>
            </button>
            <button
              onClick={() => setSelectedDrawingId(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Top-Right Floating Controls: stacked cleanly below OHLC bar on mobile portrait, top-right on desktop */}
        <div className="absolute top-8 left-2 right-14 sm:top-2 sm:left-auto sm:right-16 z-30 select-none flex items-start justify-start sm:justify-end gap-1 sm:gap-1.5">
          {/* 0. Drawing Tools */}
          <div className="relative">
            <button
              onClick={() => setActivePopover((cur) => (cur === 'draw' ? null : 'draw'))}
              className={`inline-flex items-center gap-1 px-2 py-1 sm:px-2.5 rounded-lg text-[10px] sm:text-[11px] font-medium border backdrop-blur-md shadow-md transition cursor-pointer ${
                drawingTool !== 'none' || activePopover === 'draw'
                  ? 'bg-sky-600 text-white border-sky-400'
                  : 'bg-[#111622]/90 hover:bg-[#192234] text-slate-200 border-slate-700/80'
              }`}
              title="K线图画线工具（趋势线/水平线/垂直线/箱体）"
            >
              <Pencil className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>
                {drawingTool === 'none'
                  ? '画线'
                  : drawingTool === 'trend'
                  ? '趋势线'
                  : drawingTool === 'hline'
                  ? '水平线'
                  : drawingTool === 'vline'
                  ? '垂直线'
                  : '箱体'}
              </span>
              {drawings.length > 0 && (
                <span className="text-[10px] px-1 rounded bg-black/30 font-mono">{drawings.length}</span>
              )}
            </button>

            {activePopover === 'draw' && (
              <div className="fixed inset-x-3 top-32 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-1.5 sm:w-56 rounded-xl bg-[#111725]/98 backdrop-blur-md border border-slate-700/90 shadow-2xl p-3 sm:p-2.5 space-y-2.5 z-50">
                <div className="flex items-center justify-between text-[10px] text-slate-400 pb-1 border-b border-slate-800">
                  <span className="font-semibold text-slate-200">K 线画线工具（多端同步）</span>
                  {drawingTool !== 'none' && (
                    <button
                      onClick={() => {
                        setDrawingTool('none');
                        setDraftP1(null);
                      }}
                      className="text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      退出
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'trend', label: '趋势线', Icon: TrendingUp },
                      { id: 'hline', label: '水平支撑/阻力', Icon: Minus },
                      { id: 'vline', label: '垂直时间线', Icon: SlidersHorizontal },
                      { id: 'rect', label: '价格箱体', Icon: Square },
                    ] as { id: Exclude<DrawingTool, 'none'>; label: string; Icon: typeof TrendingUp }[]
                  ).map((t) => (
                    <button
                      key={t.id}
                      onClick={() => {
                        setDrawingTool((cur) => (cur === t.id ? 'none' : t.id));
                        setDraftP1(null);
                        setActivePopover(null);
                      }}
                      className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
                        drawingTool === t.id
                          ? 'bg-sky-500/25 text-sky-200 border-sky-400'
                          : 'bg-slate-900/90 hover:bg-slate-800 text-slate-300 border-slate-700/80'
                      }`}
                    >
                      <t.Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t.label}</span>
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                  <span className="text-[10px] text-slate-400">线条颜色</span>
                  <div className="flex items-center gap-1.5">
                    {['#38bdf8', '#f59e0b', '#f43f5e', '#10b981', '#e2e8f0'].map((c) => (
                      <button
                        key={c}
                        onClick={() => setDrawColor(c)}
                        className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                          drawColor === c ? 'scale-125 ring-2 ring-white' : 'opacity-75 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>

                {drawings.length > 0 && (
                  <div className="pt-1.5 border-t border-slate-800 flex items-center gap-1.5">
                    <button
                      onClick={async () => {
                        const last = drawings[drawings.length - 1];
                        if (last) await onDeleteDrawing(last.id);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                    >
                      <Undo2 className="w-3 h-3" />
                      <span>撤销</span>
                    </button>
                    <button
                      onClick={async () => {
                        await onClearDrawings();
                        setSelectedDrawingId(null);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-[11px] text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>清空({drawings.length})</span>
                    </button>
                  </div>
                )}

                <div className="text-[10px] text-slate-500">
                  提示：点击图表上已画的线条可单独删除
                </div>
              </div>
            )}
          </div>

          {/* 1. Custom Date Range Picker */}
          <div className="relative">
            <button
              onClick={() => setActivePopover((cur) => (cur === 'range' ? null : 'range'))}
              className={`inline-flex items-center gap-1 px-2 py-1 sm:px-2.5 rounded-lg text-[10px] sm:text-[11px] font-medium border backdrop-blur-md shadow-md transition cursor-pointer ${
                activePopover === 'range'
                  ? 'bg-sky-600 text-white border-sky-400'
                  : 'bg-[#111622]/90 hover:bg-[#192234] text-slate-200 border-slate-700/80'
              }`}
              title="输入图表开始时间和结束时间"
            >
              <CalendarRange className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>时间</span>
            </button>

            {activePopover === 'range' && (
              <div className="fixed inset-x-3 top-32 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-1.5 sm:w-64 rounded-xl bg-[#111725]/98 backdrop-blur-md border border-slate-700/90 shadow-2xl p-3 space-y-2.5 z-50">
                <div className="text-[11px] font-semibold text-slate-200 pb-1 border-b border-slate-800">
                  自定义图表起止时间
                </div>

                <div className="space-y-2">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">开始日期</label>
                    <input
                      type="date"
                      value={startDateInput}
                      onChange={(e) => setStartDateInput(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">结束日期</label>
                    <input
                      type="date"
                      value={endDateInput}
                      onChange={(e) => setEndDateInput(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                </div>

                {rangeError && <p className="text-[10px] text-rose-400">{rangeError}</p>}

                <div className="flex flex-wrap gap-1 pt-0.5">
                  {[
                    { label: '近3月', start: '2026-09-28', end: '2026-12-28' },
                    { label: '近1年', start: '2025-12-28', end: '2026-12-28' },
                    { label: '2022-2024', start: '2022-01-01', end: '2024-12-31' },
                    { label: '2008危机', start: '2007-06-01', end: '2012-01-01' },
                    { label: '2000至今', start: '2000-01-01', end: '2026-12-28' },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      onClick={() => {
                        setStartDateInput(preset.start);
                        setEndDateInput(preset.end);
                        applyDateRange(preset.start, preset.end);
                      }}
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 border border-slate-700 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <button
                  onClick={() => applyDateRange(startDateInput, endDateInput)}
                  className="w-full py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition cursor-pointer"
                >
                  应用时间范围
                </button>
              </div>
            )}
          </div>

          {/* 2. Chart Zoom Scale Control (10% - 300%) */}
          <div className="relative">
            <button
              onClick={() => setActivePopover((cur) => (cur === 'zoom' ? null : 'zoom'))}
              className={`inline-flex items-center gap-1 px-2 py-1 sm:px-2.5 rounded-lg text-[10px] sm:text-[11px] font-mono font-medium border backdrop-blur-md shadow-md transition cursor-pointer ${
                activePopover === 'zoom'
                  ? 'bg-sky-600 text-white border-sky-400'
                  : 'bg-[#111622]/90 hover:bg-[#192234] text-slate-200 border-slate-700/80'
              }`}
              title="调节图表显示倍率"
            >
              <ZoomIn className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>{zoomPct}%</span>
            </button>

            {activePopover === 'zoom' && (
              <div className="fixed inset-x-3 top-32 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-1.5 sm:w-40 rounded-xl bg-[#111725]/98 backdrop-blur-md border border-slate-700/90 shadow-2xl p-2 space-y-1 z-50">
                <div className="text-[10px] font-semibold text-slate-400 px-1.5 pb-1 border-b border-slate-800">
                  图表缩放倍率
                </div>
                {[10, 25, 50, 100, 200, 300].map((pct) => (
                  <button
                    key={pct}
                    onClick={() => applyZoomPct(pct)}
                    className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-xs font-mono transition cursor-pointer ${
                      zoomPct === pct
                        ? 'bg-sky-500/20 text-sky-300 font-semibold border border-sky-500/40'
                        : 'text-slate-300 hover:bg-slate-800/80'
                    }`}
                  >
                    <span>{pct}%</span>
                    <span className="text-[10px] text-slate-500 font-sans">
                      {pct === 10
                        ? '全景'
                        : pct === 50
                        ? '宽视野'
                        : pct === 100
                        ? '标准'
                        : pct === 200
                        ? '放大'
                        : pct === 300
                        ? '特写'
                        : '较宽'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 3. Mark Category Filter */}
          <div className="relative">
            <button
              onClick={() => setActivePopover((cur) => (cur === 'filter' ? null : 'filter'))}
              className={`inline-flex items-center gap-1 px-2 py-1 sm:px-2.5 rounded-lg text-[10px] sm:text-[11px] font-medium border backdrop-blur-md shadow-md transition cursor-pointer ${
                activePopover === 'filter'
                  ? 'bg-sky-600 text-white border-sky-400'
                  : 'bg-[#111622]/90 hover:bg-[#192234] text-slate-200 border-slate-700/80'
              }`}
              title="选择显示或隐藏图表上各类别的 Mark"
            >
              <SlidersHorizontal className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>
                标记({Object.values(markVisibility).filter(Boolean).length}/8)
              </span>
            </button>

            {activePopover === 'filter' && (
              <div className="fixed inset-x-3 top-32 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-1.5 sm:w-56 rounded-xl bg-[#111725]/98 backdrop-blur-md border border-slate-700/90 shadow-2xl p-2.5 space-y-2 z-50">
              <div className="flex items-center justify-between text-[10px] text-slate-400 pb-1.5 border-b border-slate-800">
                <span className="font-semibold text-slate-200">显示 / 隐藏图表 Mark</span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() =>
                      onChangeMarkVisibility({
                        intervention: true,
                        verbal: true,
                        fedRate: true,
                        bojRate: true,
                        news: true,
                        aiMoves: true,
                        notes: true,
                        dmmTrades: true,
                      })
                    }
                    className="text-sky-400 hover:text-sky-300 cursor-pointer"
                  >
                    全选
                  </button>
                  <span>·</span>
                  <button
                    onClick={() =>
                      onChangeMarkVisibility({
                        intervention: false,
                        verbal: false,
                        fedRate: false,
                        bojRate: false,
                        news: false,
                        aiMoves: false,
                        notes: false,
                        dmmTrades: false,
                      })
                    }
                    className="text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    清空
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                {(
                  [
                    { key: 'intervention', label: '汇市干预 (MOF官方)', dot: 'bg-rose-500' },
                    { key: 'dmmTrades', label: `DMM 实盘履历 (${dmmTrades.length})`, dot: 'bg-emerald-400' },
                    { key: 'verbal', label: '口头警告 / Rate Check', dot: 'bg-orange-400' },
                    { key: 'fedRate', label: '美联储 加息 / 降息', dot: 'bg-blue-500' },
                    { key: 'bojRate', label: '日本央行 加息 / 降息', dot: 'bg-fuchsia-500' },
                    { key: 'news', label: '重大财经 / 政治新闻', dot: 'bg-purple-500' },
                    { key: 'aiMoves', label: 'AI 大行情归因气泡', dot: 'bg-emerald-500' },
                    { key: 'notes', label: '个人思考笔记记号', dot: 'bg-amber-400' },
                  ] as { key: keyof MarkVisibility; label: string; dot: string }[]
                ).map((item) => {
                  const checked = markVisibility[item.key];
                  return (
                    <button
                      key={item.key}
                      onClick={() =>
                        onChangeMarkVisibility({
                          ...markVisibility,
                          [item.key]: !checked,
                        })
                      }
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs transition cursor-pointer ${
                        checked
                          ? 'bg-slate-800/80 text-slate-100 hover:bg-slate-800'
                          : 'text-slate-500 hover:bg-slate-800/40 hover:text-slate-300'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${item.dot} ${checked ? '' : 'opacity-35'}`} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                          checked
                            ? 'bg-sky-500 border-sky-400 text-white'
                            : 'border-slate-600 bg-slate-900'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-1.5 border-t border-slate-800">
                <button
                  onClick={() =>
                    onChangeMarkVisibility({
                      intervention: true,
                      verbal: true,
                      fedRate: true,
                      bojRate: true,
                      news: false,
                      aiMoves: false,
                      notes: true,
                      dmmTrades: true,
                    })
                  }
                  className="w-full py-1 rounded-md bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-[11px] text-indigo-300 font-medium cursor-pointer"
                >
                  仅看干预 + 警告 + 美日利率
                </button>
              </div>
            </div>
            )}
          </div>
        </div>

        {/* Range Start Guide Line */}
        {rangeStartX !== null && (
          <div
            className="pointer-events-none absolute top-0 bottom-7 w-0.5 bg-sky-400/80 z-20"
            style={{ left: `${rangeStartX}px` }}
          >
            <div className="absolute top-10 -translate-x-1/2 px-1.5 py-0.5 rounded bg-sky-500 text-[10px] font-semibold text-white whitespace-nowrap shadow">
              起点
            </div>
          </div>
        )}

        {/* Clear-Lane Clickable Marks Layer (zero overlap with candlesticks!) */}
        <div className="pointer-events-none absolute inset-0 z-15 overflow-hidden">
          {pins.map((pin) => {
            const isHovered = hoveredPinId === pin.id;
            return pin.compact ? (
              <button
                key={pin.id}
                onMouseEnter={() => setHoveredPinId(pin.id)}
                onMouseLeave={() => setHoveredPinId((cur) => (cur === pin.id ? null : cur))}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePinClick(pin);
                }}
                style={{ left: `${pin.x}px`, top: `${pin.badgeY}px` }}
                className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border shadow flex items-center justify-center text-[8px] font-bold transition-transform cursor-pointer ${
                  pin.compactCls
                } ${isHovered ? 'scale-150 z-30 ring-2 ring-white/80' : 'hover:scale-150'}`}
              >
                {pin.compactChar}
              </button>
            ) : (
              <button
                key={pin.id}
                onMouseEnter={() => setHoveredPinId(pin.id)}
                onMouseLeave={() => setHoveredPinId((cur) => (cur === pin.id ? null : cur))}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePinClick(pin);
                }}
                style={{ left: `${pin.x}px`, top: `${pin.badgeY}px` }}
                className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-0.5 px-1.5 h-5 rounded-md text-[10px] font-bold border shadow-md whitespace-nowrap transition-transform cursor-pointer ${
                  pin.badgeCls
                } ${isHovered ? 'scale-115 z-30 ring-2 ring-white/80' : 'hover:scale-110'}`}
              >
                {renderPinIcon(pin)}
                <span>{pin.label}</span>
              </button>
            );
          })}
        </div>

        {/* Instant Hover Preview Card for DMM Actual Trades */}
        {hoveredTradeCluster && (() => {
          const cardW = 280;
          const preferRight = hoveredTradeCluster.x < chartSize.w - cardW - 90;
          const left = preferRight
            ? Math.min(chartSize.w - cardW - 68, hoveredTradeCluster.x + 14)
            : Math.max(12, hoveredTradeCluster.x - cardW - 14);
          const top = Math.max(46, Math.min(chartSize.h - 210, hoveredTradeCluster.y - 40));
          return (
            <div
              style={{ left: `${left}px`, top: `${top}px`, width: `${cardW}px` }}
              className="pointer-events-none absolute z-40 rounded-xl bg-[#111726]/95 backdrop-blur-md border border-emerald-500/60 shadow-2xl p-3 space-y-2"
            >
              <div className="flex items-center justify-between text-[10px]">
                <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-semibold">
                  DMM FX 实盘履历 ({hoveredTradeCluster.trades.length} 笔)
                </span>
                <span className="text-sky-400">点击管理 / 删除</span>
              </div>
              <div className="space-y-1.5 max-h-40 overflow-hidden">
                {hoveredTradeCluster.trades.slice(0, 5).map((t) => {
                  const isBuy = t.side === 'buy';
                  const isClose = t.tradeType === 'close';
                  const pnl = t.settlementPnl ?? t.positionPnl;
                  return (
                    <div key={t.id} className="text-[11px] border-t border-slate-800/90 pt-1.5 first:border-t-0 first:pt-0">
                      <div className="flex items-center justify-between font-mono">
                        <span className={isClose ? ((pnl ?? 0) >= 0 ? 'text-yellow-300 font-semibold' : 'text-fuchsia-400 font-semibold') : isBuy ? 'text-sky-400 font-semibold' : 'text-orange-400 font-semibold'}>
                          {isBuy ? '買' : '売'}·{isClose ? '決済' : '新規'} @ {t.rate.toFixed(3)} ({t.lots}Lot)
                        </span>
                        {isClose && pnl !== null && (
                          <span className={pnl >= 0 ? 'text-yellow-300 font-bold' : 'text-fuchsia-400 font-bold'}>
                            {pnl >= 0 ? '+' : ''}
                            {pnl.toLocaleString('en-US')}円
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 flex items-center justify-between">
                        <span>{t.executedAt}</span>
                        {t.swap !== null && t.swap !== 0 && (
                          <span className="text-amber-300/80">Swap {t.swap >= 0 ? '+' : ''}{t.swap}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
                {hoveredTradeCluster.trades.length > 5 && (
                  <div className="text-[10px] text-slate-400">
                    还有 {hoveredTradeCluster.trades.length - 5} 笔成交，点击查看全部…
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* Collapsible Floating DMM Visible-Range Statistics Bar (bottom-left, never obscures K-lines) */}
        {dmmTrades.length > 0 && visibleTimeBounds && (() => {
          const inViewTrades = dmmTrades.filter(
            (t) => t.timestamp >= visibleTimeBounds.startSec && t.timestamp <= visibleTimeBounds.endSec
          );
          const st = computeDmmStats(inViewTrades);

          if (statsBarMode === 'collapsed') {
            return (
              <button
                onClick={() => setStatsBarMode('compact')}
                className="absolute bottom-8 left-2.5 z-25 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#111726]/90 hover:bg-[#192234] border border-sky-500/45 text-[11px] font-medium text-sky-300 shadow-lg backdrop-blur-md cursor-pointer"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>DMM 区间统计 ({st.totalCount}笔)</span>
                <ChevronUp className="w-3 h-3" />
              </button>
            );
          }

          return (
            <div className="absolute bottom-8 left-2.5 z-25 max-w-[calc(100%-80px)] rounded-xl bg-[#111726]/92 backdrop-blur-md border border-sky-500/40 shadow-2xl px-3 py-2 text-[11px] select-none">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="inline-flex items-center gap-1 font-semibold text-sky-300">
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>DMM 视野统计</span>
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {visibleTimeBounds.startDate} ~ {visibleTimeBounds.endDate}
                </span>
                <span className="font-mono text-slate-200">
                  {st.totalCount}笔 <span className="text-slate-400">({st.openCount}新/{st.closeCount}结)</span>
                </span>
                <span className={`font-mono font-bold ${st.totalSettlementPnl >= 0 ? 'text-yellow-300' : 'text-fuchsia-400'}`}>
                  {formatYen(st.totalSettlementPnl)}
                </span>
                <span className="font-mono text-sky-300">胜率 {st.winRate}%</span>
                <span className="font-mono text-indigo-300">盈亏比 {formatRatio(st.profitFactor)}</span>

                <div className="flex items-center gap-1 ml-auto">
                  <button
                    onClick={() =>
                      onOpenGeminiTradeReview({
                        startDate: visibleTimeBounds.startDate,
                        endDate: visibleTimeBounds.endDate,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 text-[10px] text-white font-semibold cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Gemini 复盘</span>
                  </button>
                  <button
                    onClick={() =>
                      onOpenDmmModal({
                        startDate: visibleTimeBounds.startDate,
                        endDate: visibleTimeBounds.endDate,
                      })
                    }
                    className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-[10px] text-sky-200 font-medium cursor-pointer"
                  >
                    详细/改日期
                  </button>
                  <button
                    onClick={() => setStatsBarMode((m) => (m === 'expanded' ? 'compact' : 'expanded'))}
                    className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                    title={statsBarMode === 'expanded' ? '收起详细指标' : '展开均笔/最大盈亏'}
                  >
                    {statsBarMode === 'expanded' ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    onClick={() => setStatsBarMode('collapsed')}
                    className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                    title="最小化统计条"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {statsBarMode === 'expanded' && (
                <div className="mt-1.5 pt-1.5 border-t border-slate-800/90 flex items-center gap-3 flex-wrap text-[10px] font-mono text-slate-300">
                  <span>
                    均笔盈亏:{' '}
                    <strong className={st.avgPnl >= 0 ? 'text-yellow-300' : 'text-fuchsia-400'}>
                      {st.closeCount > 0 ? formatYen(st.avgPnl) : '-'}
                    </strong>
                  </span>
                  <span>
                    最大单笔盈: <strong className="text-yellow-300">{formatYen(st.maxWin)}</strong>
                  </span>
                  <span>
                    最大单笔亏: <strong className="text-fuchsia-400">{formatYen(st.maxLoss)}</strong>
                  </span>
                  <span>
                    累计Swap: <strong className="text-amber-300">{formatYen(st.totalSwap)}</strong>
                  </span>
                  <span className="text-slate-500">
                    图例: <span className="text-sky-400">▲買新</span> <span className="text-orange-400">▼売新</span>{' '}
                    <span className="text-yellow-300">◆盈</span> <span className="text-fuchsia-400">◆亏</span>
                  </span>
                </div>
              )}
            </div>
          );
        })()}

        {/* Instant Hover Preview Card */}
        {hoveredPin && previewCardStyle && (() => {
          const c = hoveredPin.candle;
          const pct = ((c.close - c.open) / c.open) * 100;
          const isUp = pct >= 0;
          return (
            <div
              style={previewCardStyle}
              className="pointer-events-none absolute z-40 rounded-xl bg-[#111726]/95 backdrop-blur-md border border-slate-600/90 shadow-2xl p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-semibold text-white"
                  style={{ backgroundColor: hoveredPin.accentHex }}
                >
                  {hoveredPin.categoryLabel}
                </span>
                <span className="font-mono text-slate-400 truncate">{hoveredPin.dateStr}</span>
              </div>

              <div className="text-xs font-bold text-slate-100 leading-snug line-clamp-2">
                {hoveredPin.title}
              </div>

              <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-3">
                {hoveredPin.previewText}
              </p>

              {/* Target K-line Snapshot */}
              <div className="pt-1.5 border-t border-slate-800 flex items-center justify-between text-[10px] font-mono">
                <span className="text-slate-400">
                  对应K线: <span className="text-slate-200">{c.open.toFixed(2)} → {c.close.toFixed(2)}</span>
                </span>
                <span className={`inline-flex items-center gap-0.5 font-semibold ${isUp ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {isUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                  {isUp ? '+' : ''}
                  {pct.toFixed(2)}%
                </span>
              </div>

              <div className="text-[10px] text-sky-400/90 flex items-center justify-between">
                <span>高 {c.high.toFixed(2)} / 低 {c.low.toFixed(2)}</span>
                <span>点击展开完整详情 →</span>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Synchronized Sub-Pane: MACD */}
      {indicators.macd && (
        <div className="relative h-28 sm:h-32 border-t border-slate-800/90 shrink-0">
          <div className="pointer-events-none absolute top-1 left-2.5 z-10 text-[10px] font-mono text-slate-400 flex items-center gap-2">
            <span className="font-semibold text-slate-300">MACD(12,26,9)</span>
            <span className="text-sky-400">DIF</span>
            <span className="text-amber-400">DEA</span>
          </div>
          <div ref={macdContainerRef} className="w-full h-full" />
        </div>
      )}

      {/* Synchronized Sub-Pane: RSI */}
      {indicators.rsi && (
        <div className="relative h-24 sm:h-28 border-t border-slate-800/90 shrink-0">
          <div className="pointer-events-none absolute top-1 left-2.5 z-10 text-[10px] font-mono text-purple-300">
            RSI(14) · 70超买 / 30超卖
          </div>
          <div ref={rsiContainerRef} className="w-full h-full" />
        </div>
      )}

      {/* Synchronized Sub-Pane: ATR */}
      {indicators.atr && (
        <div className="relative h-24 sm:h-28 border-t border-slate-800/90 shrink-0">
          <div className="pointer-events-none absolute top-1 left-2.5 z-10 text-[10px] font-mono text-orange-300">
            ATR(14) · 历史波动率
          </div>
          <div ref={atrContainerRef} className="w-full h-full" />
        </div>
      )}
    </div>
  );
}
