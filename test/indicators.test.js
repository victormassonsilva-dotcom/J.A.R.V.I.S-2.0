'use strict';
const test = require('node:test');
const assert = require('node:assert');
const I = require('../src/indicators');
const { makeCandles } = require('./helpers');

test('SMA e EMA de série constante são constantes', () => {
  const v = new Array(60).fill(10);
  assert.strictEqual(I.sma(v, 10)[59], 10);
  assert.ok(Math.abs(I.ema(v, 21)[59] - 10) < 1e-9);
  assert.ok(Number.isNaN(I.sma(v, 10)[5]));
});

test('SMA calcula a média correta', () => {
  const out = I.sma([1, 2, 3, 4, 5], 3);
  assert.deepStrictEqual(out.slice(2), [2, 3, 4]);
});

test('RSI de série só subindo é 100 e só caindo é 0', () => {
  const up = Array.from({ length: 50 }, (_, i) => 100 + i);
  const down = Array.from({ length: 50 }, (_, i) => 200 - i);
  assert.strictEqual(I.rsi(up, 14)[49], 100);
  assert.ok(I.rsi(down, 14)[49] < 1e-9);
});

test('ATR é positivo e RSI fica entre 0 e 100 em dados aleatórios', () => {
  const c = makeCandles(300, { seed: 7 });
  const h = c.map((x) => x.h), l = c.map((x) => x.l), cl = c.map((x) => x.c);
  const a = I.atr(h, l, cl, 14);
  const r = I.rsi(cl, 14);
  for (let i = 40; i < 300; i++) {
    assert.ok(a[i] > 0);
    assert.ok(r[i] >= 0 && r[i] <= 100);
  }
});

test('ADX alto em tendência forte e baixo em lateralização', () => {
  const trend = makeCandles(200, { seed: 3, drift: 0.004, vol: 0.001 });
  const flat = makeCandles(200, { seed: 3, drift: 0, vol: 0.004 });
  const ax = (c) => I.adx(c.map((x) => x.h), c.map((x) => x.l), c.map((x) => x.c), 14)[199];
  assert.ok(ax(trend) > 35, `ADX da tendência: ${ax(trend)}`);
  assert.ok(ax(flat) < ax(trend));
});

test('Choppiness: tendência limpa fica baixa, lateral fica alta', () => {
  const trend = makeCandles(100, { seed: 5, drift: 0.005, vol: 0.0008 });
  const flat = makeCandles(100, { seed: 5, drift: 0, vol: 0.004 });
  const ch = (c) => I.chop(c.map((x) => x.h), c.map((x) => x.l), c.map((x) => x.c), 14)[99];
  assert.ok(ch(trend) < 45, `chop tendência: ${ch(trend)}`);
  assert.ok(ch(flat) > 55, `chop lateral: ${ch(flat)}`);
});

test('VWAP reinicia a cada dia', () => {
  const c = makeCandles(300, { seed: 2, tfMs: 3600000 });
  const v = I.vwapDaily(c.map((x) => x.t), c.map((x) => x.h), c.map((x) => x.l), c.map((x) => x.c), c.map((x) => x.v));
  assert.ok(v.every((x) => Number.isFinite(x)));
  const firstOfDay = c.findIndex((x, i) => i > 0 && Math.floor(x.t / 86400000) !== Math.floor(c[i - 1].t / 86400000));
  const tp = (c[firstOfDay].h + c[firstOfDay].l + c[firstOfDay].c) / 3;
  assert.ok(Math.abs(v[firstOfDay] - tp) < 1e-9);
});
