import type { DmmTradeItem } from '../types';

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function parseNumber(val: string | undefined): number | null {
  if (!val) return null;
  const cleaned = val.replace(/[\\¥,\s"]/g, '').trim();
  if (!cleaned || cleaned === '-') return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function parseJstDateTime(str: string): number | null {
  // Format: "2026/06/01 15:36:02" (JST UTC+9)
  const m = str.trim().match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (!m) return null;
  const [, y, mo, d, hh = '00', mm = '00', ss = '00'] = m;
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}T${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:${ss.padStart(2, '0')}+09:00`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

export async function parseDmmCsvFile(file: File): Promise<{
  trades: DmmTradeItem[];
  skippedNonUsdJpy: number;
}> {
  const buf = await file.arrayBuffer();
  // Try UTF-8 first; if DMM Shift-JIS Japanese headers aren't recognized, decode as shift_jis
  let text = new TextDecoder('utf-8').decode(buf);
  if (!text.includes('通貨ペア') && !text.includes('約定')) {
    try {
      const sjis = new TextDecoder('shift_jis').decode(buf);
      if (sjis.includes('通貨ペア') || sjis.includes('約定')) {
        text = sjis;
      }
    } catch {
      // keep utf-8
    }
  }
  // Strip UTF-8 BOM if present
  text = text.replace(/^\uFEFF/, '');

  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('CSV 文件内容为空或缺少交易记录行');
  }

  const headers = parseCsvLine(lines[0]);
  const colIdx = (patterns: string[], fallbackIdx: number) => {
    const found = headers.findIndex((h) => patterns.some((p) => h.includes(p)));
    return found >= 0 ? found : fallbackIdx;
  };

  const iPair = colIdx(['通貨ペア'], 0);
  const iSide = colIdx(['売買'], 1);
  const iType = colIdx(['区分'], 2);
  const iLots = colIdx(['数量'], 3);
  const iRate = colIdx(['約定レート'], 4);
  const iPosPnl = colIdx(['建玉損益（円）', '建玉損益'], 5);
  const iSwap = colIdx(['スワップ'], 6);
  const iSettlePnl = colIdx(['決済損益'], 7);
  const iOrderDt = colIdx(['注文日時'], 8);
  const iExecDt = colIdx(['約定日時'], 9);
  const iOrderNo = colIdx(['注文番号'], 10);

  const trades: DmmTradeItem[] = [];
  let skippedNonUsdJpy = 0;

  for (let r = 1; r < lines.length; r++) {
    const cols = parseCsvLine(lines[r]);
    if (cols.length < 6) continue;

    const pair = (cols[iPair] || '').toUpperCase().replace(/\s+/g, '');
    if (pair && pair !== 'USD/JPY' && pair !== 'USDJPY') {
      skippedNonUsdJpy++;
      continue;
    }

    const sideRaw = cols[iSide] || '';
    const side: 'buy' | 'sell' = sideRaw.includes('買') || /buy/i.test(sideRaw) ? 'buy' : 'sell';

    const typeRaw = cols[iType] || '';
    const tradeType: 'open' | 'close' = typeRaw.includes('決済') || /close/i.test(typeRaw) ? 'close' : 'open';

    const lots = parseNumber(cols[iLots]) ?? 1;
    const rate = parseNumber(cols[iRate]);
    const executedAt = (cols[iExecDt] || cols[iOrderDt] || '').trim();
    const timestamp = parseJstDateTime(executedAt);
    if (rate === null || timestamp === null) continue;

    const positionPnl = parseNumber(cols[iPosPnl]);
    const swap = parseNumber(cols[iSwap]);
    const settlementPnl = parseNumber(cols[iSettlePnl]);
    const orderNo = (cols[iOrderNo] || `${timestamp}-${rate}-${r}`).trim();

    trades.push({
      id: `dmm-${orderNo}`,
      orderNo,
      pair: 'USD/JPY',
      side,
      tradeType,
      lots,
      rate,
      positionPnl,
      swap,
      settlementPnl,
      executedAt,
      timestamp,
    });
  }

  if (trades.length === 0) {
    throw new Error('未在 CSV 中解析到有效的 USD/JPY 交易记录，请确认文件为 DMM FX 约定履历 CSV');
  }

  return { trades, skippedNonUsdJpy };
}
