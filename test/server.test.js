'use strict';
const test = require('node:test');
const assert = require('node:assert');
process.env.JARVIS_DATA_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'jarvis-srv-'));
process.env.JARVIS_FILES_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'jarvis-srvf-'));
delete process.env.ELEVENLABS_API_KEY;
delete process.env.ELEVENLABS_VOICE_ID;
process.env.NEWS_FEEDS_FILE = (() => { const f = require('path').join(require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'jarvis-srvn-')), 'n.json'); require('fs').writeFileSync(f, JSON.stringify({ feeds: [] })); return f; })();
delete process.env.GROQ_API_KEY; // força o modo simples (sem IA, sem internet)
process.env.HOME_DRIVER = 'mock';
const { server } = require('../src/server');

let base;
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

const chat = async (message) => {
  const r = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, sessionId: 't' }) });
  return { status: r.status, body: await r.json() };
};

test('health responde e mostra o modo', async () => {
  const j = await (await fetch(`${base}/api/health`)).json();
  assert.strictEqual(j.ok, true);
  assert.match(j.ia, /modo simples/);
});

test('a página inicial é servida', async () => {
  const r = await fetch(`${base}/`);
  assert.strictEqual(r.status, 200);
  assert.match(await r.text(), /JARVIS/);
});

test('luz: acende e apaga pelo chat', async () => {
  assert.match((await chat('acenda a luz do escritório')).body.reply, /ligada/);
  assert.match((await chat('apague a luz da oficina')).body.reply, /desligada/);
});

test('porta, impressora e solda são recusadas pelo chat', async () => {
  for (const f of ['destranque a porta', 'ligue a impressora 3d', 'ligue o ferro de solda']) {
    assert.match((await chat(f)).body.reply, /não faço/, f);
  }
});

test('"desligue tudo" e o botão de pânico funcionam sem confirmação', async () => {
  assert.match((await chat('desligue tudo')).body.reply, /Tudo desligado/);
  const j = await (await fetch(`${base}/api/panic`, { method: 'POST' })).json();
  assert.strictEqual(j.ok, true);
});

test('pedido de análise sem ativo pergunta qual ativo', async () => {
  assert.match((await chat('o que acha disso?')).body.reply, /Qual ativo/);
});

test('ativo inválido volta erro claro, sem inventar análise', async () => {
  const r = await fetch(`${base}/api/analisar?ativo=${encodeURIComponent('@@@')}`);
  const j = await r.json();
  assert.strictEqual(r.status, 400);
  assert.strictEqual(j.ok, false);
  assert.match(j.erro, /inválido/);
});

test('tempo gráfico inválido é recusado', async () => {
  const j = await (await fetch(`${base}/api/analisar?ativo=BTC&tf=7x`)).json();
  assert.strictEqual(j.ok, false);
  assert.match(j.erro, /Tempo gráfico inválido/);
});

test('não deixa ler arquivos fora da pasta public', async () => {
  const r = await fetch(`${base}/..%2f..%2fpackage.json`);
  assert.notStrictEqual(r.status, 200);
});

test('corpo gigante é rejeitado', async () => {
  const r = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'x'.repeat(50000) }) });
  assert.notStrictEqual(r.status, 200);
});

test('endereços de relatório e memória respondem', async () => {
  const r = await (await fetch(`${base}/api/relatorio`)).json();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.fechadas, 0);
  const m = await (await fetch(`${base}/api/memoria`)).json();
  assert.ok(Array.isArray(m.itens));
});

