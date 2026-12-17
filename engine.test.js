'use strict';
const test = require('node:test');
const assert = require('node:assert');
const engine = require('../src/engine');
const { falaTrade } = require('../src/speech');
const { makeCandles } = require('./helpers');

test('antes do aquecimento o motor não decide nada', () => {
  const c = makeCandles(200, { seed: 1 });
  const S = engine.buildSeries(c);
  assert.strictEqual(engine.decideAt(S, 10), null);
});

test('resultado tem todos os campos e números válidos', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const c = makeCandles(400, { seed });
    const S = engine.buildSeries(c);
    for (let i = engine.WARMUP; i < S.n; i += 7) {
      const r = engine.decideAt(S, i, { htfUp1: seed % 2 === 0, htfUp2: true });
      assert.ok(r, `sem resultado em ${i}`);
      for (const k of ['entrada', 'stop', 'alvo1', 'alvo2', 'confianca', 'pontuacao']) {
        assert.ok(Number.isFinite(r[k]), `${k} inválido em ${i}: ${r[k]}`);
      }
      assert.ok(['COMPRA', 'VENDA'].includes(r.lado));
      assert.ok(r.confianca >= 0 && r.confianca <= 99);
      assert.ok(r.pontuacao >= 0 && r.pontuacao <= 10);
      if (r.lado === 'COMPRA') {
        assert.ok(r.stop < r.entrada && r.alvo1 > r.entrada && r.alvo2 > r.alvo1, 'níveis da compra fora de ordem');
      } else {
        assert.ok(r.stop > r.entrada && r.alvo1 < r.entrada && r.alvo2 < r.alvo1, 'níveis da venda fora de ordem');
      }
      if (!r.confirmado) assert.ok(r.oQueFalta.length > 0, 'sem confirmação deveria explicar o que falta');
    }
  }
});

test('sem olhar o futuro: a decisão num candle é igual com ou sem os candles seguintes', () => {
  const c = makeCandles(420, { seed: 11 });
  const full = engine.buildSeries(c);
  for (const i of [150, 220, 300, 419]) {
    const part = engine.buildSeries(c.slice(0, i + 1));
    const a = engine.decideAt(full, i, { htfUp1: true, htfUp2: false });
    const b = engine.decideAt(part, i, { htfUp1: true, htfUp2: false });
    assert.deepStrictEqual(a, b, `vazamento de futuro em ${i}`);
  }
});

test('detecta varredura de liquidez de fundo (pavio fura o pivô e fecha de volta)', () => {
  // 120 candles laterais perto de 100, com um fundo claro em 95 no candle 100
  const c = [];
  for (let i = 0; i < 125; i++) {
    const t = 1700000000000 + i * 900000;
    let o = 100, h = 100.6, l = 99.4, cl = 100.2;
    if (i === 100) { l = 95; o = 99; cl = 99.5; h = 99.8; }
    if (i > 100 && i <= 106) { l = 98.5; } // lows mais altos à direita confirmam o pivô
    if (i === 112) { o = 99.5; l = 94.2; cl = 100.3; h = 100.5; } // varre o fundo de 95 e fecha acima
    c.push({ t, o, h, l, c: cl, v: 1000, closeTime: t + 899999 });
  }
  const S = engine.buildSeries(c);
  assert.strictEqual(S.PL1[112], 95, 'o pivô de fundo deveria ser 95');
  assert.strictEqual(S.sweepBull[112], true, 'a varredura deveria ser detectada');
  assert.strictEqual(S.sweepBull[110], false);
});

test('falaTrade usa só os números do motor e muda o formato com e sem confirmação', () => {
  const base = { lado: 'COMPRA', confianca: 72, entrada: 78254, stop: 77100, alvo1: 79000, alvo2: 80500, motivo: 'estrutura de alta', oQueFalta: [] };
  const meta = { symbol: 'BTCUSDT', interval: '15m', dadosAte: Date.now() - 60000, now: Date.now() };
  const ok = falaTrade({ ...base, confirmado: true }, meta);
  assert.match(ok, /Compra BTCUSDT/);
  assert.match(ok, /78254/);
  assert.match(ok, /72 por cento/);
  const no = falaTrade({ ...base, confirmado: false, oQueFalta: ['mercado lateral', 'ADX baixo'] }, meta);
  assert.match(no, /Eu não entraria agora/);
  assert.match(no, /mercado lateral/);
  assert.doesNotMatch(no, /Entrada 78254/);
  const stale = falaTrade({ ...base, confirmado: true }, { ...meta, dadosAte: Date.now() - 3 * 3600000 });
  assert.match(stale, /atrasados/);
});
