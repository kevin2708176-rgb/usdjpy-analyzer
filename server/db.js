import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'usdjpy.db');
const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;

  CREATE TABLE IF NOT EXISTS candles_cache (
    cache_key TEXT PRIMARY KEY,
    timeframe TEXT NOT NULL,
    fetched_at INTEGER NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS analyses (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    start_time INTEGER NOT NULL,
    end_time INTEGER NOT NULL,
    anchor_time INTEGER NOT NULL,
    direction TEXT NOT NULL,
    price_start REAL NOT NULL,
    price_end REAL NOT NULL,
    change_pct REAL NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    factors_json TEXT NOT NULL,
    deep_analysis_json TEXT,
    user_prompt TEXT,
    source TEXT NOT NULL DEFAULT 'builtin',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    timeframe TEXT NOT NULL,
    anchor_time INTEGER NOT NULL,
    anchor_price REAL NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    sentiment TEXT NOT NULL DEFAULT 'review',
    tags_json TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS drawings (
    id TEXT PRIMARY KEY,
    timeframe TEXT NOT NULL,
    tool TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#38bdf8',
    p1_time INTEGER NOT NULL,
    p1_price REAL NOT NULL,
    p2_time INTEGER,
    p2_price REAL,
    label TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS dmm_trades (
    id TEXT PRIMARY KEY,
    order_no TEXT NOT NULL,
    pair TEXT NOT NULL,
    side TEXT NOT NULL,
    trade_type TEXT NOT NULL,
    lots REAL NOT NULL,
    rate REAL NOT NULL,
    position_pnl REAL,
    swap REAL,
    settlement_pnl REAL,
    executed_at TEXT NOT NULL,
    timestamp INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
`);

export function getCache(cacheKey) {
  const row = db.prepare('SELECT * FROM candles_cache WHERE cache_key = ?').get(cacheKey);
  if (!row) return null;
  return {
    cacheKey: row.cache_key,
    timeframe: row.timeframe,
    fetchedAt: row.fetched_at,
    data: JSON.parse(row.payload_json),
  };
}

export function setCache(cacheKey, timeframe, data) {
  db.prepare(`
    INSERT INTO candles_cache (cache_key, timeframe, fetched_at, payload_json)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      fetched_at = excluded.fetched_at,
      payload_json = excluded.payload_json
  `).run(cacheKey, timeframe, Date.now(), JSON.stringify(data));
}

export function listAnalyses(timeframe) {
  const rows = timeframe
    ? db.prepare('SELECT * FROM analyses WHERE timeframe = ? OR type = ? ORDER BY anchor_time DESC').all(timeframe, 'custom')
    : db.prepare('SELECT * FROM analyses ORDER BY anchor_time DESC').all();
  return rows.map(deserializeAnalysis);
}

export function getAnalysisById(id) {
  const row = db.prepare('SELECT * FROM analyses WHERE id = ?').get(id);
  return row ? deserializeAnalysis(row) : null;
}

export function saveAnalysis(item) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO analyses (
      id, type, timeframe, start_time, end_time, anchor_time, direction,
      price_start, price_end, change_pct, title, summary, factors_json,
      deep_analysis_json, user_prompt, source, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      summary = excluded.summary,
      factors_json = excluded.factors_json,
      deep_analysis_json = excluded.deep_analysis_json,
      user_prompt = excluded.user_prompt,
      source = excluded.source,
      updated_at = excluded.updated_at
  `).run(
    item.id,
    item.type,
    item.timeframe,
    item.startTime,
    item.endTime,
    item.anchorTime,
    item.direction,
    item.priceStart,
    item.priceEnd,
    item.changePct,
    item.title,
    item.summary,
    JSON.stringify(item.factors || []),
    item.deepAnalysis ? JSON.stringify(item.deepAnalysis) : null,
    item.userPrompt || null,
    item.source || 'builtin',
    item.createdAt || now,
    now
  );
  return getAnalysisById(item.id);
}

export function deleteAutoAnalysesForTimeframe(timeframe) {
  db.prepare("DELETE FROM analyses WHERE type = 'auto' AND timeframe = ?").run(timeframe);
}

export function deleteAnalysis(id) {
  db.prepare('DELETE FROM analyses WHERE id = ?').run(id);
}

function deserializeAnalysis(row) {
  return {
    id: row.id,
    type: row.type,
    timeframe: row.timeframe,
    startTime: row.start_time,
    endTime: row.end_time,
    anchorTime: row.anchor_time,
    direction: row.direction,
    priceStart: row.price_start,
    priceEnd: row.price_end,
    changePct: row.change_pct,
    title: row.title,
    summary: row.summary,
    factors: JSON.parse(row.factors_json || '[]'),
    deepAnalysis: row.deep_analysis_json ? JSON.parse(row.deep_analysis_json) : null,
    userPrompt: row.user_prompt,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listNotes() {
  const rows = db.prepare('SELECT * FROM notes ORDER BY anchor_time DESC, updated_at DESC').all();
  return rows.map(deserializeNote);
}

export function getNoteById(id) {
  const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(id);
  return row ? deserializeNote(row) : null;
}

export function saveNote(note) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO notes (
      id, timeframe, anchor_time, anchor_price, title, content,
      sentiment, tags_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      timeframe = excluded.timeframe,
      anchor_time = excluded.anchor_time,
      anchor_price = excluded.anchor_price,
      title = excluded.title,
      content = excluded.content,
      sentiment = excluded.sentiment,
      tags_json = excluded.tags_json,
      updated_at = excluded.updated_at
  `).run(
    note.id,
    note.timeframe || '1d',
    note.anchorTime,
    note.anchorPrice,
    note.title,
    note.content,
    note.sentiment || 'review',
    JSON.stringify(note.tags || []),
    note.createdAt || now,
    now
  );
  return getNoteById(note.id);
}

export function deleteNote(id) {
  db.prepare('DELETE FROM notes WHERE id = ?').run(id);
}

function deserializeNote(row) {
  return {
    id: row.id,
    timeframe: row.timeframe,
    anchorTime: row.anchor_time,
    anchorPrice: row.anchor_price,
    title: row.title,
    content: row.content,
    sentiment: row.sentiment,
    tags: JSON.parse(row.tags_json || '[]'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getAllSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const obj = {};
  for (const r of rows) {
    obj[r.key] = r.value;
  }
  return obj;
}

export function setSetting(key, value) {
  if (value === null || value === undefined) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(key);
    return;
  }
  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, String(value));
}

export function listDrawings() {
  const rows = db.prepare('SELECT * FROM drawings ORDER BY created_at ASC').all();
  return rows.map((r) => ({
    id: r.id,
    timeframe: r.timeframe,
    tool: r.tool,
    color: r.color,
    p1Time: r.p1_time,
    p1Price: r.p1_price,
    p2Time: r.p2_time,
    p2Price: r.p2_price,
    label: r.label,
    createdAt: r.created_at,
  }));
}

export function saveDrawing(d) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO drawings (id, timeframe, tool, color, p1_time, p1_price, p2_time, p2_price, label, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    d.id,
    d.timeframe || '1d',
    d.tool,
    d.color || '#38bdf8',
    d.p1Time,
    d.p1Price,
    d.p2Time ?? null,
    d.p2Price ?? null,
    d.label ?? null,
    d.createdAt || now
  );
  return listDrawings().find((x) => x.id === d.id);
}

export function deleteDrawing(id) {
  db.prepare('DELETE FROM drawings WHERE id = ?').run(id);
}

export function clearDrawings() {
  db.prepare('DELETE FROM drawings').run();
}

export function listDmmTrades() {
  const rows = db.prepare('SELECT * FROM dmm_trades ORDER BY timestamp DESC, order_no DESC').all();
  return rows.map((r) => ({
    id: r.id,
    orderNo: r.order_no,
    pair: r.pair,
    side: r.side,
    tradeType: r.trade_type,
    lots: r.lots,
    rate: r.rate,
    positionPnl: r.position_pnl,
    swap: r.swap,
    settlementPnl: r.settlement_pnl,
    executedAt: r.executed_at,
    timestamp: r.timestamp,
    createdAt: r.created_at,
  }));
}

export function importDmmTrades(trades) {
  const now = Date.now();
  const stmt = db.prepare(`
    INSERT INTO dmm_trades (
      id, order_no, pair, side, trade_type, lots, rate,
      position_pnl, swap, settlement_pnl, executed_at, timestamp, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      rate = excluded.rate,
      position_pnl = excluded.position_pnl,
      swap = excluded.swap,
      settlement_pnl = excluded.settlement_pnl
  `);
  for (const t of trades) {
    stmt.run(
      t.id,
      t.orderNo,
      t.pair || 'USD/JPY',
      t.side,
      t.tradeType,
      t.lots,
      t.rate,
      t.positionPnl ?? null,
      t.swap ?? null,
      t.settlementPnl ?? null,
      t.executedAt,
      t.timestamp,
      now
    );
  }
  return listDmmTrades();
}

export function deleteDmmTrade(id) {
  db.prepare('DELETE FROM dmm_trades WHERE id = ?').run(id);
}

export function clearDmmTrades() {
  db.prepare('DELETE FROM dmm_trades').run();
}

export default db;
