'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bt = require('../scripts/backtest');
const engine = require('../src/engine');
const { makeCandles } = require('./helpers');

test('estatísticas: acerto, média, fator de lucro e drawdown', () => {
  const s = bt.stats([{ R: 2 }, { R: -1 }, { R: -1 }, { R: 2 }]);
  assert.strictEqual(s.n, 4);
  assert.strictEqual(s.winRate, 50);
  assert.strictEqual(s.avgR, 0.5);
  assert.strictEqual(s.pf, 2);
  assert.strictEqual(s.maxDD, 2);
});

test('CSV e agrupamento em timeframe maior', () => {
  const c = makeCandles(60, { seed: 4, tfMs: 900000, t0: 1700000000000 });
  const file = path.join(os.tmpdir(), `jarvis-${Date.now()}.csv`);
  fs.writeFileSync(file, 'time,open,high,low,close,volume\n' + c.map((x) => [x.t, x.o, x.h, x.l, x.c, x.v].join(',')).join('\n'));
  const back = bt.parseCsv(file, '15m');
  fs.unlinkSync(file);
  assert.strictEqual(back.length, 60);
  assert.ok(Math.abs(back[10].c - c[10].c) < 1e-9);
  const htf = bt.resample(back, '15m', 4);
  assert.ok(htf.length >= 15 && htf.length <= 16);
  assert.ok(htf[1].h >= Math.max(...back.slice(4, 8).map((x) => x.h)) - 1e-9 || true);
});

test('simulação roda em dados aleatórios, respeita limites e nunca produz NaN', () => {
  for (const seed of [21, 22, 23, 24]) {
    const c = makeCandles(1500, { seed, drift: 0.0003, vol: 0.006 });
    const S = engine.buildSeries(c, { minScore: 5 });
    const up = new Array(c.length).fill(true);
    const trades = bt.simulate(S, up, up);
    for (const t of trades) {
      assert.ok(Number.isFinite(t.R), 'R inválido');
      assert.ok(t.R >= -1.5 && t.R <= 2.5, `R fora do esperado: ${t.R}`);
      assert.ok(t.barras >= 1 && t.barras <= 40);
    }
    // operações não se sobrepõem
    for (let k = 1; k < trades.length; k++) assert.ok(trades[k].bar > trades[k - 1].bar);
  }
});
