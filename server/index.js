import express from 'express';
import cors from 'cors';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { fetchUsdJpyCandles, SUPPORTED_TIMEFRAMES } from './marketData.js';
import { MACRO_EVENTS } from './macroEvents.js';
import { detectAutoMajorMoves, runDeepAnalysis } from './aiEngine.js';
import {
  listAnalyses,
  getAnalysisById,
  saveAnalysis,
  deleteAutoAnalysesForTimeframe,
  deleteAnalysis,
  listNotes,
  saveNote,
  deleteNote,
  getAllSettings,
  setSetting,
  listDrawings,
  saveDrawing,
  deleteDrawing,
  clearDrawings,
  listDmmTrades,
  importDmmTrades,
  deleteDmmTrade,
  clearDmmTrades,
} from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3456);

app.use(cors());
app.use(express.json({ limit: '2mb' }));

function getLanUrls(port) {
  const interfaces = os.networkInterfaces();
  const urls = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

// Health & network info (for mobile LAN sync)
app.get('/api/network-info', (_req, res) => {
  res.json({
    port: PORT,
    localUrl: `http://localhost:${PORT}`,
    lanUrls: getLanUrls(PORT),
    supportedTimeframes: SUPPORTED_TIMEFRAMES,
  });
});

// Major financial & political news events catalog
app.get('/api/news', (_req, res) => {
  const items = MACRO_EVENTS.map((evt) => ({
    ...evt,
    timestamp: Math.floor(new Date(`${evt.date}T00:00:00Z`).getTime() / 1000),
  })).sort((a, b) => b.timestamp - a.timestamp);
  res.json({ items });
});

// Market OHLC data
app.get('/api/market', async (req, res) => {
  try {
    const timeframe = String(req.query.timeframe || '1d');
    const force = req.query.refresh === '1';
    const data = await fetchUsdJpyCandles(timeframe, force);

    // Ensure auto initial analyses exist for this timeframe
    const existing = listAnalyses(data.timeframe).filter((a) => a.type === 'auto' && a.timeframe === data.timeframe);
    if (existing.length === 0 && data.candles.length > 0) {
      const detected = detectAutoMajorMoves(data.candles, data.timeframe);
      for (const item of detected) {
        saveAnalysis(item);
      }
    }

    res.json(data);
  } catch (err) {
    console.error('[GET /api/market] error:', err);
    res.status(502).json({ error: `获取美元/日元行情数据失败: ${err.message}` });
  }
});

// List AI analyses (auto for timeframe + all custom deep analyses)
app.get('/api/analyses', (req, res) => {
  try {
    const timeframe = req.query.timeframe ? String(req.query.timeframe) : null;
    const items = listAnalyses(timeframe);
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Re-run auto initial AI scan for a timeframe
app.post('/api/analyses/auto', async (req, res) => {
  try {
    const timeframe = String(req.body?.timeframe || '1d');
    const market = await fetchUsdJpyCandles(timeframe, false);
    deleteAutoAnalysesForTimeframe(market.timeframe);
    const detected = detectAutoMajorMoves(market.candles, market.timeframe);
    const saved = detected.map((item) => saveAnalysis(item));
    res.json({ items: saved });
  } catch (err) {
    console.error('[POST /api/analyses/auto] error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Run deep-dive AI analysis on a user-selected range OR expand an existing auto analysis
app.post('/api/analyses/deep', async (req, res) => {
  try {
    const { timeframe = '1d', startTime, endTime, userPrompt, existingId } = req.body || {};
    if (typeof startTime !== 'number' || typeof endTime !== 'number') {
      return res.status(400).json({ error: '请提供有效的起止时间戳 (startTime, endTime)' });
    }
    const market = await fetchUsdJpyCandles(String(timeframe), false);
    const result = await runDeepAnalysis({
      candles: market.candles,
      timeframe: market.timeframe,
      startTime,
      endTime,
      userPrompt: userPrompt ? String(userPrompt).trim() : null,
      existingId: existingId ? String(existingId) : null,
    });
    const saved = saveAnalysis(result);
    res.json({ item: saved });
  } catch (err) {
    console.error('[POST /api/analyses/deep] error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/analyses/:id', (req, res) => {
  try {
    const existing = getAnalysisById(req.params.id);
    if (!existing) return res.status(404).json({ error: '未找到该分析记录' });
    deleteAnalysis(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Anchored Notes CRUD (Synced across PC & Mobile via SQLite)
app.get('/api/notes', (_req, res) => {
  try {
    res.json({ items: listNotes() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/notes', (req, res) => {
  try {
    const { timeframe = '1d', anchorTime, anchorPrice, title, content, sentiment = 'review', tags = [] } = req.body || {};
    if (typeof anchorTime !== 'number' || typeof anchorPrice !== 'number') {
      return res.status(400).json({ error: '请提供有效的锚点时间与价格' });
    }
    const note = saveNote({
      id: `note-${crypto.randomUUID().slice(0, 8)}`,
      timeframe: String(timeframe),
      anchorTime,
      anchorPrice,
      title: String(title || '行情思考笔记').trim(),
      content: String(content || '').trim(),
      sentiment: String(sentiment),
      tags: Array.isArray(tags) ? tags.map(String) : [],
    });
    res.status(201).json({ item: note });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/notes/:id', (req, res) => {
  try {
    const { timeframe, anchorTime, anchorPrice, title, content, sentiment, tags } = req.body || {};
    const existing = listNotes().find((n) => n.id === req.params.id);
    if (!existing) return res.status(404).json({ error: '未找到该笔记' });
    const updated = saveNote({
      ...existing,
      timeframe: timeframe ?? existing.timeframe,
      anchorTime: typeof anchorTime === 'number' ? anchorTime : existing.anchorTime,
      anchorPrice: typeof anchorPrice === 'number' ? anchorPrice : existing.anchorPrice,
      title: title !== undefined ? String(title).trim() : existing.title,
      content: content !== undefined ? String(content).trim() : existing.content,
      sentiment: sentiment ?? existing.sentiment,
      tags: Array.isArray(tags) ? tags.map(String) : existing.tags,
    });
    res.json({ item: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/notes/:id', (req, res) => {
  try {
    deleteNote(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Chart Drawings CRUD (Synced across PC & Mobile via SQLite)
app.get('/api/drawings', (_req, res) => {
  try {
    res.json({ items: listDrawings() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/drawings', (req, res) => {
  try {
    const { timeframe = '1d', tool, color = '#38bdf8', p1Time, p1Price, p2Time, p2Price, label } = req.body || {};
    if (!tool || typeof p1Time !== 'number' || typeof p1Price !== 'number') {
      return res.status(400).json({ error: '无效的画线坐标数据' });
    }
    const item = saveDrawing({
      id: `draw-${crypto.randomUUID().slice(0, 8)}`,
      timeframe: String(timeframe),
      tool: String(tool),
      color: String(color),
      p1Time,
      p1Price,
      p2Time: typeof p2Time === 'number' ? p2Time : null,
      p2Price: typeof p2Price === 'number' ? p2Price : null,
      label: label ? String(label) : null,
    });
    res.status(201).json({ item });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/drawings/:id', (req, res) => {
  try {
    deleteDrawing(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/drawings', (_req, res) => {
  try {
    clearDrawings();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DMM FX Actual Trade History CRUD (Synced via SQLite)
app.get('/api/trades', (_req, res) => {
  try {
    res.json({ items: listDmmTrades() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/trades/import', (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      return res.status(400).json({ error: '未解析到有效的 USD/JPY 交易记录' });
    }
    const saved = importDmmTrades(items);
    res.status(201).json({ items: saved, importedCount: items.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/trades/:id', (req, res) => {
  try {
    deleteDmmTrade(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/trades', (_req, res) => {
  try {
    clearDmmTrades();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Settings (Optional Live AI API key)
app.get('/api/settings', (_req, res) => {
  const s = getAllSettings();
  res.json({
    aiProvider: s.aiProvider || '',
    aiModel: s.aiModel || '',
    aiBaseUrl: s.aiBaseUrl || '',
    hasApiKey: Boolean(s.aiApiKey || process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY),
  });
});

app.put('/api/settings', (req, res) => {
  const { aiProvider, aiApiKey, aiModel, aiBaseUrl } = req.body || {};
  if (aiProvider !== undefined) setSetting('aiProvider', aiProvider);
  if (aiApiKey !== undefined && aiApiKey !== '__UNCHANGED__') {
    setSetting('aiApiKey', aiApiKey ? String(aiApiKey).trim() : null);
  }
  if (aiModel !== undefined) setSetting('aiModel', aiModel);
  if (aiBaseUrl !== undefined) setSetting('aiBaseUrl', aiBaseUrl);
  const s = getAllSettings();
  res.json({
    ok: true,
    aiProvider: s.aiProvider || '',
    aiModel: s.aiModel || '',
    aiBaseUrl: s.aiBaseUrl || '',
    hasApiKey: Boolean(s.aiApiKey || process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY),
  });
});

// Serve built frontend in production (disable cache on index.html so updates appear immediately on refresh)
const clientDist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(
    express.static(clientDist, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        }
      },
    })
  );
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  const lanUrls = getLanUrls(PORT);
  console.log(`\n🚀 USD/JPY 历史数据分析服务已启动`);
  console.log(`   电脑访问: http://localhost:${PORT}`);
  if (lanUrls.length > 0) {
    console.log(`   手机同Wi-Fi访问: ${lanUrls.join(' 或 ')}`);
  }
});