test('arquivos do Jarvis: baixa texto como anexo e imagem como imagem; não vaza nada fora da pasta', async () => {
  const files = require('../src/files');
  const draw = require('../src/draw');
  const t = files.criar('nota.txt', 'conteúdo da nota');
  const r = await fetch(`${base}${t.url}`);
  assert.strictEqual(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/plain/);
  assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('content-disposition'), /attachment/);
  assert.strictEqual(await r.text(), 'conteúdo da nota');
  const img = draw.desenhar({ modelo: 'casa', abrir: false });
  const ri = await fetch(`${base}${img.url}`);
  assert.strictEqual(ri.headers.get('content-type'), 'image/png');
  for (const ruim of ['/arquivos/..%2fpackage.json', '/arquivos/..%2f..%2f.env', '/arquivos/nao-existe.txt', '/arquivos/sub%2fnota.txt']) {
    assert.strictEqual((await fetch(`${base}${ruim}`)).status, 404, ruim);
  }
  require('fs').writeFileSync(require('path').join(files.dir(), 'pagina.html'), '<script>alert(1)</script>');
  assert.strictEqual((await fetch(`${base}/arquivos/pagina.html`)).status, 404, 'html nunca é servido');
});

test('voz externa: sem configuração o servidor diz 501 e o navegador usa a própria voz', async () => {
  const h = await (await fetch(`${base}/api/health`)).json();
  assert.strictEqual(h.voz, 'navegador');
  const r = await fetch(`${base}/api/voz`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'olá' }) });
  assert.strictEqual(r.status, 501);
});

test('a página inicial agora é o globo do mundo; o chat completo continua em /chat.html', async () => {
  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /MUNDO · AO VIVO/);
  assert.match(home, /\/vendor\/globe\.gl\.min\.js/);
  const chat = await fetch(`${base}/chat.html`);
  assert.strictEqual(chat.status, 200);
  assert.match(await chat.text(), /voltar ao mundo/);
});

test('arquivos do globo são servidos localmente com o tipo certo (funciona sem CDN)', async () => {
  const js = await fetch(`${base}/vendor/globe.gl.min.js`);
  assert.strictEqual(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.ok((await js.arrayBuffer()).byteLength > 1000000);
  const geo = await (await fetch(`${base}/vendor/land.geojson`)).json();
  assert.strictEqual(geo.features.length, 127);
  const img = await fetch(`${base}/vendor/earth-day.jpg`);
  assert.strictEqual(img.headers.get('content-type'), 'image/jpeg');
  assert.strictEqual((await fetch(`${base}/mundo-dados.js`)).status, 200);
  assert.match(await (await fetch(`${base}/vendor/LICENSES.txt`)).text(), /MIT/);
});

test('/api/mundo entrega notícias, lugares e conexões para o globo', async () => {
  const monitor = require('../src/monitor');
  monitor.reset();
  require('fs').rmSync(require('path').join(process.env.JARVIS_DATA_DIR, 'mundo.json'), { force: true });
  const agora = Date.now();
  await monitor.atualizar({ agora, coletar: async () => ({ itens: [
    { fonte: 'Teste', titulo: 'Russia missile attack kills 12 in Kyiv as war escalates', resumo: '', link: 'https://ex.com/1', data: new Date(agora - 600000).toISOString() },
  ], fontes: [{ fonte: 'Teste', ok: true }] }) });
  const j = await (await fetch(`${base}/api/mundo?horas=24`)).json();
  assert.strictEqual(j.ok, true);
  assert.strictEqual(j.itens.length, 1);
  assert.deepStrictEqual(j.nos.map((n) => n.nome).sort(), ['Rússia', 'Ucrânia']);
  assert.ok(j.arcos.some((a) => a.tipo === 'impacto'));
  assert.ok(j.itens[0].hipoteses.length > 0);
  const vazio = await (await fetch(`${base}/api/mundo?lugar=${encodeURIComponent('Chile')}`)).json();
  assert.strictEqual(vazio.itens.length, 0);
});

test('/api/analisar-imagem sem chave responde 503 sem inventar previsão', async () => {
  const r = await fetch(`${base}/api/analisar-imagem`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: 'data:image/png;base64,iVBORw0KGgo=' }),
  });
  const j = await r.json();
  assert.strictEqual(r.status, 503);
  assert.strictEqual(j.ok, false);
  assert.match(j.erro, /GROQ_API_KEY/);
});

test('URL malformada em /arquivos devolve 400 em vez de 500', async () => {
  const r = await fetch(`${base}/arquivos/%E0%A4%A`);
  assert.strictEqual(r.status, 400);
});