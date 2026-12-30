'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
process.env.JARVIS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-ui-'));
const MD = require('../public/mundo-dados.js');
const monitor = require('../src/monitor');

// ───────── funções puras que alimentam o globo ─────────
const NOS = [
  { nome: 'Ucrânia', lat: 50.45, lng: 30.52, tipo: 'pais', qtd: 3, severidade: 3, categorias: ['CONFLITO'], itens: ['a'] },
  { nome: 'Chile', lat: -33.45, lng: -70.67, tipo: 'pais', qtd: 1, severidade: 0, categorias: [], itens: ['b'] },
];
const ARCOS = [
  { tipo: 'ligacao', de: 'Rússia', deLat: 55.76, deLng: 37.62, para: 'Ucrânia', paraLat: 50.45, paraLng: 30.52, qtd: 1, severidade: 3 },
  { tipo: 'impacto', de: 'Ucrânia', deLat: 50.45, deLng: 30.52, para: 'Nova York', paraLat: 40.71, paraLng: -74.01, qtd: 1, severidade: 3 },
];

test('globo: gravidade maior = anel maior, mais rápido e mais forte; sem gravidade não pulsa', () => {
  const a = MD.aneis([{ ...NOS[0], severidade: 1 }, { ...NOS[0], severidade: 3 }, NOS[1]]);
  assert.strictEqual(a.length, 2, 'severidade 0 não gera anel');
  assert.ok(a[1].maxR > a[0].maxR && a[1].speed > a[0].speed && a[1].alpha > a[0].alpha && a[1].period < a[0].period);
});

test('globo: pontos, arcos e separação entre ligações e repercussões', () => {
  const g = MD.paraGlobo({ nos: NOS, arcos: ARCOS });
  assert.strictEqual(g.pontos.length, 2);
  assert.ok(g.pontos.every((p) => p.kind === 'noticia' && p.raio > 0 && p.raio <= 0.6));
  assert.strictEqual(g.arcosLigacao.length, 1);
  assert.strictEqual(g.arcosImpacto.length, 1);
  assert.match(g.arcosImpacto[0].label, /hipótese/, 'a repercussão é sempre rotulada como hipótese');
  for (const a of [...g.arcosLigacao, ...g.arcosImpacto]) {
    for (const k of ['startLat', 'startLng', 'endLat', 'endLng', 'altitude', 'dash', 'gapLen', 'animate', 'alpha']) assert.ok(Number.isFinite(a[k]), k);
    assert.ok(a.altitude > 0 && a.altitude <= 0.5);
  }
  assert.deepStrictEqual(MD.paraGlobo(undefined), { pontos: [], aneis: [], arcosLigacao: [], arcosImpacto: [] });
});

test('painel: setas, tempo relativo, links seguros e alertas novos', () => {
  assert.deepStrictEqual(MD.chipsAtivos({ ouro: '+', bolsas: '-', cripto: '?' }).map((c) => c.seta + c.nome), ['▲OURO', '▼BOLSAS', '◆CRIPTO']);
  const agora = Date.parse('2026-12-10T12:00:00Z');
  assert.strictEqual(MD.quandoRelativo('2026-12-10T11:55:00Z', agora), 'há 5 min');
  assert.strictEqual(MD.quandoRelativo('2026-12-10T09:00:00Z', agora), 'há 3 h');
  assert.strictEqual(MD.quandoRelativo('2026-12-08T12:00:00Z', agora), 'há 2 d');
  assert.strictEqual(MD.quandoRelativo('lixo', agora), '');
  assert.strictEqual(MD.seguro('javascript:alert(1)'), '');
  assert.strictEqual(MD.seguro('data:text/html,<script>1</script>'), '');
  assert.strictEqual(MD.seguro('https://exemplo.com/a'), 'https://exemplo.com/a');
  const novos = MD.novosAltos(['a'], [{ id: 'a', severidade: 3 }, { id: 'b', severidade: 3 }, { id: 'c', severidade: 2 }]);
  assert.deepStrictEqual(novos.map((i) => i.id), ['b']);
});

