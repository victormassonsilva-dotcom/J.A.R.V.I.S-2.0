'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fresh = () => { process.env.JARVIS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-diario-')); };
fresh();
const journal = require('../src/journal');
const watcher = require('../src/watcher');

const TF = 900000;
const T0 = 1700000000000 + 899999; // closeTime do candle do sinal
const sinal = (extra = {}) => ({ ativo: 'TESTUSDT', tf: '15m', fonte: 'spot', lado: 'COMPRA', confianca: 80, pontuacao: 8, gatilho: 'pullback na tendência', entrada: 100, stop: 99, alvo1: 101, alvo2: 102, rr: 2, partialR: 1, feePct: 0, candleTime: T0, ...extra });
const k = (i, o, h, l, c, base = T0) => ({ t: base + 1 + i * TF, o, h, l, c, v: 1000, closeTime: base + (i + 1) * TF });
const NOW = T0 + 100 * TF;

test('registra o sinal e não duplica o mesmo candle', () => {
  fresh();
  assert.strictEqual(journal.log(sinal()).added, true);
  assert.strictEqual(journal.log(sinal()).added, false);
  assert.strictEqual(journal.log(sinal({ candleTime: T0 + TF })).added, true);
  assert.strictEqual(journal.readAll().length, 2);
});

test('confere com candles reais: alvo 2 vale +1,5R e stop vale -1R', async () => {
  fresh();
  journal.log(sinal());
  journal.log(sinal({ candleTime: T0 + 50 * TF }));
  const candles = async (e) => (e.candleTime === T0
    ? [k(0, 100, 101.2, 100.1, 101), k(1, 101, 102.5, 100.6, 102.4)]
    : [k(0, 100, 100.4, 98.8, 99, T0 + 50 * TF)]);
  const r = await journal.resolveOpen({ fetchCandles: candles, now: NOW });
  assert.strictEqual(r.resolvidos, 2);
  const [a, b] = journal.readAll();
  assert.strictEqual(a.status, 'fechado');
  assert.ok(Math.abs(a.R - 1.5) < 1e-9);
  assert.ok(Math.abs(b.R + 1) < 1e-9);
});

test('sinal sem desfecho continua em aberto; falha de rede não derruba nem fecha', async () => {
  fresh();
  journal.log(sinal());
  const lateral = async () => [k(0, 100, 100.3, 99.7, 100.1), k(1, 100.1, 100.4, 99.8, 100.2)];
  assert.strictEqual((await journal.resolveOpen({ fetchCandles: lateral, now: NOW })).abertas, 1);
  const semRede = async () => { throw new Error('sem internet'); };
  assert.strictEqual((await journal.resolveOpen({ fetchCandles: semRede, now: NOW })).abertas, 1);
  assert.strictEqual(journal.readAll()[0].status, 'aberto');
});

test('candle em andamento não conta (só candles fechados)', async () => {
  fresh();
  journal.log(sinal());
  const emAndamento = async () => [k(0, 100, 103, 98, 102)]; // closeTime depois de "agora"
  const r = await journal.resolveOpen({ fetchCandles: emAndamento, now: T0 + 1000 });
  assert.strictEqual(r.resolvidos, 0);
});

test('histórico que não alcança o sinal vira "expirado", sem inventar resultado', async () => {
  fresh();
  journal.log(sinal());
  const longe = async () => [k(30, 100, 103, 98, 102)];
  await journal.resolveOpen({ fetchCandles: longe, now: NOW });
  assert.strictEqual(journal.readAll()[0].status, 'expirado');
});

function semear(linhas) {
  fresh();
  fs.writeFileSync(path.join(process.env.JARVIS_DATA_DIR, 'diario.jsonl'), linhas.map((x, i) => JSON.stringify({ id: `x${i}`, ativo: 'T', tf: '15m', lado: 'COMPRA', gatilho: 'A', status: 'fechado', registradoEm: Date.now(), ...x })).join('\n') + '\n');
}

test('relatório com poucos dados diz que é cedo e não conclui nada', () => {
  semear([{ confianca: 80, R: 1.5 }, { confianca: 80, R: -1 }]);
  const r = journal.report();
  assert.strictEqual(r.fechadas, 2);
  assert.match(r.sugestoes[0], /cedo/);
  assert.strictEqual(r.sugestoes.length, 1);
});

test('relatório: resultado negativo e confiança alta pior que a baixa geram sugestões', () => {
  semear([
    ...Array.from({ length: 20 }, () => ({ confianca: 80, R: -1, gatilho: 'ruim' })),
    ...Array.from({ length: 20 }, () => ({ confianca: 50, R: 0.5, gatilho: 'bom' })),
  ]);
  const r = journal.report();
  const txt = r.sugestoes.join(' | ');
  assert.match(txt, /resultado está negativo/);
  assert.match(txt, /gatilho "ruim"/);
  assert.doesNotMatch(txt, /gatilho "bom"/);
  assert.match(txt, /confiança alta não está se saindo melhor/);
  assert.match(txt, /nada muda sozinho/);
  assert.strictEqual(r.faixas['>=75'].n, 20);
  assert.strictEqual(r.faixas['<60'].n, 20);
});

test('relatório com números coerentes não inventa problema', () => {
  semear([
    ...Array.from({ length: 20 }, () => ({ confianca: 80, R: 1 })),
    ...Array.from({ length: 20 }, () => ({ confianca: 50, R: 0.2 })),
  ]);
  const r = journal.report();
  assert.match(r.sugestoes[0], /Nenhuma mudança recomendada/);
});

test('o relatório nunca altera parâmetros: só devolve texto', () => {
  semear(Array.from({ length: 40 }, () => ({ confianca: 80, R: -1 })));
  const antes = JSON.stringify(require('../src/engine').DEFAULTS);
  journal.report();
  assert.strictEqual(JSON.stringify(require('../src/engine').DEFAULTS), antes);
});

test('vigilância: lista de ativos é lida com tolerância e a varredura conta sinais e falhas', async () => {
  assert.deepStrictEqual(watcher.parseWatchlist('BTCUSDT:15m, eth:1h, @@@:5m, sol'), [
    { ativo: 'BTCUSDT', tf: '15m' }, { ativo: 'ETHUSDT', tf: '1h' }, { ativo: 'SOLUSDT', tf: '15m' },
  ]);
  fresh();
  const analyze = async ({ ativo }) => (ativo === 'ETHUSDT' ? { ok: false } : { ok: true, confirmado: ativo === 'BTCUSDT' });
  const r = await watcher.scanOnce(watcher.parseWatchlist('BTCUSDT:15m,ETHUSDT:1h,SOLUSDT:15m'), analyze);
  assert.strictEqual(r.varridos, 3);
  assert.strictEqual(r.sinais, 1);
  assert.strictEqual(r.falhas, 1);
});
