import type {
  Candle,
  DmmTradeItem,
  MacroNewsEvent,
  TradeReviewMessage,
  TradeReviewReport,
} from '../types';
import { computeDmmStats, formatRatio } from './dmmStats';

const GEMINI_KEY_LS = 'usdjpy_gemini_api_key_v1';
const GEMINI_MODEL_LS = 'usdjpy_gemini_model_v1';

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function getStoredGeminiConfig(): { apiKey: string; model: string } {
  try {
    const savedModel = localStorage.getItem(GEMINI_MODEL_LS) || '';
    const migrated =
      !savedModel || savedModel.startsWith('gemini-2.5-') || savedModel.startsWith('gemini-1.5-')
        ? DEFAULT_GEMINI_MODEL
        : savedModel;
    return {
      apiKey: localStorage.getItem(GEMINI_KEY_LS) || '',
      model: migrated,
    };
  } catch {
    return { apiKey: '', model: DEFAULT_GEMINI_MODEL };
  }
}

export function saveStoredGeminiConfig(apiKey: string, model: string) {
  try {
    if (apiKey.trim()) localStorage.setItem(GEMINI_KEY_LS, apiKey.trim());
    else localStorage.removeItem(GEMINI_KEY_LS);
    localStorage.setItem(GEMINI_MODEL_LS, model.trim() || DEFAULT_GEMINI_MODEL);
  } catch {
    // ignore
  }
}

function buildMarketContext(candles: Candle[], startSec: number, endSec: number) {
  const slice = candles.filter((c) => c.time >= startSec - 86400 && c.time <= endSec + 86400);
  if (slice.length === 0) return null;
  const first = slice[0];
  const last = slice[slice.length - 1];
  const high = Math.max(...slice.map((c) => c.high));
  const low = Math.min(...slice.map((c) => c.low));
  const changePct = Number((((last.close - first.open) / first.open) * 100).toFixed(2));
  return {
    startPrice: first.open,
    endPrice: last.close,
    high,
    low,
    changePct,
  };
}

export function buildReviewContextPayload(params: {
  startDate: string;
  endDate: string;
  trades: DmmTradeItem[];
  candles: Candle[];
  newsEvents: MacroNewsEvent[];
  userFocus?: string;
}) {
  const { startDate, endDate, trades, candles, newsEvents, userFocus } = params;
  const startSec = Math.floor(new Date(`${startDate}T00:00:00+09:00`).getTime() / 1000);
  const endSec = Math.floor(new Date(`${endDate}T23:59:59+09:00`).getTime() / 1000);

  const stats = computeDmmStats(trades);
  const marketCtx = buildMarketContext(candles, startSec, endSec);
  const surroundingEvents = newsEvents
    .filter((e) => e.timestamp >= startSec - 5 * 86400 && e.timestamp <= endSec + 5 * 86400)
    .slice(0, 15)
    .map((e) => ({
      date: e.date,
      category: e.category,
      title: e.title,
    }));

  // Keep payload compact while preserving full chronological order (up to 160 trades)
  const orderedTrades = [...trades]
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(0, 160)
    .map((t) => ({
      orderNo: t.orderNo,
      dt: t.executedAt,
      side: t.side === 'buy' ? '買' : '売',
      type: t.tradeType === 'open' ? '新規' : '決済',
      lots: t.lots,
      rate: t.rate,
      posPnl: t.positionPnl,
      swap: t.swap,
      settlePnl: t.settlementPnl,
    }));

  return {
    pair: 'USD/JPY',
    period: `${startDate} ~ ${endDate}`,
    stats: {
      totalCount: stats.totalCount,
      openCount: stats.openCount,
      closeCount: stats.closeCount,
      totalLots: stats.totalLots,
      totalSettlementPnlYen: stats.totalSettlementPnl,
      totalSwapYen: stats.totalSwap,
      winRatePct: stats.winRate,
      profitFactor: formatRatio(stats.profitFactor),
      avgPnlYen: stats.avgPnl,
      maxWinYen: stats.maxWin,
      maxLossYen: stats.maxLoss,
    },
    marketContext: marketCtx,
    macroAndInterventionEvents: surroundingEvents,
    trades: orderedTrades,
    userFocus: userFocus || '请全面复盘我在这段区间的操作：成功之处、不足之处，以及入场时机、止盈止损、加仓节奏方面的具体可执行改善建议。',
  };
}

