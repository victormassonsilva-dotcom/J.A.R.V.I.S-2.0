'use strict';
// Monitor do mundo: de tempos em tempos lê as fontes de notícias, descobre ONDE cada uma acontece,
// classifica o tipo e descreve possíveis impactos. Guarda as últimas 300 e entrega, para o globo,
// os lugares (nós) e as conexões (arcos). Só LÊ notícias; não age sobre nada.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const news = require('./news');
const geo = require('./geo');
const impact = require('./impact');

const MAX_ITEMS = 300;
const MAX_ARCOS = 120;
let state = { atualizadoEm: null, fontes: [], itens: [] };
let carregado = false;
let timer = null;
let rodando = null;

function dir() {
  return process.env.JARVIS_DATA_DIR || path.join(__dirname, '..', 'data');
}
const file = () => path.join(dir(), 'mundo.json');

function carregar() {
  carregado = true;
  try {
    const d = JSON.parse(fs.readFileSync(file(), 'utf-8'));
    if (d && Array.isArray(d.itens)) state = { atualizadoEm: d.atualizadoEm || null, fontes: d.fontes || [], itens: d.itens };
  } catch {
    /* sem arquivo ainda */
  }
}
function salvar() {
  try {
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(state));
  } catch (e) {
    console.error('Monitor do mundo: não consegui salvar:', e.message);
  }
}

const idDe = (i) => crypto.createHash('sha1').update(i.link || `${i.fonte}|${i.titulo}`).digest('hex').slice(0, 16);

function enriquecer(i, agora) {
  const a = impact.analisar(i);
  return {
    id: idDe(i), fonte: i.fonte, titulo: i.titulo, resumo: i.resumo, data: i.data, link: i.link, vistoEm: agora,
    lugares: geo.localizar(`${i.titulo} ${i.resumo || ''}`, 3),
    categorias: a.categorias, severidade: a.severidade, ativos: a.ativos, hipoteses: a.hipoteses,
  };
}

const tempo = (i) => Date.parse(i.data) || i.vistoEm || 0;

// coletar é injetável para testes
async function atualizar({ coletar = news.coletar, agora = Date.now() } = {}) {
  if (rodando) return rodando;
  rodando = (async () => {
    if (!carregado) carregar();
    const { itens, fontes } = await coletar();
    const conhecidos = new Set(state.itens.map((x) => x.id));
    const novos = [];
    for (const i of itens) {
      const id = idDe(i);
      if (conhecidos.has(id)) continue;
      conhecidos.add(id);
      novos.push(enriquecer(i, agora));
    }
    if (itens.length || !state.itens.length) {
      state.itens = [...novos, ...state.itens].sort((a, b) => tempo(b) - tempo(a)).slice(0, MAX_ITEMS);
      state.atualizadoEm = new Date(agora).toISOString();
      state.fontes = fontes;
      salvar();
    }
    return { novos: novos.length, total: state.itens.length, fontes, novosItens: novos };
  })();
  try {
    return await rodando;
  } finally {
    rodando = null;
  }
}

// Nós (lugares com notícias) e arcos (ligações entre lugares citados juntos e repercussões nos centros de mercado)
function montarGrafo(itens) {
  const nos = new Map();
  const arcos = new Map();
  const addArco = (de, para, tipo, sev) => {
    if (de.nome === para.nome) return;
    const k = `${tipo}|${de.nome}|${para.nome}`;
    const a = arcos.get(k) || { tipo, de: de.nome, deLat: de.lat, deLng: de.lng, para: para.nome, paraLat: para.lat, paraLng: para.lng, qtd: 0, severidade: 0 };
    a.qtd += 1;
    a.severidade = Math.max(a.severidade, sev);
    arcos.set(k, a);
  };
  for (const it of itens) {
    for (const l of it.lugares) {
      const n = nos.get(l.nome) || { nome: l.nome, lat: l.lat, lng: l.lng, tipo: l.tipo, qtd: 0, severidade: 0, categorias: new Set(), itens: [] };
      n.qtd += 1;
      n.severidade = Math.max(n.severidade, it.severidade);
      it.categorias.forEach((c) => n.categorias.add(c.rotulo));
      n.itens.push(it.id);
      nos.set(l.nome, n);
    }
    const [origem, ...outros] = it.lugares;
    if (!origem) continue;
    for (const o of outros) addArco(origem, o, 'ligacao', it.severidade);
    if (it.severidade >= 2) {
      for (const h of geo.HUBS) {
        const [lat, lng] = geo.HUB_COORDS[h];
        addArco(origem, { nome: h, lat, lng }, 'impacto', it.severidade);
      }
    }
  }
  return {
    nos: [...nos.values()].map((n) => ({ ...n, categorias: [...n.categorias] })).sort((a, b) => b.severidade - a.severidade || b.qtd - a.qtd),
    arcos: [...arcos.values()].sort((a, b) => b.severidade - a.severidade || b.qtd - a.qtd).slice(0, MAX_ARCOS),
  };
}

// horas: janela de tempo. limite: quantas notícias devolver. categoria/lugar: filtros opcionais.
function panorama({ horas = 24, limite = 40, categoria, lugar } = {}) {
  if (!carregado) carregar();
  const corte = Date.now() - Math.max(1, Number(horas) || 24) * 3600000;
  const cat = String(categoria || '').toLowerCase();
  const lug = String(lugar || '').toLowerCase();
  let itens = state.itens.filter((i) => tempo(i) >= corte);
  if (cat) itens = itens.filter((i) => i.categorias.some((c) => c.id === cat || c.rotulo.toLowerCase().includes(cat)));
  if (lug) itens = itens.filter((i) => i.lugares.some((l) => l.nome.toLowerCase().includes(lug)));
  itens = itens.sort((a, b) => b.severidade - a.severidade || tempo(b) - tempo(a)).slice(0, Math.min(Math.max(Number(limite) || 40, 1), 100));
  return { ok: true, atualizadoEm: state.atualizadoEm, fontes: state.fontes, janelaHoras: Number(horas) || 24, itens, ...montarGrafo(itens) };
}

function start(opts = {}) {
  if (process.env.NEWS_MONITOR === 'off') return null;
  const minutos = Math.max(2, Number(process.env.NEWS_MINUTES) || 10);
  const tick = () => atualizar(opts).catch((e) => console.error('Monitor do mundo:', e.message));
  tick();
  timer = setInterval(tick, minutos * 60000);
  timer.unref();
  console.log(`Monitor do mundo ligado: lendo as fontes de notícias a cada ${minutos} min.`);
  return timer;
}

function reset() {
  state = { atualizadoEm: null, fontes: [], itens: [] };
  carregado = false;
}

module.exports = { atualizar, panorama, montarGrafo, start, reset, enriquecer, MAX_ITEMS };
