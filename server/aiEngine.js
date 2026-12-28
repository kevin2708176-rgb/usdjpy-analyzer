import crypto from 'node:crypto';
import { MACRO_EVENTS } from './macroEvents.js';
import { getAllSettings } from './db.js';

function formatDate(unixSec) {
  const d = new Date(unixSec * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateTime(unixSec) {
  const d = new Date(unixSec * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function parseDateSec(dateStr) {
  return Math.floor(new Date(`${dateStr}T00:00:00Z`).getTime() / 1000);
}

function calcRSI(candles, period = 14) {
  if (candles.length < period + 1) return null;
  let gains = 0;
  let losses = 0;
  for (let i = candles.length - period; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff > 0) gains += diff;
    else losses -= diff;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

function calcSMA(candles, period) {
  if (candles.length < period) return null;
  let sum = 0;
  for (let i = candles.length - period; i < candles.length; i++) {
    sum += candles[i].close;
  }
  return Number((sum / period).toFixed(3));
}

function getTimingEvaluation(eventSec, startTime, endTime, timeframe) {
  const daySec = 86400;
  const windowPad = timeframe === '1mo' ? 35 * daySec : timeframe === '1wk' ? 21 * daySec : 12 * daySec;
  if (eventSec < startTime - windowPad || eventSec > endTime + Math.floor(windowPad * 0.5)) {
    return null;
  }

  const span = Math.max(endTime - startTime, daySec);
  if (eventSec >= startTime - 2 * daySec && eventSec <= startTime + Math.max(span * 0.35, 3 * daySec)) {
    return { timingScore: 96, timingLabel: '行情引爆点（启动初期）' };
  }
  if (eventSec > startTime && eventSec <= endTime) {
    return { timingScore: 88, timingLabel: '事中加速/延续催化' };
  }
  if (eventSec < startTime) {
    const daysBefore = Math.max(1, Math.round((startTime - eventSec) / daySec));
    const score = Math.max(62, 90 - daysBefore * 3);
    return { timingScore: score, timingLabel: `事前预期发酵（提前 ${daysBefore} 天）` };
  }
  const daysAfter = Math.max(1, Math.round((eventSec - endTime) / daySec));
  const score = Math.max(55, 78 - daysAfter * 4);
  return { timingScore: score, timingLabel: `尾段确认/余波（滞后 ${daysAfter} 天）` };
}

function scoreAndRankFactors(startTime, endTime, direction, priceStart, priceEnd, changePct, rangeCandles, allCandles, timeframe) {
  const factors = [];

  for (const evt of MACRO_EVENTS) {
    const evtSec = parseDateSec(evt.date);
    const timing = getTimingEvaluation(evtSec, startTime, endTime, timeframe);
    if (!timing) continue;

    let relevanceScore = evt.baseImpact;
    if (evt.bias === direction) {
      relevanceScore = Math.min(99, relevanceScore + 5);
    } else if (evt.bias === 'neutral') {
      relevanceScore = Math.max(65, relevanceScore - 4);
    } else {
      // Opposite bias can still be a "buy rumor sell fact" or reversal catalyst, slightly lower score
      relevanceScore = Math.max(58, relevanceScore - 16);
    }

    const priorityScore = Math.round(relevanceScore * 0.6 + timing.timingScore * 0.4);
    factors.push({
      id: evt.id,
      date: evt.date,
      category: evt.category,
      title: evt.title,
      detail: evt.detail,
      timingLabel: timing.timingLabel,
      relevanceScore,
      timingScore: timing.timingScore,
      priorityScore,
      priority: priorityScore >= 88 ? 'P0 核心驱动' : priorityScore >= 76 ? 'P1 重要催化' : 'P2 次要背景',
    });
  }

  // Add psychological / key level & technical factor
  const hi = Math.max(...rangeCandles.map((c) => c.high));
  const lo = Math.min(...rangeCandles.map((c) => c.low));
  const keyLevels = [130, 135, 140, 145, 150, 152, 155, 160];
  const crossedLevels = keyLevels.filter((lvl) => lo <= lvl && hi >= lvl);

  if (crossedLevels.length > 0) {
    const levelStr = crossedLevels.join(' / ');
    const rel = Math.abs(changePct) >= 3 ? 84 : 74;
    const tim = 82;
    const pScore = Math.round(rel * 0.6 + tim * 0.4);
    factors.push({
      id: `tech-level-${startTime}`,
      date: formatDate(endTime),
      category: '技术面/关键关口',
      title: `突破/击穿 ${levelStr} 整数心理关口，触发程序化与止损盘共振`,
      detail: `区间波动覆盖 ${lo.toFixed(2)} - ${hi.toFixed(2)}，触及市场高度关注的 ${levelStr} 关口，往往伴随期权障碍（Barrier Option）与杠杆资金踩踏。`,
      timingLabel: '事中技术放大器',
      relevanceScore: rel,
      timingScore: tim,
      priorityScore: pScore,
      priority: pScore >= 88 ? 'P0 核心驱动' : pScore >= 76 ? 'P1 重要催化' : 'P2 次要背景',
    });
  }

  // Add US-JP yield / carry trade structural factor if few macro events matched (e.g. recent 1h/15m window)
  if (factors.length < 2) {
    const isUp = direction === 'up';
    const rel = 80;
    const tim = 78;
    const pScore = Math.round(rel * 0.6 + tim * 0.4);
    factors.push({
      id: `macro-carry-${startTime}`,
      date: formatDate(startTime),
      category: '财经/利差与资金面',
      title: isUp
        ? '美日利差预期走阔与套息买盘（Carry Trade）主导美元走强'
        : '美债收益率回落或避险情绪升温，引发日元空头回补与套息平仓',
      detail: isUp
        ? `该时段 USD/JPY 从 ${priceStart.toFixed(2)} 升至 ${priceEnd.toFixed(2)}（+${changePct.toFixed(2)}%），反映市场对美联储维持相对高利率及日本温和收紧节奏的定价。`
        : `该时段 USD/JPY 从 ${priceStart.toFixed(2)} 回落至 ${priceEnd.toFixed(2)}（${changePct.toFixed(2)}%），通常与美债利率下行、美国数据走弱或日方汇市警戒升温有关。`,
      timingLabel: '区间背景驱动',
      relevanceScore: rel,
      timingScore: tim,
      priorityScore: pScore,
      priority: pScore >= 88 ? 'P0 核心驱动' : pScore >= 76 ? 'P1 重要催化' : 'P2 次要背景',
    });
  }

  factors.sort((a, b) => b.priorityScore - a.priorityScore);
  return factors.slice(0, 5).map((f, idx) => ({
    ...f,
    rank: idx + 1,
    priority: idx === 0 && f.priorityScore >= 82 ? 'P0 核心驱动' : idx <= 1 || f.priorityScore >= 75 ? 'P1 重要催化' : 'P2 次要背景',
  }));
}

export function detectAutoMajorMoves(candles, timeframe = '1d') {
  if (!candles || candles.length < 15) return [];

  const cfgMap = {
    '15m': { window: 12, minPct: 0.75, minGap: 24, maxEvents: 8 },
    '1h': { window: 18, minPct: 1.4, minGap: 36, maxEvents: 8 },
    '4h': { window: 12, minPct: 2.0, minGap: 20, maxEvents: 8 },
    '1d': { window: 10, minPct: 3.4, minGap: 22, maxEvents: 10 },
    '1wk': { window: 6, minPct: 4.8, minGap: 10, maxEvents: 10 },
    '1mo': { window: 4, minPct: 6.5, minGap: 6, maxEvents: 8 },
  };
  const cfg = cfgMap[timeframe] || cfgMap['1d'];

  const candidates = [];
  for (let i = cfg.window; i < candles.length; i++) {
    const startCandle = candles[i - cfg.window];
    const endCandle = candles[i];
    const pct = ((endCandle.close - startCandle.open) / startCandle.open) * 100;
    const absPct = Math.abs(pct);

    if (absPct >= cfg.minPct) {
      // Refine exact peak/trough within window
      let extremeIdx = i;
      let extremePrice = endCandle.close;
      for (let j = i - cfg.window + 1; j <= i; j++) {
        if (pct > 0 && candles[j].high > extremePrice) {
          extremePrice = candles[j].high;
          extremeIdx = j;
        } else if (pct < 0 && candles[j].low < extremePrice) {
          extremePrice = candles[j].low;
          extremeIdx = j;
        }
      }
      candidates.push({
        startIdx: i - cfg.window,
        endIdx: extremeIdx,
        absPct,
        pct,
      });
    }
  }

  // Greedy non-maximum suppression so markers are well-spaced
  candidates.sort((a, b) => b.absPct - a.absPct);
  const selected = [];
  for (const c of candidates) {
    const overlaps = selected.some((s) => Math.abs(s.endIdx - c.endIdx) < cfg.minGap);
    if (!overlaps) {
      selected.push(c);
    }
    if (selected.length >= cfg.maxEvents) break;
  }

  selected.sort((a, b) => a.startIdx - b.startIdx);

  return selected.map((seg) => {
    const startC = candles[seg.startIdx];
    const endC = candles[seg.endIdx];
    const slice = candles.slice(seg.startIdx, seg.endIdx + 1);
    const direction = seg.pct >= 0 ? 'up' : 'down';
    const changePct = Number(seg.pct.toFixed(2));
    const factors = scoreAndRankFactors(
      startC.time,
      endC.time,
      direction,
      startC.open,
      endC.close,
      changePct,
      slice,
      candles,
      timeframe
    );

    const topFactor = factors[0];
    const moveLabel = direction === 'up' ? '强势拉升' : '急剧下挫';
    const title = topFactor
      ? `${moveLabel} ${changePct > 0 ? '+' : ''}${changePct}% · ${topFactor.title.slice(0, 26)}${topFactor.title.length > 26 ? '…' : ''}`
      : `USD/JPY ${moveLabel} ${changePct > 0 ? '+' : ''}${changePct}%`;

    const summary = `在 ${formatDate(startC.time)} 至 ${formatDate(endC.time)} 期间，USD/JPY 从 ${startC.open.toFixed(2)} 变动至 ${endC.close.toFixed(2)}（${changePct > 0 ? '+' : ''}${changePct}%）。AI 初步归因认为，核心主导因素为【${topFactor?.category || '宏观与技术共振'}】${topFactor?.title || ''}，按相关性与出现时机共排序出 ${factors.length} 项影响因子。`;

    return {
      id: `auto-${timeframe}-${startC.time}-${endC.time}`,
      type: 'auto',
      timeframe,
      startTime: startC.time,
      endTime: endC.time,
      anchorTime: endC.time,
      direction,
      priceStart: startC.open,
      priceEnd: endC.close,
      changePct,
      title,
      summary,
      factors,
      deepAnalysis: null,
      userPrompt: null,
      source: 'builtin',
    };
  });
}

function buildBuiltinDeepAnalysis(rangeCandles, allCandles, startIdx, endIdx, factors, direction, changePct, userPrompt, timeframe) {
  const startC = rangeCandles[0];
  const endC = rangeCandles[rangeCandles.length - 1];
  const high = Math.max(...rangeCandles.map((c) => c.high));
  const low = Math.min(...rangeCandles.map((c) => c.low));
  const amplitudePct = Number((((high - low) / startC.open) * 100).toFixed(2));
  const prefixCandles = allCandles.slice(0, endIdx + 1);
  const rsi14 = calcRSI(prefixCandles, 14);
  const ma20 = calcSMA(prefixCandles, 20);
  const ma60 = calcSMA(prefixCandles, 60);

  const topFactor = factors[0];
  const secondFactor = factors[1];
  const isUp = direction === 'up';

  const coreThesis = `【区间深度复盘】${formatDateTime(startC.time)} 至 ${formatDateTime(endC.time)}（共 ${rangeCandles.length} 根 ${timeframe} K线），USD/JPY ${isUp ? '累计上涨' : '累计下跌'} ${Math.abs(changePct).toFixed(2)}%（${startC.open.toFixed(3)} → ${endC.close.toFixed(3)}，区间最大振幅 ${amplitudePct}%）。主导逻辑是「${topFactor?.title || '美日利差与资金面重定价'}」${secondFactor ? `，并与「${secondFactor.title}」形成先后催化共振` : ''}。`;

  const techParts = [];
  techParts.push(`区间最高 ${high.toFixed(3)}、最低 ${low.toFixed(3)}，振幅 ${amplitudePct}%。`);
  if (rsi14 !== null) {
    const rsiDesc = rsi14 >= 70 ? '进入超买区，动能强劲但短线存在获利回吐压力' : rsi14 <= 30 ? '进入超卖区，恐慌抛售释放后易现技术反抽' : '处于中性动能区间，趋势延续性较好';
    techParts.push(`区间末段 RSI(14) = ${rsi14}（${rsiDesc}）。`);
  }
  if (ma20 !== null && ma60 !== null) {
    const trendDesc = endC.close > ma20 && ma20 > ma60
      ? '多头排列（汇价站稳 MA20 与 MA60 上方）'
      : endC.close < ma20 && ma20 < ma60
      ? '空头排列（汇价受制于 MA20 与 MA60 下方）'
      : '均线交织/趋势切换阶段';
    techParts.push(`均线结构：MA20=${ma20.toFixed(2)}，MA60=${ma60.toFixed(2)}，呈现${trendDesc}。`);
  }

  const marketMechanism = isUp
    ? '传导机制：美元/日元上行核心依赖「美债收益率走高 / 美联储偏鹰」与「日本央行维持温和宽松」带来的利差扩张，吸引全球套息交易（Carry Trade）借入低息日元买入高息美元资产；当汇价逼近 150-160 区域时，需密切警惕日本财务省口头警示与突袭干预风险。'
    : '传导机制：美元/日元快速下行通常由三股力量叠加驱动——① 美债收益率回落或美联储降息预期升温收窄美日利差；② 日本央行鹰派加息/调整 YCC 或财务省直接抛售美元干预；③ 拥挤的日元空头触发止损，引发全球套息交易（Carry Trade）集中平仓，导致下跌斜率往往比上涨更陡峭。';

  const keyLessons = [
    `优先级排序验证：本段行情中 P0 级核心因子（${topFactor?.category || '核心驱动'}）决定了大方向，次级因子决定了波动斜率与入场时机。`,
    isUp
      ? '顺势做多 USD/JPY 时，需同步盯紧美债 10Y 收益率与日本财务省官员在整数关口的表态。'
      : 'USD/JPY 的急跌行情往往伴随高波动与流动性缺口，单边反转初期切忌盲目左侧抄底。',
    '建议在图表该区间打上「思考笔记」小记号，记录你当时的判断与市场实际走法的预期差。',
  ];

  const followUpAnswer = userPrompt
    ? `针对你的追问「${userPrompt}」：结合该时段量价结构（涨跌 ${changePct > 0 ? '+' : ''}${changePct}%、振幅 ${amplitudePct}%）及周边事件时间轴，首要关注点是【${topFactor?.timingLabel || '区间主线'}】的「${topFactor?.title || '利差与资金面驱动'}」（综合优先级 ${topFactor?.priorityScore || 85}/100）。如需接入更广泛的实时互联网财经新闻检索与自由问答，可在右上角「AI 设置」填入 Gemini 或 OpenAI 兼容 API Key 开启实时大模型深度推理。`
    : null;

  return {
    coreThesis,
    technicalContext: techParts.join(' '),
    marketMechanism,
    keyLessons,
    followUpAnswer,
    stats: {
      bars: rangeCandles.length,
      open: startC.open,
      close: endC.close,
      high,
      low,
      amplitudePct,
      rsi14,
      ma20,
      ma60,
    },
  };
}

async function callLiveLLM(settings, promptPayload) {
  const provider = settings.aiProvider || (process.env.GEMINI_API_KEY ? 'gemini' : process.env.OPENAI_API_KEY ? 'openai' : null);
  const apiKey = settings.aiApiKey || (provider === 'gemini' ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY);
  if (!provider || !apiKey) return null;

  const systemInstruction = `你是一位资深外汇宏观策略师与量化复盘专家，专精美元兑日元（USD/JPY）历史行情归因分析。
请严格输出合法的 JSON 对象（不要包含 markdown 代码块标记），结构如下：
{
  "title": "不超过32字的精炼标题",
  "summary": "2-3句话核心总结",
  "coreThesis": "深度归因结论（120-220字）",
  "technicalContext": "结合给定技术指标和价格结构的分析（80-150字）",
  "marketMechanism": "美日利差、央行政策预期、套息交易与避险资金传导机制（100-180字）",
  "factors": [
    {
      "rank": 1,
      "priority": "P0 核心驱动 | P1 重要催化 | P2 次要背景",
      "category": "财经/货币政策 | 财经/宏观数据 | 财经/外汇干预 | 政治/选举与政局 | 政治/地缘与贸易 | 技术面/关键关口",
      "date": "YYYY-MM-DD",
      "title": "事件或因子名称",
      "detail": "具体影响机制说明（50-100字）",
      "timingLabel": "行情引爆点 | 事前预期发酵 | 事中加速催化 | 尾段确认",
      "relevanceScore": 95,
      "timingScore": 92,
      "priorityScore": 94
    }
  ],
  "keyLessons": ["复盘启示1", "复盘启示2", "复盘启示3"],
  "followUpAnswer": "针对用户追问的详细回答，若用户未提问则为 null"
}`;

  const userMessage = JSON.stringify(promptPayload, null, 2);

  if (provider === 'gemini') {
    const model = settings.aiModel || 'gemini-3.5-flash-lite';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        generationConfig: {
          temperature: 0.3,
          responseMimeType: 'application/json',
        },
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) {
      throw new Error(`Gemini API HTTP ${res.status}`);
    }
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error('Gemini returned empty response');
    return JSON.parse(text);
  }

  // OpenAI-compatible
  const baseUrl = (settings.aiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = settings.aiModel || 'gpt-4o-mini';
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: userMessage },
      ],
    }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) {
    throw new Error(`OpenAI API HTTP ${res.status}`);
  }
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content;
  if (!text) throw new Error('OpenAI returned empty response');
  return JSON.parse(text);
}

export async function runDeepAnalysis({ candles, timeframe, startTime, endTime, userPrompt, existingId }) {
  const minT = Math.min(startTime, endTime);
  const maxT = Math.max(startTime, endTime);

  let startIdx = candles.findIndex((c) => c.time >= minT);
  if (startIdx < 0) startIdx = 0;
  let endIdx = candles.length - 1;
  for (let i = candles.length - 1; i >= 0; i--) {
    if (candles[i].time <= maxT) {
      endIdx = i;
      break;
    }
  }
  if (endIdx < startIdx) endIdx = startIdx;

  const rangeCandles = candles.slice(startIdx, endIdx + 1);
  const startC = rangeCandles[0];
  const endC = rangeCandles[rangeCandles.length - 1];
  const changePct = Number((((endC.close - startC.open) / startC.open) * 100).toFixed(2));
  const direction = changePct >= 0 ? 'up' : 'down';

  const builtinFactors = scoreAndRankFactors(
    startC.time,
    endC.time,
    direction,
    startC.open,
    endC.close,
    changePct,
    rangeCandles,
    candles,
    timeframe
  );

  const builtinDeep = buildBuiltinDeepAnalysis(
    rangeCandles,
    candles,
    startIdx,
    endIdx,
    builtinFactors,
    direction,
    changePct,
    userPrompt,
    timeframe
  );

  let finalTitle = `深度分析 (${formatDate(startC.time)} ~ ${formatDate(endC.time)}) ${changePct > 0 ? '+' : ''}${changePct}%`;
  let finalSummary = builtinDeep.coreThesis;
  let finalFactors = builtinFactors;
  let finalDeep = builtinDeep;
  let source = 'builtin';

  const settings = getAllSettings();
  try {
    const llmResult = await callLiveLLM(settings, {
      pair: 'USD/JPY',
      timeframe,
      startDate: formatDateTime(startC.time),
      endDate: formatDateTime(endC.time),
      priceStart: startC.open,
      priceEnd: endC.close,
      changePct,
      stats: builtinDeep.stats,
      referenceMacroEvents: builtinFactors,
      userQuestion: userPrompt || '请对该段历史行情进行深度财经、政治事件归因，并按相关度与出现时机标明影响因子优先级。',
    });

    if (llmResult && llmResult.coreThesis) {
      finalTitle = llmResult.title || finalTitle;
      finalSummary = llmResult.summary || llmResult.coreThesis;
      if (Array.isArray(llmResult.factors) && llmResult.factors.length > 0) {
        finalFactors = llmResult.factors;
      }
      finalDeep = {
        coreThesis: llmResult.coreThesis,
        technicalContext: llmResult.technicalContext || builtinDeep.technicalContext,
        marketMechanism: llmResult.marketMechanism || builtinDeep.marketMechanism,
        keyLessons: Array.isArray(llmResult.keyLessons) ? llmResult.keyLessons : builtinDeep.keyLessons,
        followUpAnswer: llmResult.followUpAnswer || null,
        stats: builtinDeep.stats,
      };
      source = 'llm';
    }
  } catch (err) {
    finalDeep.llmFallbackNote = `实时大模型调用失败（${err.message}），已自动使用内置量化与宏观归因引擎生成报告。`;
  }

  return {
    id: existingId || `custom-${crypto.randomUUID().slice(0, 8)}`,
    type: existingId && existingId.startsWith('auto-') ? 'auto' : 'custom',
    timeframe,
    startTime: startC.time,
    endTime: endC.time,
    anchorTime: endC.time,
    direction,
    priceStart: startC.open,
    priceEnd: endC.close,
    changePct,
    title: finalTitle,
    summary: finalSummary,
    factors: finalFactors,
    deepAnalysis: finalDeep,
    userPrompt: userPrompt || null,
    source,
  };
}