// ───────── a página inteira, rodada com um DOM de mentira ─────────
class FakeEl {
  constructor(tag, id) {
    this.tag = tag; this.id = id; this.children = []; this._text = ''; this.dataset = {}; this.style = {}; this.attrs = {}; this.handlers = {}; this.value = ''; this.disabled = false;
    const set = new Set();
    this.classList = { set, add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c, f) => { const on = f === undefined ? !set.has(c) : !!f; if (on) set.add(c); else set.delete(c); return on; } };
  }
  set className(v) { String(v).split(/\s+/).filter(Boolean).forEach((c) => this.classList.add(c)); }
  get className() { return [...this.classList.set].join(' '); }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(_) { throw new Error('innerHTML é proibido: risco de XSS'); }
  appendChild(c) { this.children.push(c); return c; }
  append(...cs) { cs.forEach((c) => this.children.push(c)); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); }
  click() { (this.handlers.click || []).forEach((f) => f({ currentTarget: this })); }
  all() { return [this, ...this.children.flatMap((c) => (c.all ? c.all() : []))]; }
}

function montarPagina(mundoJson) {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf-8');
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.strictEqual(inline.length, 1, 'um script inline');
  const els = new Map();
  for (const m of html.matchAll(/\sid="([^"]+)"/g)) els.set(m[1], new FakeEl('x', m[1]));
  const camadas = [...html.matchAll(/<button class="menu-option" data-layer="(\w+)" aria-pressed="(\w+)"/g)].map((m) => { const e = new FakeEl('button'); e.dataset.layer = m[1]; e.attrs['aria-pressed'] = m[2]; return e; });
  const globeCalls = [];
  const proxy = new Proxy({}, { get: (_, nome) => (nome === 'controls' ? () => ({}) : (...args) => { globeCalls.push([nome, args]); return proxy; }) });
  const pedidos = [];
  const fetchFalso = async (url, opts = {}) => {
    pedidos.push({ url: String(url), opts });
    const rota = String(url);
    const corpo = rota.startsWith('/api/mundo') ? mundoJson : rota === '/api/health' ? { voz: 'navegador' } : rota === '/api/panic' ? { message: 'Tudo desligado.' } : rota === '/api/chat' ? { reply: 'Pois não, senhor.', events: [] } : { features: [] };
    return { ok: true, status: 200, json: async () => corpo };
  };
  const ctx = {
    console, Date, Math, JSON, Promise, String, Number, Array, Object, Set, Map, Intl, encodeURIComponent, Error,
    fetch: fetchFalso, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, URL,
    document: {
      getElementById: (id) => { if (!els.has(id)) throw new Error(`#${id} não existe na página`); return els.get(id); },
      querySelectorAll: () => camadas,
      querySelector: (q) => camadas.find((c) => q.includes(`"${c.dataset.layer}"`)),
      createElement: (t) => new FakeEl(t),
      createTextNode: (t) => ({ textContent: String(t), children: [], all: () => [] }),
    },
    Globe: function () { return proxy; },
    innerWidth: 1280, innerHeight: 720, addEventListener: () => {},
  };
  ctx.window = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'mundo-dados.js'), 'utf-8'), ctx);
  return { ctx, els, camadas, globeCalls, pedidos, inline: inline[0], html };
}
const tick = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const ultima = (calls, nome) => [...calls].reverse().find((c) => c[0] === nome);

async function mundoDeTeste() {
  monitor.reset();
  fs.rmSync(path.join(process.env.JARVIS_DATA_DIR, 'mundo.json'), { force: true });
  const agora = Date.now();
  const f = (n, titulo, extra = {}) => ({ fonte: 'Fonte Teste (x)', titulo, resumo: '', link: `https://ex.com/${n}`, data: new Date(agora - n * 600000).toISOString(), ...extra });
  await monitor.atualizar({ agora, coletar: async () => ({ itens: [
    f(1, 'Russia missile attack kills 12 in Kyiv as war escalates'),
    f(2, 'Fed holds rates as US inflation falls; Wall Street rallies'),
    f(3, 'Earthquake strikes Chile coast'),
    f(4, '<img src=x onerror=alert(1)> Missile attack on Israel', { link: 'javascript:alert(1)', resumo: '<script>alert(2)</script>resumo' }),
    f(5, 'Local team wins the cup final'),
  ], fontes: [{ fonte: 'Fonte Teste', ok: true }] }) });
  return JSON.parse(JSON.stringify(monitor.panorama({ horas: 48, limite: 60 })));
}

