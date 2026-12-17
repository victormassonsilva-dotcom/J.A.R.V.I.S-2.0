'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { simulateTrade } = require('../src/sim');

const O = { rr: 2, partialR: 1, maxBars: 5, feePct: 0 };
const bars = (rows) => ({ h: rows.map((r) => r[0]), l: rows.map((r) => r[1]), c: rows.map((r) => r[2]) });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('compra: stop antes de tudo vale -1R', () => {
  const r = simulateTrade(1, 100, 99, O, bars([[100.5, 98.9, 99.2]]), 0);
  assert.strictEqual(r.done, true);
  close(r.R, -1);
});

test('compra: parcial no alvo 1 e depois volta à entrada = +0,5R', () => {
  const r = simulateTrade(1, 100, 99, O, bars([[101.2, 100.2, 101], [100.8, 99.9, 100.1]]), 0);
  close(r.R, 0.5);
  assert.strictEqual(r.exitBar, 1);
});

test('compra: parcial e depois alvo 2 = +1,5R', () => {
  const r = simulateTrade(1, 100, 99, O, bars([[101.2, 100.2, 101], [102.5, 100.5, 102.4]]), 0);
  close(r.R, 1.5);
});

test('alvo 1 e alvo 2 no mesmo candle: o alvo 2 só vale no candle seguinte (pessimista)', () => {
  const r = simulateTrade(1, 100, 99, O, bars([[103, 100.1, 102.8], [102.2, 100.5, 102]]), 0);
  close(r.R, 1.5);
  assert.strictEqual(r.exitBar, 1);
});

test('venda espelhada: parcial e alvo 2 = +1,5R', () => {
  const r = simulateTrade(-1, 100, 101, O, bars([[100.5, 97.9, 98.2], [98.5, 97.5, 97.6]]), 0);
  close(r.R, 1.5);
});

test('taxas entram em R (0,05% por lado com stop de 1% = -0,1R)', () => {
  const r = simulateTrade(1, 100, 99, { ...O, feePct: 0.05 }, bars([[100.5, 98.9, 99.2]]), 0);
  close(r.R, -1.1);
});

test('sem desfecho e janela incompleta: continua em aberto, a menos que force o fechamento', () => {
  const flat = bars([[100.3, 99.7, 100.1], [100.4, 99.8, 100.2], [100.3, 99.9, 100.2]]);
  assert.strictEqual(simulateTrade(1, 100, 99, O, flat, 0).done, false);
  const f = simulateTrade(1, 100, 99, O, flat, 0, true);
  assert.strictEqual(f.done, true);
  close(f.R, 0.2); // sai no fechamento do último candle: (100,2-100)/1
});

test('janela completa sem desfecho fecha por tempo', () => {
  const rows = Array.from({ length: 5 }, () => [100.3, 99.7, 100.1]);
  const r = simulateTrade(1, 100, 99, O, bars(rows), 0);
  assert.strictEqual(r.done, true);
  assert.strictEqual(r.barras, 5);
});

test('entrada já além do stop é inválida', () => {
  assert.strictEqual(simulateTrade(1, 98.5, 99, O, bars([[100, 98, 99]]), 0).invalid, true);
  assert.strictEqual(simulateTrade(-1, 101.5, 101, O, bars([[100, 98, 99]]), 0).invalid, true);
  assert.strictEqual(simulateTrade(1, 100, 100, O, bars([[100, 98, 99]]), 0).invalid, true);
});
