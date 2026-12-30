'use strict';
const test = require('node:test');
const assert = require('node:assert');
const vision = require('../src/vision');

// PNG mínimo válido (magic bytes + payload)
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const PNG_URL = `data:image/png;base64,${PNG_BYTES.toString('base64')}`;
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const JPEG_URL = `data:image/jpeg;base64,${JPEG_BYTES.toString('base64')}`;
const WEBP_BYTES = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x10, 0, 0, 0]), Buffer.from('WEBP'), Buffer.from([0, 0, 0, 0])]);
const WEBP_URL = `data:image/webp;base64,${WEBP_BYTES.toString('base64')}`;

test('validateImage aceita PNG, JPEG e WEBP válidos', () => {
  assert.strictEqual(vision.validateImage(PNG_URL).ok, true);
  assert.strictEqual(vision.validateImage(JPEG_URL).ok, true);
  assert.strictEqual(vision.validateImage(WEBP_URL).ok, true);
});

test('validateImage recusa tipo inválido, conteúdo falso e imagem acima de 4 MB', () => {
  assert.strictEqual(vision.validateImage('').ok, false);
  assert.strictEqual(vision.validateImage('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
  // Cabeçalho diz PNG, mas os bytes são JPEG
  const spoof = `data:image/png;base64,${JPEG_BYTES.toString('base64')}`;
  assert.strictEqual(vision.validateImage(spoof).ok, false);
  // Texto arbitrário disfarçado de PNG
  const fake = `data:image/png;base64,${Buffer.from('<html>alert(1)</html>').toString('base64')}`;
  assert.strictEqual(vision.validateImage(fake).ok, false);
  // Acima de 4 MB
  const big = Buffer.alloc(vision.MAX_IMAGE_BYTES + 100);
  PNG_BYTES.copy(big, 0);
  const bigRes = vision.validateImage(`data:image/png;base64,${big.toString('base64')}`);
  assert.strictEqual(bigRes.ok, false);
  assert.strictEqual(bigRes.status, 413);
});

test('extractJson e sanitizeAnalysis normalizam e limitam campos', () => {
  const parsed = vision.extractJson('```json\n{"ehGrafico":true,"direcao":"baixa","certeza":145,"ativo":"BTCUSDT","tempo_grafico":"15m","motivos":["topo duplo","perda da EMA"],"resumo":"Pressão vendedora."}\n```');
  const clean = vision.sanitizeAnalysis(parsed);
  assert.strictEqual(clean.direcao, 'QUEDA');
  assert.strictEqual(clean.certeza, 99);
  assert.strictEqual(clean.ativo, 'BTCUSDT');
  assert.strictEqual(clean.motivos.length, 2);

  const nonChart = vision.sanitizeAnalysis({ ehGrafico: false, direcao: 'ALTA', certeza: 90, resumo: 'Foto de paisagem.' });
  assert.strictEqual(nonChart.direcao, 'INDEFINIDO');
  assert.strictEqual(nonChart.certeza, 0);
});

test('analisarImagem sem GROQ_API_KEY devolve 503 sem inventar resultado', async () => {
  const prev = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  try {
    const r = await vision.analisarImagem({ image: PNG_URL });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.status, 503);
    assert.match(r.erro, /GROQ_API_KEY/);
  } finally {
    if (prev !== undefined) process.env.GROQ_API_KEY = prev;
  }
});

test('analisarImagem interpreta resposta do modelo e omite erro bruto da API', async () => {
  const prev = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'chave-teste';
  try {
    const okRes = await vision.analisarImagem({ image: PNG_URL, contexto: 'BTC 15m' }, async () => ({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              ehGrafico: true,
              direcao: 'ALTA',
              certeza: 72,
              ativo: 'BTCUSDT',
              tempo_grafico: '15m',
              padrao: 'Pullback na EMA',
              motivos: ['Fundos ascendentes', 'Volume comprador acima da média'],
              suporte_resistencia: 'Suporte em 90k',
              invalidacao: 'Fechamento abaixo de 89k',
              resumo: 'Estrutura compradora com pullback saudável.',
            }),
          },
        }],
      }),
    }));
    assert.strictEqual(okRes.ok, true);
    assert.strictEqual(okRes.direcao, 'ALTA');
    assert.strictEqual(okRes.certeza, 72);
    assert.match(okRes.fala_pronta, /viés de alta/);
    assert.match(okRes.fala_pronta, /72 por cento/);
    assert.match(okRes.aviso, /não é probabilidade/);

    const errRes = await vision.analisarImagem({ image: PNG_URL }, async () => ({
      ok: false,
      status: 500,
      text: async () => 'segredo-interno-stacktrace',
    }));
    assert.strictEqual(errRes.ok, false);
    assert.strictEqual(errRes.status, 502);
    assert.doesNotMatch(errRes.erro, /segredo-interno/);
  } finally {
    if (prev === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prev;
  }
});
