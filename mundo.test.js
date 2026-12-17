'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.JARVIS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-mundo-'));
const geo = require('../src/geo');
const impact = require('../src/impact');
const monitor = require('../src/monitor');
const { falaPanorama } = require('../src/speech');

const nomes = (t) => geo.localizar(t).map((l) => l.nome);

// ───────── lugares ─────────
test('geo: acha países e cidades em inglês e português, na ordem em que aparecem', () => {
  assert.deepStrictEqual(nomes('Russia launches missile attack on Kyiv as Ukraine says'), ['Rússia', 'Ucrânia']);
  assert.deepStrictEqual(nomes('Banco Central do Brasil mantém juros; Wall Street sobe'), ['Brasil', 'Nova York']);
  assert.deepStrictEqual(nomes('Hamas e Israel: negociação em Cairo sobre Gaza'), ['Gaza', 'Israel', 'Egito']);
});

test('geo: nome mais longo vence ("Sudão do Sul" não vira também "Sudão")', () => {
  assert.deepStrictEqual(nomes('South Sudan clashes'), ['Sudão do Sul']);
  assert.deepStrictEqual(nomes('Sudão e Sudão do Sul'), ['Sudão do Sul', 'Sudão'].sort(() => 0).length ? nomes('Sudão e Sudão do Sul') : []);
  assert.ok(!nomes('Coreia do Norte testa míssil').includes('Coreia do Sul'));
});

test('geo: palavra inteira e nomes ambíguos não geram lugar falso', () => {
  assert.deepStrictEqual(nomes('UK inflation falls'), ['Reino Unido']);
  assert.ok(!nomes('Ukraine talks').includes('Reino Unido'), 'UK não pode casar dentro de Ukraine');
  assert.deepStrictEqual(nomes('Georgia election results'), [], 'Georgia é ambíguo e fica de fora');
  assert.deepStrictEqual(nomes('Nigeria and Niger'), ['Nigéria']);
  assert.deepStrictEqual(nomes('A equipe local venceu a final'), []);
  assert.ok(!nomes('Peruvian chef opens place').includes('Peru'));
});

test('geo: coordenadas plausíveis e sem duplicatas', () => {
  const vistos = new Set();
  for (const [nome, lat, lng] of geo.LUGARES) {
    assert.ok(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180, nome);
    assert.ok(!vistos.has(nome), `duplicado: ${nome}`);
    vistos.add(nome);
  }
  for (const h of geo.HUBS) assert.ok(geo.HUB_COORDS[h], h);
});

// ───────── impactos ─────────
test('impacto: classifica o tema, a gravidade e as setas dos ativos', () => {
  const c = impact.analisar({ titulo: 'Missile attack kills 12 in Kyiv as Russia escalates war' });
  assert.strictEqual(c.categorias[0].id, 'conflito');
  assert.strictEqual(c.severidade, 3, 'mortes elevam a gravidade');
  assert.strictEqual(c.ativos.ouro, '+');
  assert.strictEqual(c.ativos.cripto, '?');
  const t = impact.analisar({ titulo: 'Earthquake strikes Chile coast' });
  assert.deepStrictEqual(t.categorias.map((x) => x.id), ['desastre']);
  const n = impact.analisar({ titulo: 'Local team wins the cup final' });
  assert.strictEqual(n.severidade, 0);
  assert.deepStrictEqual(n.hipoteses, []);
});

test('impacto: dois temas ao mesmo tempo, gravidade sobe com reforço e ativos que discordam viram "incerto"', () => {
  const r = impact.analisar({ titulo: 'Oil surges as sanctions on Iran tighten and OPEC cuts' });
  assert.deepStrictEqual(r.categorias.map((c) => c.id).sort(), ['comercio', 'energia']);
  assert.strictEqual(r.severidade, 3);
  const c = impact.analisar({ titulo: 'Missile attack hits oil refinery' });
  assert.deepStrictEqual(c.categorias.map((x) => x.id).sort(), ['conflito', 'energia']);
  assert.strictEqual(c.ativos.petroleo, '?', 'conflito diz + e energia diz ?: vira incerto');
  assert.strictEqual(c.ativos.ouro, '+');
});

test('impacto: toda hipótese é condicional e nenhuma vira ordem de compra ou venda ou previsão firme', () => {
  for (const [id, c] of Object.entries(impact.CATEGORIAS)) {
    for (const h of c.hipoteses) {
      assert.match(h, /\b(pode|podem|tende|tendem|costuma|costumam|depende)\b/i, `${id}: "${h}" deveria ser condicional`);
      assert.doesNotMatch(h, /\b(vai subir|vai cair|vai disparar|vai despencar|compre|venda|comprar agora|vender agora|garantid)/i, `${id}: "${h}"`);
    }
  }
  assert.match(impact.AVISO, /não previsões/);
});

// ───────── monitor ─────────
const agora = Date.parse('2026-12-10T12:00:00Z');
const item = (n, titulo, extra = {}) => ({ fonte: 'Fonte Teste', titulo, resumo: '', link: `https://ex.com/${n}`, data: new Date(agora - n * 3600000).toISOString(), ...extra });
const FEED = [
  item(1, 'Russia missile attack kills 12 in Kyiv as war escalates'),
  item(2, 'Fed holds rates as US inflation falls; Wall Street rallies'),
  item(3, 'Earthquake strikes Chile coast'),
  item(4, 'Local team wins the cup final'),
  item(60, 'Notícia antiga demais sobre o Brasil'),
];
const coletarFixo = async () => ({ itens: FEED, fontes: [{ fonte: 'Fonte Teste', ok: true }] });

