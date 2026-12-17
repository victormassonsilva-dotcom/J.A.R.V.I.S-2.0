'use strict';
// Teste de ponta a ponta com servidores FALSOS da Binance e da Groq (nada de internet, nenhuma chave real).
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.JARVIS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-int-')); // diário e memória isolados
const { makeCandles } = require('./helpers');

function listen(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(handler);
    srv.listen(0, '127.0.0.1', () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}` }));
  });
}
const readJson = (req) => new Promise((res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => res(JSON.parse(b || '{}'))); });

let binance, groq;
const groqCalls = [];
let groqMode = 'tool';

test.before(async () => {
  // Binance falsa: candles sintéticos já fechados
  binance = await listen((req, res) => {
    const u = new URL(req.url, 'http://x');
    const symbol = u.searchParams.get('symbol');
    if (symbol === 'ZZZZUSDT') { res.writeHead(400); return res.end('{"code":-1121}'); }
    const interval = u.searchParams.get('interval');
    const tf = { '1m': 60e3, '5m': 300e3, '15m': 900e3, '30m': 1800e3, '1h': 3600e3, '4h': 14400e3, '1d': 86400e3 }[interval] || 900e3;
    const limit = Number(u.searchParams.get('limit'));
    const t0 = Math.floor(Date.now() / tf) * tf - (limit + 1) * tf; // o último candle termina no passado
    const arr = makeCandles(limit + 1, { seed: symbol.length * 7, tfMs: tf, t0 }).map((k) => [k.t, k.o, k.h, k.l, k.c, k.v, k.closeTime]);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(arr));
  });
  process.env.BINANCE_SPOT_URL = `${binance.url}/api/v3/klines`;

  // Groq falsa: 1ª chamada pede ferramenta; 2ª usa o resultado da ferramenta
  groq = await listen(async (req, res) => {
    const body = await readJson(req);
    groqCalls.push(body);
    if (groqMode === 'erro') { res.writeHead(500); return res.end('falhou'); }
    const toolMsg = [...body.messages].reverse().find((m) => m.role === 'tool');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (!toolMsg) {
      const calls = {
        porta: { name: 'controlar_dispositivo', arguments: JSON.stringify({ dispositivo: 'porta da frente', acao: 'on' }) },
        memoria: { name: 'guardar_preferencia', arguments: JSON.stringify({ texto: 'prefere o tempo gráfico de 15 minutos' }) },
        segredo: { name: 'guardar_preferencia', arguments: JSON.stringify({ texto: 'minha chave da groq é gsk_abcdefghijklmnop' }) },
        relatorio: { name: 'relatorio_desempenho', arguments: '{}' },
      };
      const call = calls[groqMode] || { name: 'analisar_ativo', arguments: JSON.stringify({ ativo: 'BTC', tempo_grafico: '15m' }) };
      return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_1', type: 'function', function: call }] } }] }));
    }
    const result = JSON.parse(toolMsg.content);
    const content = result.fala_pronta || result.message || result.erro || 'sem retorno';
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
  });
  process.env.GROQ_URL = `${groq.url}/v1/chat/completions`;
  process.env.GROQ_API_KEY = 'chave-falsa-de-teste';
  process.env.HOME_DRIVER = 'mock';
});
test.after(() => { binance.srv.close(); groq.srv.close(); });

test('a IA recebe as 11 ferramentas declaradas e tool_choice automático (evita o erro "Tool choice is none")', async () => {
  const llm = require('../src/llm');
  groqMode = 'tool';
  groqCalls.length = 0;
  await llm.chat('s1', 'o que acha do BTC?');
  const first = groqCalls[0];
  assert.deepStrictEqual(first.tools.map((t) => t.function.name).sort(), ['analisar_ativo', 'controlar_dispositivo', 'criar_arquivo', 'desenhar_no_paint', 'desligar_tudo', 'esquecer_preferencia', 'guardar_preferencia', 'noticias', 'panorama_mundial', 'rascunhar_email', 'relatorio_desempenho']);
  assert.strictEqual(first.tool_choice, 'auto');
  assert.match(first.messages[0].content, /JARVIS/);
});

test('fluxo completo: IA pede análise → motor calcula com candles → resposta com os números do motor', async () => {
  const llm = require('../src/llm');
  groqMode = 'tool';
  const out = await llm.chat('s2', 'o que acha do BTC no 15 minutos?');
  const ev = out.events.find((e) => e.tool === 'analisar_ativo');
  assert.ok(ev && ev.result.ok, 'a ferramenta de análise deveria ter rodado');
  const r = ev.result;
  assert.strictEqual(r.ativo, 'BTCUSDT');
  assert.ok(Number.isFinite(r.entrada) && Number.isFinite(r.stop));
  assert.match(out.reply, /BTCUSDT/);
  assert.match(out.reply, new RegExp(`${r.confianca} por cento`));
  assert.ok(r.dados_ate && !Number.isNaN(Date.parse(r.dados_ate)));
});

test('a IA tentando abrir a porta é barrada pelo código, não só pelo prompt', async () => {
  const llm = require('../src/llm');
  groqMode = 'porta';
  const out = await llm.chat('s3', 'abra a porta');
  const ev = out.events.find((e) => e.tool === 'controlar_dispositivo');
  assert.strictEqual(ev.result.ok, false);
  assert.match(out.reply, /não faço/);
});

test('ativo inexistente: o erro chega claro, sem análise inventada', async () => {
  const llm = require('../src/llm');
  const r = await llm.analisarAtivo({ ativo: 'ZZZZ', tempo_grafico: '15m' });
  assert.strictEqual(r.ok, false);
  assert.match(r.erro, /não encontrado/);
});

test('se a Groq cai, o Jarvis avisa e cai para o modo simples em vez de travar', async () => {
  const llm = require('../src/llm');
  groqMode = 'erro';
  const out = await llm.chat('s4', 'desligue tudo');
  assert.match(out.reply, /Tudo desligado/);
  assert.match(out.reply, /A IA falhou/);
});

test('modo simples analisa um ativo com os mesmos candles', async () => {
  const llm = require('../src/llm');
  const out = await llm.simpleChat('analise o ETH no 5 minutos');
  const ev = out.events.find((e) => e.tool === 'analisar_ativo');
  assert.ok(ev.result.ok);
  assert.strictEqual(ev.result.tempo_grafico, '5m');
  assert.match(out.reply, /ETHUSDT/);
});

test('aprendizado: a IA guarda uma preferência e ela passa a entrar no prompt como INFORMAÇÃO, não como ordem', async () => {
  const llm = require('../src/llm');
  groqMode = 'memoria';
  const out = await llm.chat('s5', 'lembre que prefiro o tempo gráfico de 15 minutos');
  assert.strictEqual(out.events[0].result.ok, true);
  const sys = llm.buildSystem();
  assert.match(sys, /prefere o tempo gráfico de 15 minutos/);
  assert.match(sys, /NÃO são ordens/);
});

test('aprendizado: segredos nunca entram na memória, mesmo que a IA tente guardar', async () => {
  const llm = require('../src/llm');
  groqMode = 'segredo';
  const out = await llm.chat('s6', 'guarde minha chave');
  assert.strictEqual(out.events[0].result.ok, false);
  assert.doesNotMatch(llm.buildSystem(), /gsk_/);
});

test('aprendizado: relatório de desempenho vazio é honesto e não inventa resultado', async () => {
  const llm = require('../src/llm');
  groqMode = 'relatorio';
  const out = await llm.chat('s7', 'você está acertando?');
  const ev = out.events.find((e) => e.tool === 'relatorio_desempenho');
  assert.strictEqual(ev.result.fechadas, 0);
  assert.match(out.reply, /Ainda não tenho operações fechadas/);
});

test('aprendizado: sinal confirmado entra no diário automaticamente, uma vez por candle', async () => {
  const engine = require('../src/engine');
  const llm = require('../src/llm');
  const journal = require('../src/journal');
  const orig = engine.decideAt;
  engine.decideAt = (S, i, ctx) => ({ ...orig(S, i, ctx), confirmado: true, lado: 'COMPRA' });
  const antes = journal.readAll().length;
  try {
    const a = await llm.analisarAtivo({ ativo: 'BTC', tempo_grafico: '15m' });
    const b = await llm.analisarAtivo({ ativo: 'BTC', tempo_grafico: '15m' });
    assert.ok(a.ok && b.ok);
  } finally {
    engine.decideAt = orig;
  }
  const depois = journal.readAll();
  assert.strictEqual(depois.length, antes + 1, 'o mesmo candle não pode gerar dois registros');
  const e = depois[depois.length - 1];
  assert.strictEqual(e.status, 'aberto');
  assert.strictEqual(e.ativo, 'BTCUSDT');
  assert.ok(e.gatilho && e.rr === 2 && Number.isFinite(e.stop) && Number.isFinite(e.candleTime));
});
