'use strict';
// Classifica uma notícia e descreve POSSÍVEIS impactos nos mercados.
// Isto NÃO é previsão. São hipóteses gerais, escritas de propósito em linguagem condicional,
// porque o mercado pode já ter precificado o fato e a reação real depende do contexto.
const { norm, wordRe } = require('./text');

const CATEGORIAS = {
  conflito: {
    rotulo: 'CONFLITO', base: 2,
    palavras: ['war', 'guerra', 'missile', 'missil', 'airstrike', 'air strike', 'ataque aereo', 'bombing', 'bombardeio', 'invasion', 'invasao', 'troops', 'tropas', 'ceasefire', 'cessar-fogo', 'cessar fogo', 'military', 'militar', 'attack', 'ataque', 'drone', 'hostage', 'refem', 'conflict', 'conflito', 'coup', 'golpe'],
    hipoteses: ['Tensão geopolítica costuma aumentar a procura por ativos de proteção, como ouro e dólar.', 'Bolsas e outros ativos de risco podem sofrer pressão no curto prazo, dependendo do tamanho e da duração do conflito.', 'Se a região produz ou escoa petróleo e gás, os preços de energia podem subir.'],
    ativos: { ouro: '+', dolar: '+', petroleo: '+', bolsas: '-', cripto: '?' },
  },
  energia: {
    rotulo: 'ENERGIA', base: 2,
    palavras: ['oil', 'petroleo', 'crude', 'brent', 'opec', 'opep', 'natural gas', 'gas natural', 'pipeline', 'gasoduto', 'oleoduto', 'refinery', 'refinaria', 'lng'],
    hipoteses: ['Mudanças na oferta de petróleo e gás tendem a mover os preços de energia e, com atraso, a inflação.', 'Países exportadores podem ver suas moedas se fortalecer; os importadores, o contrário.'],
    ativos: { petroleo: '?' },
  },
  juros: {
    rotulo: 'JUROS E INFLAÇÃO', base: 2,
    palavras: ['interest rate', 'interest rates', 'taxa de juros', 'juros', 'federal reserve', 'fed', 'banco central', 'central bank', 'copom', 'selic', 'ecb', 'bce', 'rate cut', 'rate hike', 'corte de juros', 'alta de juros', 'inflation', 'inflacao', 'cpi', 'ipca', 'payroll', 'powell'],
    hipoteses: ['Juros mais altos tendem a pressionar ativos de risco (bolsas, cripto) e a fortalecer o dólar; cortes tendem ao efeito contrário.', 'Inflação acima do esperado costuma aumentar a aposta em juros altos por mais tempo.'],
    ativos: { dolar: '?', bolsas: '?', cripto: '?' },
  },
  comercio: {
    rotulo: 'COMÉRCIO E SANÇÕES', base: 2,
    palavras: ['tariff', 'tariffs', 'tarifa', 'tarifas', 'trade war', 'guerra comercial', 'sanction', 'sanctions', 'sancao', 'sancoes', 'embargo', 'export ban', 'trade deal', 'acordo comercial', 'supply chain', 'cadeia de suprimentos'],
    hipoteses: ['Tarifas e sanções podem encarecer produtos, atrapalhar cadeias de suprimento e afetar as moedas e as empresas dos países envolvidos.', 'Escaladas comerciais costumam aumentar a aversão a risco; acordos costumam aliviar.'],
    ativos: { bolsas: '-', cripto: '?' },
  },
  politica: {
    rotulo: 'POLÍTICA', base: 1,
    palavras: ['election', 'elections', 'eleicao', 'eleicoes', 'vote', 'voto', 'president', 'presidente', 'prime minister', 'primeiro-ministro', 'parliament', 'parlamento', 'protest', 'protests', 'protesto', 'protestos', 'impeachment', 'resigns', 'resign', 'renuncia', 'shutdown'],
    hipoteses: ['Incerteza política tende a aumentar a volatilidade da moeda e dos juros do país envolvido.'],
    ativos: { moeda: '?' },
  },
  cripto: {
    rotulo: 'CRIPTO', base: 1,
    palavras: ['bitcoin', 'btc', 'ethereum', 'crypto', 'cripto', 'criptomoeda', 'criptomoedas', 'cryptocurrency', 'stablecoin', 'binance', 'coinbase', 'blockchain', 'altcoin', 'etf de bitcoin', 'bitcoin etf'],
    hipoteses: ['Notícias regulatórias, de ETFs e de segurança de corretoras costumam mover o mercado de cripto no curto prazo.'],
    ativos: { cripto: '?' },
  },
  desastre: {
    rotulo: 'DESASTRE', base: 2,
    palavras: ['earthquake', 'terremoto', 'tsunami', 'hurricane', 'furacao', 'typhoon', 'tufao', 'flood', 'floods', 'enchente', 'inundacao', 'wildfire', 'wildfires', 'incendio florestal', 'volcano', 'vulcao', 'drought', 'seca', 'cyclone', 'ciclone'],
    hipoteses: ['O impacto humano é a prioridade. Economicamente, pode afetar produção, transporte e seguros na região, e puxar preços de alimentos ou de energia se atingir polos produtores.'],
    ativos: {},
  },
  saude: {
    rotulo: 'SAÚDE', base: 2,
    palavras: ['outbreak', 'surto', 'pandemic', 'pandemia', 'epidemic', 'epidemia', 'virus', 'vaccine', 'vacina', 'oms', 'quarantine', 'quarentena'],
    hipoteses: ['Surtos de doença podem afetar viagens, comércio e o ânimo dos mercados; o efeito depende de quão rápido a doença se espalha.'],
    ativos: { bolsas: '-' },
  },
  tecnologia: {
    rotulo: 'TECNOLOGIA', base: 1,
    palavras: ['chip', 'chips', 'semiconductor', 'semicondutor', 'artificial intelligence', 'inteligencia artificial', 'openai', 'antitrust', 'data center', 'cyberattack', 'ciberataque', 'tsmc', 'nvidia'],
    hipoteses: ['Regras, restrições a chips e resultados de grandes empresas de tecnologia podem mover as ações do setor e o ânimo de ativos de risco.'],
    ativos: { bolsas: '?' },
  },
  economia: {
    rotulo: 'ECONOMIA', base: 2,
    palavras: ['gdp', 'pib', 'recession', 'recessao', 'unemployment', 'desemprego', 'jobs report', 'layoffs', 'demissoes', 'default', 'calote', 'debt', 'divida', 'bankruptcy', 'falencia', 'bank run', 'imf', 'fmi'],
    hipoteses: ['Dados fracos de atividade e emprego podem reforçar apostas de corte de juros; sustos com dívida ou bancos aumentam a aversão a risco.'],
    ativos: { bolsas: '?' },
  },
};