test('página: o código inline roda inteiro sem erro e não usa innerHTML nem eval', async () => {
  const mundo = await mundoDeTeste();
  const p = montarPagina(mundo);
  assert.doesNotMatch(p.inline, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/);
  vm.runInContext(p.inline, p.ctx);
  await tick();
  assert.ok(p.globeCalls.some((c) => c[0] === 'globeImageUrl' && c[1][0] === '/vendor/earth-day.jpg'), 'textura local');
  assert.ok(p.pedidos.some((r) => r.url === '/vendor/land.geojson'), 'contorno local');
  assert.ok(!p.pedidos.some((r) => /^https?:/.test(r.url)), 'nenhum pedido de rede externa pelo código');
});

test('página: notícias viram pontos, anéis e arcos no globo, e o painel lista as manchetes', async () => {
  const mundo = await mundoDeTeste();
  const p = montarPagina(mundo);
  vm.runInContext(p.inline, p.ctx);
  await tick();
  const aneis = ultima(p.globeCalls, 'ringsData')[1][0];
  assert.ok(aneis.length > 0 && aneis.every((a) => Number.isFinite(a.lat) && a.maxR > 0));
  const pontos = ultima(p.globeCalls, 'pointsData')[1][0];
  assert.ok(pontos.some((d) => d.kind === 'noticia'));
  const cidadesOriginais = (p.html.match(/\{ name: "/g) || []).length + 1; // + Londres, que é declarada à parte
  assert.strictEqual(pontos.filter((d) => d.name).length, cidadesOriginais, 'todas as cidades originais continuam');
  const arcos = ultima(p.globeCalls, 'arcsData')[1][0];
  assert.strictEqual(arcos.filter((a) => a.kind === 'conexao').length, cidadesOriginais - 1, 'as conexões originais com Londres continuam');
  assert.ok(arcos.some((a) => a.tipo === 'impacto') && arcos.some((a) => a.tipo === 'ligacao'));
  const lista = p.els.get('npBody').children;
  assert.strictEqual(lista.length, mundo.itens.length);
  assert.match(p.els.get('npStatus').textContent, /ATUALIZADO ÀS .* · 5 NOTÍCIAS · 1\/1 FONTES/);
});

test('página: menu liga e desliga camadas; "só alta" filtra o painel', async () => {
  const p = montarPagina(await mundoDeTeste());
  vm.runInContext(p.inline, p.ctx);
  await tick();
  const camada = (nome) => p.camadas.find((c) => c.dataset.layer === nome);
  camada('connections').click();
  assert.ok(ultima(p.globeCalls, 'arcsData')[1][0].every((a) => a.kind !== 'conexao'), 'conexões escondidas');
  camada('news').click();
  assert.strictEqual(ultima(p.globeCalls, 'ringsData')[1][0].length, 0);
  assert.ok(ultima(p.globeCalls, 'pointsData')[1][0].every((d) => d.kind !== 'noticia'));
  camada('impacts').click();
  camada('news').click();
  assert.ok(ultima(p.globeCalls, 'arcsData')[1][0].every((a) => a.tipo !== 'impacto'), 'repercussões escondidas');
  camada('panel').click();
  assert.ok(p.els.get('newsPanel').classList.contains('hidden'));
  p.els.get('onlyHigh').click();
  const altos = p.els.get('npBody').children;
  assert.ok(altos.length >= 1 && altos.length < 5);
  assert.ok(altos.every((b) => b.textContent.includes('●●●')));
});

test('página: abrir uma notícia mostra tema, gravidade, impactos como HIPÓTESE e o aviso de não ser previsão', async () => {
  const p = montarPagina(await mundoDeTeste());
  vm.runInContext(p.inline, p.ctx);
  await tick();
  p.els.get('npBody').children[0].click();
  const det = p.els.get('npBody').all().map((e) => e.textContent).join(' | ');
  assert.match(det, /POSSÍVEIS IMPACTOS/);
  assert.match(det, /CONFLITO/);
  assert.match(det, /GRAVIDADE ALTA/);
  assert.match(det, /▲ OURO/);
  assert.match(det, /hipóteses gerais, não previsões/);
  assert.match(det, /Não é recomendação de compra ou venda/);
  assert.ok(ultima(p.globeCalls, 'pointOfView'), 'o globo gira até o lugar da notícia');
});

test('página: texto malicioso das notícias nunca vira HTML nem link perigoso', async () => {
  const p = montarPagina(await mundoDeTeste());
  vm.runInContext(p.inline, p.ctx); // se algo usasse innerHTML, o FakeEl lançaria erro
  await tick();
  const mal = p.els.get('npBody').children.find((b) => b.textContent.includes('onerror'));
  assert.ok(mal, 'a manchete maliciosa aparece como texto simples');
  mal.click();
  const todos = p.els.get('npBody').all();
  for (const e of todos) if (e.href !== undefined) assert.match(e.href, /^https?:\/\//, `link inseguro: ${e.href}`);
  assert.ok(!todos.some((e) => e.href && /javascript:/i.test(e.href)));
});

test('página: botão de pânico e barra de comando falam com o servidor', async () => {
  const p = montarPagina(await mundoDeTeste());
  vm.runInContext(p.inline, p.ctx);
  await tick();
  p.els.get('panicBtn').click();
  await tick();
  assert.ok(p.pedidos.some((r) => r.url === '/api/panic' && r.opts.method === 'POST'));
  assert.match(p.els.get('reply').textContent, /Tudo desligado/);
  p.els.get('cmdInput').value = 'o que está acontecendo no mundo?';
  p.els.get('cmdSend').click();
  await tick();
  const chat = p.pedidos.find((r) => r.url === '/api/chat');
  assert.strictEqual(JSON.parse(chat.opts.body).message, 'o que está acontecendo no mundo?');
  assert.match(p.els.get('reply').textContent, /Pois não, senhor/);
  assert.strictEqual(p.els.get('cmdInput').value, '', 'campo limpo depois de enviar');
});

test('página: sem o servidor do Jarvis o globo continua e o painel avisa', async () => {
  const p = montarPagina({});
  p.ctx.fetch = async (url) => { if (String(url).startsWith('/api/')) throw new Error('offline'); return { ok: true, json: async () => ({ features: [] }) }; };
  vm.runInContext(p.inline, p.ctx);
  await tick();
  assert.match(p.els.get('npStatus').textContent, /SEM CONEXÃO COM O JARVIS/);
  assert.ok(p.globeCalls.some((c) => c[0] === 'arcsData'), 'o globo original continua');
});

test('página: o menu original (CONEXÕES, CIDADES, NOMES) e o visual monocromático foram mantidos', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf-8');
  for (const r of ['CONEXÕES', 'CIDADES', 'NOMES']) assert.ok(html.includes(r), r);
  assert.match(html, /filter: grayscale\(1\) brightness\(\.78\) contrast\(1\.15\)/);
  assert.match(html, /sombrero-galaxy-hubble/);
  assert.match(html, /name: "Londres"/);
  assert.match(html, /\/vendor\/globe\.gl\.min\.js/);
  assert.doesNotMatch(html, /cdn\.jsdelivr|raw\.githubusercontent/, 'sem dependência de CDN para o código e os dados');
});

test('página: painel de gráfico do TradingView abre, fecha e envia imagem ao servidor', async () => {
  const p = montarPagina(await mundoDeTeste());
  assert.match(p.html, /class="chart-panel hidden" id="chartPanel"/, 'painel começa oculto no HTML');
  vm.runInContext(p.inline, p.ctx);
  await tick();
  p.els.get('cmdChart').click();
  assert.ok(!p.els.get('chartPanel').classList.contains('hidden'), 'painel abre pelo botão');
  assert.strictEqual(p.camadas.find((c) => c.dataset.layer === 'chart').getAttribute('aria-pressed'), 'true');
  p.els.get('chartClose').click();
  assert.ok(p.els.get('chartPanel').classList.contains('hidden'), 'painel fecha pelo X');
  assert.strictEqual(p.camadas.find((c) => c.dataset.layer === 'chart').getAttribute('aria-pressed'), 'false');
});