export async function runGeminiTradeReview(params: {
  apiKey: string;
  model: string;
  startDate: string;
  endDate: string;
  trades: DmmTradeItem[];
  candles: Candle[];
  newsEvents: MacroNewsEvent[];
  userFocus?: string;
}): Promise<TradeReviewReport> {
  const payload = buildReviewContextPayload(params);

  const systemPrompt = `你是一位拥有 15 年实战经验的外汇交易教练与 USD/JPY 专业复盘导师。
请严格根据用户提供的真实 DMM FX 交易履历、区间统计指标、同期美元/日元走势和官方汇市干预/央行事件，做出客观、犀利、具体、有数据支撑的操作复盘。
请严格输出合法的 JSON（不要输出 markdown 代码块包裹），字段如下：
{
  "overallScore": 78,
  "overallVerdict": "1-2句精准总评，指出核心特征",
  "strengths": [
    "成功之处1（引用具体日期、成交价位或盈亏/Swap数据）",
    "成功之处2",
    "成功之处3"
  ],
  "weaknesses": [
    "不足之处1（直指问题：如逆势密集加仓、追高建仓、止盈过早、未防干预等，引用具体日期/价格）",
    "不足之处2",
    "不足之处3"
  ],
  "improvements": [
    "可执行改善建议1（具体到入场规则、止损点数、分批加仓间距或仓位上限）",
    "可执行改善建议2",
    "可执行改善建议3"
  ],
  "keyTrades": [
    {
      "label": "最漂亮的一笔 / 最需反思的一笔",
      "tradeRef": "日期 + 买卖/点位/盈亏",
      "orderNo": "对应的 orderNo（从提供的 trades 中原样复制）",
      "executedAt": "对应的 dt（如 2026/05/14 11:08:27）",
      "rate": 157.916,
      "comment": "具体点评与更好的替代做法"
    }
  ],
  "nextChecklist": [
    "下次开仓前检查项1",
    "下次开仓前检查项2",
    "下次开仓前检查项3"
  ]
}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model || DEFAULT_GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(params.apiKey.trim())}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(payload, null, 2) }] }],
      generationConfig: {
        temperature: 0.35,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(35000),
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson?.error?.message || `Gemini API 调用失败 (HTTP ${res.status})`);
  }

  const json = await res.json();
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini 返回内容为空，请重试');

  const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned) as Partial<TradeReviewReport>;

  return {
    overallScore: typeof parsed.overallScore === 'number' ? Math.max(0, Math.min(100, Math.round(parsed.overallScore))) : 75,
    overallVerdict: parsed.overallVerdict || '已完成本区间实盘复盘分析。',
    strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
    weaknesses: Array.isArray(parsed.weaknesses) ? parsed.weaknesses : [],
    improvements: Array.isArray(parsed.improvements) ? parsed.improvements : [],
    keyTrades: Array.isArray(parsed.keyTrades) ? parsed.keyTrades : [],
    nextChecklist: Array.isArray(parsed.nextChecklist) ? parsed.nextChecklist : [],
  };
}

export async function followUpGeminiTradeReview(params: {
  apiKey: string;
  model: string;
  startDate: string;
  endDate: string;
  trades: DmmTradeItem[];
  candles: Candle[];
  newsEvents: MacroNewsEvent[];
  report: TradeReviewReport;
  history: TradeReviewMessage[];
  question: string;
}): Promise<string> {
  const payload = buildReviewContextPayload({
    startDate: params.startDate,
    endDate: params.endDate,
    trades: params.trades,
    candles: params.candles,
    newsEvents: params.newsEvents,
  });

  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [
    {
      role: 'user',
      parts: [
        {
          text: `以下是我在 ${params.startDate} ~ ${params.endDate} 的 USD/JPY DMM 实盘数据与背景：\n${JSON.stringify(payload)}`,
        },
      ],
    },
    {
      role: 'model',
      parts: [{ text: `我已生成初版复盘报告：\n${JSON.stringify(params.report)}` }],
    },
  ];

  for (const m of params.history) {
    contents.push({
      role: m.role,
      parts: [{ text: m.text }],
    });
  }

  contents.push({
    role: 'user',
    parts: [{ text: params.question }],
  });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model || DEFAULT_GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(params.apiKey.trim())}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: {
        parts: [
          {
            text: '你是一位资深 USD/JPY 外汇交易教练。请结合用户的真实逐笔成交记录、价格点位和同期汇市事件，用清晰、简洁、可落地的中文回答用户的追问。',
          },
        ],
      },
      contents,
      generationConfig: { temperature: 0.4 },
    }),
    signal: AbortSignal.timeout(35000),
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson?.error?.message || `Gemini 追问失败 (HTTP ${res.status})`);
  }

  const json = await res.json();
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini 未返回有效内容');
  return text.trim();
}

// Built-in quantitative fallback if user wants to preview without an API key
export function buildBuiltinTradeReview(params: {
  startDate: string;
  endDate: string;
  trades: DmmTradeItem[];
  candles: Candle[];
  newsEvents: MacroNewsEvent[];
}): TradeReviewReport {
  const stats = computeDmmStats(params.trades);
  const openRatio = stats.totalCount > 0 ? Math.round((stats.openCount / stats.totalCount) * 100) : 0;
  const score = Math.max(
    40,
    Math.min(
      95,
      Math.round(
        55 +
          (stats.totalSettlementPnl > 0 ? 15 : -10) +
          (stats.winRate >= 65 ? 12 : stats.winRate >= 50 ? 5 : -8) +
          (stats.totalSwap > 0 ? 5 : 0)
      )
    )
  );

  const strengths: string[] = [];
  if (stats.totalSettlementPnl > 0) {
    strengths.push(
      `本区间（${params.startDate} ~ ${params.endDate}）实现净盈利 +${stats.totalSettlementPnl.toLocaleString('en-US')} 円，整体保持正期望收益。`
    );
  }
  if (stats.winRate >= 60 && stats.closeCount > 0) {
    strengths.push(`平仓胜率达到 ${stats.winRate}%（${stats.winCount} 盈 / ${stats.lossCount} 亏），止盈执行较为果断。`);
  }
  if (stats.totalSwap > 0) {
    strengths.push(`有效利用了美元/日元正向隔夜息，累计斩获スワップ +${stats.totalSwap.toLocaleString('en-US')} 円，显著增厚了最终结算收益。`);
  }
  if (strengths.length === 0) {
    strengths.push(`在 ${params.startDate} ~ ${params.endDate} 共执行 ${stats.totalCount} 笔操作，保留了完整的实盘数据用于结构化复盘。`);
  }

  const weaknesses: string[] = [];
  if (openRatio >= 65 && stats.openCount > stats.closeCount + 5) {
    weaknesses.push(
      `新建仓占比偏高（新規 ${stats.openCount} 笔 vs 決済 ${stats.closeCount} 笔），可能存在连续分批加仓但未及时减仓/风控的敞口堆积风险。`
    );
  }
  if (stats.maxLoss !== null && stats.maxWin !== null && Math.abs(stats.maxLoss) > stats.maxWin * 0.5) {
    weaknesses.push(`单笔最大亏损 ${stats.maxLoss.toLocaleString('en-US')} 円占单笔最大盈利比例偏高，需警惕单次极端波动侵蚀利润。`);
  }
  weaknesses.push('（提示：填入免费的 Gemini API Key 后，可解锁针对每一笔具体日期、成交价位、日本汇市干预时点的逐笔深度 AI 诊断与多轮追问。）');

  const improvements: string[] = [
    '控制同日加仓节奏：设定明确的加仓间距（如每回撤 0.5–1.0 円才允许补仓）与单日最大开仓手数上限。',
    '高位警惕干预风险：在 USD/JPY 接近 158–162 等日本财务省警戒区时，缩短持仓周期或采用移动止盈保护浮盈。',
    '为每笔逆势抄底单设置硬性止损线，避免将短线单被动拖成重仓长线扛单。',
  ];

  const sortedClosed = [...params.trades]
    .filter((t) => t.tradeType === 'close' && (t.settlementPnl ?? t.positionPnl) !== null)
    .sort((a, b) => (b.settlementPnl ?? b.positionPnl ?? 0) - (a.settlementPnl ?? a.positionPnl ?? 0));

  const keyTrades: TradeReviewReport['keyTrades'] = [];
  if (sortedClosed[0]) {
    const best = sortedClosed[0];
    const pnl = best.settlementPnl ?? best.positionPnl ?? 0;
    keyTrades.push({
      label: '本区间最佳平仓',
      tradeRef: `${best.executedAt} · ${best.side === 'buy' ? '買' : '売'}決済 @ ${best.rate} (${pnl >= 0 ? '+' : ''}${pnl.toLocaleString('en-US')}円)`,
      orderNo: best.orderNo,
      executedAt: best.executedAt,
      rate: best.rate,
      timestamp: best.timestamp,
      comment: '单笔贡献了显著正向收益（含隔夜息累积），说明顺势持仓耐心带来了丰厚回报。',
    });
  }
  const worst = sortedClosed[sortedClosed.length - 1];
  if (worst && worst !== sortedClosed[0]) {
    const pnl = worst.settlementPnl ?? worst.positionPnl ?? 0;
    keyTrades.push({
      label: '本区间最需反思',
      tradeRef: `${worst.executedAt} · ${worst.side === 'buy' ? '買' : '売'}決済 @ ${worst.rate} (${pnl >= 0 ? '+' : ''}${pnl.toLocaleString('en-US')}円)`,
      orderNo: worst.orderNo,
      executedAt: worst.executedAt,
      rate: worst.rate,
      timestamp: worst.timestamp,
      comment: '建议点击「定位到图表」查看该笔入场与出场 K 线，检查是否出现在急涨追高或消息面剧烈波动时段。',
    });
  }

  return {
    overallScore: score,
    overallVerdict: `内置量化初评：本区间共 ${stats.totalCount} 笔操作（结算 ${stats.closeCount} 笔，胜率 ${stats.winRate}%，盈亏比 ${formatRatio(stats.profitFactor)}），净结算 ${stats.totalSettlementPnl >= 0 ? '+' : ''}${stats.totalSettlementPnl.toLocaleString('en-US')} 円。`,
    strengths,
    weaknesses,
    improvements,
    keyTrades,
    nextChecklist: [
      '开仓前确认当日及本周是否有美日央行议息、CPI/非农或财务省高位口头警告。',
      '单日同方向分批加仓不超过预设手数上限，避免在狭窄区间内密集堆仓。',
      '每次平仓后用图表「打点记笔记」记录当时离场理由，持续积累个人交易规则。',
    ],
  };
}