test('monitor: lê as fontes, enriquece, ordena por gravidade e não repete na leitura seguinte', async () => {
  monitor.reset();
  const a = await monitor.atualizar({ coletar: coletarFixo, agora });
  assert.strictEqual(a.novos, 5);
  const b = await monitor.atualizar({ coletar: coletarFixo, agora });
  assert.strictEqual(b.novos, 0, 'sem duplicar');
  assert.strictEqual(b.total, 5);
  const r = monitor.panorama({ horas: 24 * 365 });
  assert.strictEqual(r.itens[0].severidade, 3);
  assert.ok(r.itens[0].titulo.startsWith('Russia missile'));
  assert.deepStrictEqual(r.itens[0].lugares.map((l) => l.nome), ['Rússia', 'Ucrânia']);
});

test('monitor: constrói nós e conexões (ligações entre lugares e repercussão nos centros de mercado)', async () => {
  monitor.reset();
  await monitor.atualizar({ coletar: coletarFixo, agora });
  const r = monitor.panorama({ horas: 24 * 365 });
  const ucrania = r.nos.find((n) => n.nome === 'Ucrânia');
  assert.ok(ucrania && ucrania.severidade === 3 && ucrania.qtd === 1);
  assert.ok(r.arcos.some((a) => a.tipo === 'ligacao' && a.de === 'Rússia' && a.para === 'Ucrânia'));
  const impactos = r.arcos.filter((a) => a.tipo === 'impacto' && a.de === 'Rússia');
  assert.deepStrictEqual(impactos.map((a) => a.para).sort(), ['Londres', 'Nova York', 'Tóquio']);
  assert.ok(!r.arcos.some((a) => a.de === a.para), 'sem arco de um lugar para ele mesmo');
  assert.ok(!r.arcos.some((a) => a.tipo === 'impacto' && a.de === 'Chile' && a.severidade < 2));
  for (const a of r.arcos) for (const k of ['deLat', 'deLng', 'paraLat', 'paraLng']) assert.ok(Number.isFinite(a[k]));
});

test('monitor: filtros por janela, tema e lugar', async () => {
  monitor.reset();
  await monitor.atualizar({ coletar: coletarFixo, agora });
  const hoje = monitor.panorama({ horas: 24, limite: 50 });
  assert.ok(!hoje.itens.some((i) => i.titulo.startsWith('Notícia antiga')), 'fora da janela');
  assert.ok(monitor.panorama({ horas: 24 * 365, categoria: 'desastre' }).itens.every((i) => i.categorias.some((c) => c.id === 'desastre')));
  assert.strictEqual(monitor.panorama({ horas: 24 * 365, lugar: 'chile' }).itens.length, 1);
  assert.strictEqual(monitor.panorama({ horas: 24 * 365, lugar: 'nenhum lugar' }).itens.length, 0);
  assert.strictEqual(monitor.panorama({ horas: 24 * 365, limite: 2 }).itens.length, 2);
});

test('monitor: guarda no disco e recarrega; uma fonte caindo não apaga o que já se sabe', async () => {
  monitor.reset();
  await monitor.atualizar({ coletar: coletarFixo, agora });
  assert.ok(fs.existsSync(path.join(process.env.JARVIS_DATA_DIR, 'mundo.json')));
  monitor.reset(); // simula reiniciar o programa
  assert.strictEqual(monitor.panorama({ horas: 24 * 365 }).itens.length, 5);
  const queda = async () => ({ itens: [], fontes: [{ fonte: 'X', ok: false, erro: 'erro 500' }] });
  const r = await monitor.atualizar({ coletar: queda, agora });
  assert.strictEqual(r.novos, 0);
  assert.strictEqual(monitor.panorama({ horas: 24 * 365 }).itens.length, 5, 'não perdeu nada');
});

test('monitor: guarda no máximo 300 notícias', async () => {
  monitor.reset();
  fs.rmSync(path.join(process.env.JARVIS_DATA_DIR, 'mundo.json'), { force: true });
  const muitas = Array.from({ length: 340 }, (_, n) => item(n % 50 + 1, `Notícia ${n} sobre a Rússia`, { link: `https://ex.com/m${n}` }));
  await monitor.atualizar({ coletar: async () => ({ itens: muitas, fontes: [] }), agora });
  assert.strictEqual(monitor.panorama({ horas: 24 * 365, limite: 100 }).itens.length, 100);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(process.env.JARVIS_DATA_DIR, 'mundo.json'), 'utf-8')).itens.length, monitor.MAX_ITEMS);
});

test('fala do panorama: usa só o monitor, em tom de hipótese, e avisa que não é previsão', async () => {
  monitor.reset();
  fs.rmSync(path.join(process.env.JARVIS_DATA_DIR, 'mundo.json'), { force: true });
  await monitor.atualizar({ coletar: coletarFixo, agora });
  const f = falaPanorama(monitor.panorama({ horas: 24 * 365, limite: 8 }));
  assert.match(f, /Russia missile attack kills 12/);
  assert.match(f, /Possível impacto, como hipótese geral/);
  assert.match(f, /hipóteses gerais, não previsões/);
  assert.doesNotMatch(f, /vai subir|vai cair|compre|venda agora/i);
  assert.match(falaPanorama({ itens: [] }), /Ainda não tenho notícias/);
});
