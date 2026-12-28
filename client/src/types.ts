export type Timeframe = '15m' | '1h' | '4h' | '1d' | '1wk' | '1mo';

export interface Candle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface MarketResponse {
  symbol: string;
  source: string;
  timeframe: Timeframe;
  currency: string;
  lastPrice: number | null;
  prevClose: number | null;
  change: number;
  changePct: number;
  updatedAt: number;
  fromCache?: boolean;
  staleWarning?: string;
  candles: Candle[];
}

export interface ImpactFactor {
  id?: string;
  rank: number;
  priority: string;
  category: string;
  date?: string;
  title: string;
  detail: string;
  timingLabel: string;
  relevanceScore: number;
  timingScore: number;
  priorityScore: number;
}

export interface DeepAnalysisPayload {
  coreThesis: string;
  technicalContext: string;
  marketMechanism: string;
  keyLessons: string[];
  followUpAnswer?: string | null;
  llmFallbackNote?: string;
  stats?: {
    bars: number;
    open: number;
    close: number;
    high: number;
    low: number;
    amplitudePct: number;
    rsi14: number | null;
    ma20: number | null;
    ma60: number | null;
  };
}

export interface AnalysisItem {
  id: string;
  type: 'auto' | 'custom';
  timeframe: Timeframe;
  startTime: number;
  endTime: number;
  anchorTime: number;
  direction: 'up' | 'down';
  priceStart: number;
  priceEnd: number;
  changePct: number;
  title: string;
  summary: string;
  factors: ImpactFactor[];
  deepAnalysis: DeepAnalysisPayload | null;
  userPrompt: string | null;
  source: 'builtin' | 'llm';
  createdAt: number;
  updatedAt: number;
}

export type NoteSentiment = 'bullish' | 'bearish' | 'neutral' | 'review';

export interface NoteItem {
  id: string;
  timeframe: string;
  anchorTime: number;
  anchorPrice: number;
  title: string;
  content: string;
  sentiment: NoteSentiment;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface IndicatorConfig {
  ma: boolean;
  ema: boolean;
  boll: boolean;
  macd: boolean;
  rsi: boolean;
  atr: boolean;
}

export interface SettingsState {
  aiProvider: string;
  aiModel: string;
  aiBaseUrl: string;
  hasApiKey: boolean;
}

export interface NetworkInfo {
  port: number;
  localUrl: string;
  lanUrls: string[];
  supportedTimeframes: Timeframe[];
}

export type MarkGroup = 'intervention' | 'verbal' | 'fedRate' | 'bojRate' | 'news';

export interface MarkVisibility {
  intervention: boolean;
  verbal: boolean;
  fedRate: boolean;
  bojRate: boolean;
  news: boolean;
  aiMoves: boolean;
  notes: boolean;
  dmmTrades: boolean;
}

export interface MacroNewsEvent {
  id: string;
  date: string;
  timestamp: number;
  markGroup?: MarkGroup;
  category: string;
  title: string;
  detail: string;
  bias: 'up' | 'down' | 'neutral';
  baseImpact: number;
  interventionAction?: 'buy_jpy' | 'sell_jpy';
  interventionLabel?: string;
  amount100mYen?: number;
  officialSource?: string;
  verbalType?: 'warning' | 'rate_check';
  verbalLabel?: string;
  rateAction?: 'hike' | 'cut';
  rateLabel?: string;
  newRate?: string;
}

export type DrawingTool = 'none' | 'trend' | 'hline' | 'vline' | 'rect';

export interface DrawingItem {
  id: string;
  timeframe: string;
  tool: Exclude<DrawingTool, 'none'>;
  color: string;
  p1Time: number;
  p1Price: number;
  p2Time: number | null;
  p2Price: number | null;
  label: string | null;
  createdAt: number;
}

export interface DmmTradeItem {
  id: string;
  orderNo: string;
  pair: string;
  side: 'buy' | 'sell';
  tradeType: 'open' | 'close';
  lots: number;
  rate: number;
  positionPnl: number | null;
  swap: number | null;
  settlementPnl: number | null;
  executedAt: string;
  timestamp: number; // unix seconds
  createdAt?: number;
}

export interface KeyTradeItem {
  label: string;
  tradeRef: string;
  comment: string;
  orderNo?: string;
  executedAt?: string;
  rate?: number;
  timestamp?: number;
}

export interface HighlightedTradeTarget {
  timestamp: number;
  rate: number;
  label: string;
  executedAt?: string;
  side?: 'buy' | 'sell';
  tradeType?: 'open' | 'close';
}

export interface TradeReviewReport {
  overallScore: number;
  overallVerdict: string;
  strengths: string[];
  weaknesses: string[];
  improvements: string[];
  keyTrades: KeyTradeItem[];
  nextChecklist: string[];
}

export interface TradeReviewMessage {
  role: 'user' | 'model';
  text: string;
  createdAt: number;
}

export interface TradeReviewRecord {
  id: string;
  startDate: string;
  endDate: string;
  tradeCount: number;
  settlementPnl: number;
  winRate: number;
  userFocus?: string;
  model: string;
  source: 'gemini' | 'builtin';
  report: TradeReviewReport;
  messages: TradeReviewMessage[];
  createdAt: number;
  updatedAt: number;
}
