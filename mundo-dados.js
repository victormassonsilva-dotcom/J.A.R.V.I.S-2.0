(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MundoDados = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Transforma o panorama do Jarvis (/api/mundo) em dados para o globo e para o painel.
  // Funções puras, sem DOM, para poderem ser testadas.

  const SEV = ['—', 'BAIXA', 'MÉDIA', 'ALTA'];
  const ATIVOS = { ouro: 'OURO', dolar: 'DÓLAR', petroleo: 'PETRÓLEO', bolsas: 'BOLSAS', cripto: 'CRIPTO', moeda: 'MOEDA LOCAL' };
  const SETA = { '+': '▲', '-': '▼', '?': '◆' };
  const DICA = { '+': 'pressão de alta possível', '-': 'pressão de baixa possível', '?': 'efeito incerto' };

  function distanciaAngular(aLat, aLng, bLat, bLng) {
    const r = Math.PI / 180;
    const v = Math.sin(aLat * r) * Math.sin(bLat * r) + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.cos((bLng - aLng) * r);
    return Math.acos(Math.max(-1, Math.min(1, v)));
  }

  // só endereços http(s) viram link
  function seguro(url) {
    return /^https?:\/\//i.test(String(url || '')) ? String(url) : '';
  }

  function quandoRelativo(iso, agora) {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return '';
    const min = Math.max(0, Math.round(((agora === undefined ? Date.now() : agora) - t) / 60000));
    if (min < 1) return 'agora';
    if (min < 60) return `há ${min} min`;
    if (min < 1440) return `há ${Math.round(min / 60)} h`;
    return `há ${Math.round(min / 1440)} d`;
  }

  function chipsAtivos(ativos) {
    return Object.entries(ativos || {}).map(([k, v]) => ({ nome: ATIVOS[k] || k.toUpperCase(), seta: SETA[v] || SETA['?'], dica: DICA[v] || DICA['?'] }));
  }

  // pontos nos lugares com notícia
  function pontos(nos) {
    return (nos || []).map((n) => ({
      kind: 'noticia', nome: n.nome, lat: n.lat, lng: n.lng, qtd: n.qtd, severidade: n.severidade,
      raio: Math.min(0.22 + Math.min(n.qtd, 6) * 0.05 + n.severidade * 0.04, 0.6),
      alt: 0.012 + n.severidade * 0.006,
    }));
  }

  // anéis pulsando: quanto mais grave, maior, mais rápido e mais forte
  function aneis(nos) {
    const periodo = [0, 2800, 1800, 1000];
    const alfa = [0, 0.35, 0.55, 0.85];
    return (nos || []).filter((n) => n.severidade >= 1).map((n) => ({
      lat: n.lat, lng: n.lng, nome: n.nome,
      maxR: 2 + n.severidade * 2.2 + Math.min(n.qtd, 5) * 0.3,
      speed: 1 + n.severidade * 0.6,
      period: periodo[n.severidade] || 2800,
      alpha: alfa[n.severidade] || 0.35,
    }));
  }

  // arcos: "ligacao" (lugares citados juntos) e "impacto" (possível repercussão nos centros de mercado)
  function arcos(lista) {
    return (lista || []).map((a) => {
      const d = distanciaAngular(a.deLat, a.deLng, a.paraLat, a.paraLng);
      const impacto = a.tipo === 'impacto';
      return {
        tipo: a.tipo,
        startLat: a.deLat, startLng: a.deLng, endLat: a.paraLat, endLng: a.paraLng,
        altitude: Math.min(impacto ? 0.5 : 0.4, (impacto ? 0.16 : 0.1) + d * 0.1),
        dash: impacto ? 0.22 : 0.4,
        gapLen: impacto ? 0.28 : 0.2,
        animate: Math.max(900, (impacto ? 2600 : 3400) - a.severidade * 500),
        alpha: 0.35 + a.severidade * 0.18,
        stroke: 0.2 + a.severidade * 0.12,
        label: impacto ? `${a.de} → ${a.para}: possível repercussão (hipótese)` : `${a.de} ↔ ${a.para}`,
      };
    });
  }

  function paraGlobo(mundo) {
    const todos = arcos((mundo && mundo.arcos) || []);
    return {
      pontos: pontos(mundo && mundo.nos),
      aneis: aneis(mundo && mundo.nos),
      arcosLigacao: todos.filter((a) => a.tipo === 'ligacao'),
      arcosImpacto: todos.filter((a) => a.tipo === 'impacto'),
    };
  }

  // notícias de gravidade ALTA que ainda não tinham aparecido
  function novosAltos(idsAntigos, itens) {
    const vistos = new Set(idsAntigos || []);
    return (itens || []).filter((i) => i.severidade >= 3 && !vistos.has(i.id));
  }

  return { SEV, ATIVOS, SETA, DICA, distanciaAngular, seguro, quandoRelativo, chipsAtivos, pontos, aneis, arcos, paraGlobo, novosAltos };
});