const REFORCOS = ['killed', 'kills', 'killing', 'deaths', 'matou', 'dead', 'dies', 'death toll', 'mortos', 'mortes', 'morreram', 'nuclear', 'invasion', 'invasao', 'default', 'calote', 'collapse', 'colapso', 'emergency', 'emergencia', 'crash', 'plunge', 'despenca', 'surge', 'surges', 'surged', 'soars', 'plunges', 'plunged', 'collapses', 'collapsed', 'dispara', 'record', 'recorde', 'explosion', 'explosao', 'massacre', 'genocide'];

const compile = (list) => list.map((k) => wordRe(k));
const RE = Object.fromEntries(Object.entries(CATEGORIAS).map(([id, c]) => [id, compile(c.palavras)]));
const RE_REFORCO = compile(REFORCOS);
const count = (res, text) => res.reduce((n, re) => { re.lastIndex = 0; return n + (re.test(text) ? 1 : 0); }, 0);

const AVISO = 'Hipóteses gerais, não previsões. O mercado pode já ter reagido, e o efeito real depende do contexto.';

// item: { titulo, resumo } -> { categorias, severidade, ativos, hipoteses, aviso }
function analisar(item) {
  const text = ` ${norm(`${item.titulo || ''} ${item.resumo || ''}`)} `;
  const hits = Object.keys(CATEGORIAS).map((id) => ({ id, n: count(RE[id], text) })).filter((h) => h.n > 0).sort((a, b) => b.n - a.n);
  const top = hits.slice(0, 2);
  if (!top.length) return { categorias: [], severidade: 0, ativos: {}, hipoteses: [], aviso: AVISO };
  let sev = Math.max(...top.map((h) => CATEGORIAS[h.id].base));
  if (count(RE_REFORCO, text) > 0) sev += 1;
  sev = Math.min(sev, 3);
  const ativos = {};
  for (const h of top) {
    for (const [a, d] of Object.entries(CATEGORIAS[h.id].ativos)) ativos[a] = a in ativos && ativos[a] !== d ? '?' : d; // categorias discordando viram "incerto"
  }
  return {
    categorias: top.map((h) => ({ id: h.id, rotulo: CATEGORIAS[h.id].rotulo })),
    severidade: sev,
    ativos,
    hipoteses: top.flatMap((h) => CATEGORIAS[h.id].hipoteses).slice(0, 4),
    aviso: AVISO,
  };
}

const ATIVO_NOME = { ouro: 'ouro', dolar: 'dólar', petroleo: 'petróleo', bolsas: 'bolsas', cripto: 'cripto', moeda: 'moeda local' };

module.exports = { analisar, CATEGORIAS, ATIVO_NOME, AVISO };
