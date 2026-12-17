'use strict';
// Backtest das regras do Jarvis.
// Uso:
//   node scripts/backtest.js BTCUSDT 15m 3000           (busca candles na Binance)
//   node scripts/backtest.js BTCUSDT 15m 3000 --futures (usa o mercado de futuros)
//   node scripts/backtest.js --csv dados.csv 15m        (arquivo: tempo, abertura, máxima, mínima, fechamento, volume)
const fs = require('fs');
const I = require('../src/indicators');
const engine = require('../src/engine');
const market = require('../src/market');
const { TF_MS } = require('../src/speech');
const sim = require('../src/sim');

function parseCsv(file, interval) {
  const ms = TF_MS[interval];
  const out = [];
  for (const line of fs.readFileSync(file, 'utf-8').split(/\r?\n/)) {
    const p = line.split(/[,;]/).map((x) => x.trim());
    if (p.length < 6 || Number.isNaN(Number(p[0]))) continue; // pula cabeçalho
    let t = Number(p[0]);
    if (t < 1e11) t *= 1000;
    out.push({ t, o: Number(p[1]), h: Number(p[2]), l: Number(p[3]), c: Number(p[4]), v: Number(p[5]), closeTime: t + ms - 1 });
  }
  return out;
}

// Agrupa candles em timeframes maiores (usado no modo CSV, que não tem os dados do timeframe maior)
function resample(candles, interval, k) {
  const bucketMs = TF_MS[interval] * k;
  const out = [];
  let cur = null;
  for (const c of candles) {
    const b = Math.floor(c.t / bucketMs);
    if (!cur || cur.b !== b) {
      if (cur) out.push(cur);
      cur = { b, t: c.t, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v, closeTime: c.closeTime };
    } else {
      cur.h = Math.max(cur.h, c.h);
      cur.l = Math.min(cur.l, c.l);
      cur.c = c.c;
      cur.v += c.v;
      cur.closeTime = c.closeTime;
    }
  }
  if (cur) out.push(cur);
  return out;
}

// Para cada candle principal, a tendência do timeframe maior usando só candles maiores já FECHADOS (sem olhar o futuro)
function htfUpSeries(main, htf) {
  const closes = htf.map((k) => k.c);
  const e = I.ema(closes, 50);
  const out = new Array(main.length).fill(false);
  let j = -1;
  for (let i = 0; i < main.length; i++) {
    while (j + 1 < htf.length && htf[j + 1].closeTime <= main[i].closeTime) j++;
    out[i] = j >= 0 && !Number.isNaN(e[j]) && closes[j] > e[j];
  }
  return out;
}

function simulate(S, up1, up2, opts = {}) {
  const o = { rr: S.p.rr, partialR: S.p.partialR, maxBars: 40, feePct: S.p.feePct, ...opts };
  const trades = [];
  let i = engine.WARMUP;
  let prevConf = false;
  while (i < S.n - 1) {
    const r = engine.decideAt(S, i, { htfUp1: up1[i], htfUp2: up2[i] });
    const isNew = !!(r && r.confirmado) && !prevConf;
    prevConf = !!(r && r.confirmado);
    if (!isNew) {
      i++;
      continue;
    }
    const side = r.lado === 'COMPRA' ? 1 : -1;
    const entry = S.o[i + 1]; // executa na abertura do candle seguinte
    const stop = r.stop;
    const out = sim.simulateTrade(side, entry, stop, { rr: o.rr, partialR: o.partialR, maxBars: o.maxBars, feePct: o.feePct }, S, i + 1, true);
    if (out.invalid) {
      i++;
      continue;
    }
    const R = out.R;
    const exitBar = out.exitBar;
    trades.push({ bar: i, lado: r.lado, conf: r.confianca, R, barras: exitBar - i });
    i = exitBar + 1;
    prevConf = false;
  }
  return trades;
}

const stats = sim.stats;

function line(label, s) {
  if (!s.n) return `${label.padEnd(18)} sem operações`;
  return `${label.padEnd(18)} ${String(s.n).padStart(4)} ops | acerto ${s.winRate.toFixed(0).padStart(3)}% | média ${s.avgR.toFixed(2).padStart(6)}R | PF ${Number.isFinite(s.pf) ? s.pf.toFixed(2) : '∞'} | total ${s.totalR.toFixed(1)}R | DD ${s.maxDD.toFixed(1)}R`;
}

function report(trades) {
  const s = stats(trades);
  console.log('\n=== RESULTADO (em múltiplos de R: 1R = risco de cada operação) ===');
  console.log(line('Geral', s));
  console.log(line('Confiança < 60%', stats(trades.filter((t) => t.conf < 60))));
  console.log(line('Confiança 60-74%', stats(trades.filter((t) => t.conf >= 60 && t.conf < 75))));
  console.log(line('Confiança >= 75%', stats(trades.filter((t) => t.conf >= 75))));
  console.log(line('Só compras', stats(trades.filter((t) => t.lado === 'COMPRA'))));
  console.log(line('Só vendas', stats(trades.filter((t) => t.lado === 'VENDA'))));
  if (s.n < 30) console.log('\nATENÇÃO: menos de 30 operações. Amostra pequena demais para concluir qualquer coisa.');
  console.log('\nLimites deste teste: taxas incluídas, mas sem derrapagem real; ordem dentro do candle é pessimista (stop antes do alvo);');
  console.log('não inclui os limites diários de stop nem o stop móvel do indicador. Passado não garante futuro.');
}

async function run() {
  const args = process.argv.slice(2);
  const csvIdx = args.indexOf('--csv');
  const futures = args.includes('--futures');
  let main;
  let htf1;
  let htf2;
  if (csvIdx >= 0) {
    const file = args[csvIdx + 1];
    const interval = market.normalizeInterval(args[csvIdx + 2] || '15m');
    main = parseCsv(file, interval);
    htf1 = resample(main, interval, 5);
    htf2 = resample(main, interval, 15);
    console.log(`CSV: ${main.length} candles de ${interval}. Timeframes maiores gerados por agrupamento (5x e 15x).`);
  } else {
    const symbol = market.normalizeSymbol(args[0] || 'BTCUSDT');
    const interval = market.normalizeInterval(args[1] || '15m');
    const total = Math.min(Number(args[2]) || 3000, 20000);
    const source = futures ? 'futures' : 'spot';
    main = await market.getHistory(symbol, interval, total, source);
    const [a, b] = market.HTF[interval];
    const need = (n) => Math.ceil((total * TF_MS[interval]) / TF_MS[n]) + 120;
    [htf1, htf2] = await Promise.all([market.getHistory(symbol, a, need(a), source), market.getHistory(symbol, b, need(b), source)]);
    console.log(`${symbol} ${interval} (${source}): ${main.length} candles. Timeframes maiores: ${a} e ${b}.`);
  }
  const S = engine.buildSeries(main, process.env.MIN_SCORE ? { minScore: Number(process.env.MIN_SCORE) } : {});
  const trades = simulate(S, htfUpSeries(main, htf1), htfUpSeries(main, htf2));
  report(trades);
}

if (require.main === module) {
  run().catch((e) => {
    console.error('Erro:', e.message);
    process.exit(1);
  });
}

module.exports = { parseCsv, resample, htfUpSeries, simulate, stats };
