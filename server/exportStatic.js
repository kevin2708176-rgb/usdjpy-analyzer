import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchUsdJpyCandles, SUPPORTED_TIMEFRAMES } from './marketData.js';
import { MACRO_EVENTS } from './macroEvents.js';
import { detectAutoMajorMoves } from './aiEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, '..', 'client', 'public', 'static-data');
fs.mkdirSync(outDir, { recursive: true });

async function main() {
  console.log('Exporting static snapshot data for GitHub Pages...');

  // 1. Export all 335 official MOF interventions, Rate Checks, Fed/BOJ rates & macro news
  const newsItems = MACRO_EVENTS.map((evt) => ({
    ...evt,
    timestamp: Math.floor(new Date(`${evt.date}T00:00:00Z`).getTime() / 1000),
  })).sort((a, b) => b.timestamp - a.timestamp);

  fs.writeFileSync(
    path.join(outDir, 'news.json'),
    JSON.stringify({ items: newsItems }),
    'utf8'
  );
  console.log(`✓ news.json (${newsItems.length} events)`);

  // 2. Export all timeframes + auto AI major move analyses
  for (const tf of SUPPORTED_TIMEFRAMES) {
    try {
      const market = await fetchUsdJpyCandles(tf, false);
      fs.writeFileSync(
        path.join(outDir, `market-${tf}.json`),
        JSON.stringify(market),
        'utf8'
      );
      const autoAnalyses = detectAutoMajorMoves(market.candles, tf);
      fs.writeFileSync(
        path.join(outDir, `analyses-${tf}.json`),
        JSON.stringify({ items: autoAnalyses }),
        'utf8'
      );
      console.log(`✓ market-${tf}.json (${market.candles.length} bars) & analyses-${tf}.json (${autoAnalyses.length} moves)`);
    } catch (err) {
      console.error(`✗ Failed timeframe ${tf}:`, err.message);
    }
  }

  console.log('Static export complete ->', outDir);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
