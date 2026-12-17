'use strict';
// Onde a notícia acontece: lista fixa de países, cidades e regiões com coordenadas aproximadas
// (capital ou centro). Casa palavras inteiras, nomes em português e inglês, e some o trecho já usado
// ("South Sudan" não vira também "Sudan").
const { norm, wordRe } = require('./text');

// [nome, lat, lng, tipo, [apelidos]]
const LUGARES = [
  ['Estados Unidos', 38.91, -77.04, 'pais', ['united states', 'estados unidos', 'u.s.', 'usa', 'eua', 'washington', 'white house', 'casa branca', 'pentagon', 'pentagono', 'capitol hill']],
  ['Nova York', 40.71, -74.01, 'cidade', ['new york', 'nova york', 'wall street', 'nasdaq', 'nyse', 'manhattan']],
  ['Canadá', 45.42, -75.7, 'pais', ['canada', 'ottawa']],
  ['México', 19.43, -99.13, 'pais', ['mexico', 'mexico city', 'cidade do mexico']],
  ['Cuba', 23.13, -82.38, 'pais', ['cuba', 'havana']],
  ['Venezuela', 10.48, -66.9, 'pais', ['venezuela', 'caracas', 'venezuelan', 'venezuelano', 'venezuelana']],
  ['Colômbia', 4.71, -74.07, 'pais', ['colombia', 'bogota']],
  ['Peru', -12.05, -77.04, 'pais', ['peru', 'lima']],
  ['Brasil', -15.79, -47.88, 'pais', ['brasil', 'brazil', 'brasilia', 'brasileiro', 'brasileira', 'brazilian', 'planalto']],
  ['São Paulo', -23.55, -46.63, 'cidade', ['sao paulo']],
  ['Argentina', -34.6, -58.38, 'pais', ['argentina', 'buenos aires']],
  ['Chile', -33.45, -70.67, 'pais', ['chile', 'santiago']],
  ['Panamá', 8.98, -79.52, 'pais', ['panama']],
  ['Haiti', 18.54, -72.34, 'pais', ['haiti', 'port-au-prince']],
  ['Bolívia', -16.5, -68.15, 'pais', ['bolivia', 'la paz']],
  ['Equador', -0.18, -78.47, 'pais', ['ecuador', 'equador', 'quito']],
  ['Uruguai', -34.9, -56.16, 'pais', ['uruguay', 'uruguai', 'montevideo']],
  ['Paraguai', -25.26, -57.58, 'pais', ['paraguay', 'paraguai', 'asuncion']],
  ['Reino Unido', 51.51, -0.13, 'pais', ['united kingdom', 'reino unido', 'uk', 'u.k.', 'britain', 'british', 'britanico', 'london', 'londres', 'downing street', 'bank of england', 'banco da inglaterra', 'westminster', 'england', 'inglaterra', 'scotland', 'escocia']],
  ['Irlanda', 53.35, -6.26, 'pais', ['ireland', 'irlanda', 'dublin']],
  ['França', 48.86, 2.35, 'pais', ['france', 'franca', 'paris', 'french', 'frances', 'elysee']],
  ['Alemanha', 52.52, 13.4, 'pais', ['germany', 'alemanha', 'berlin', 'berlim', 'german', 'alemao']],
  ['Frankfurt', 50.11, 8.68, 'cidade', ['frankfurt', 'ecb', 'bce', 'banco central europeu', 'european central bank']],
  ['Bruxelas', 50.85, 4.35, 'cidade', ['brussels', 'bruxelas', 'european union', 'uniao europeia', 'european commission', 'comissao europeia', 'nato', 'otan']],
  ['Países Baixos', 52.37, 4.9, 'pais', ['netherlands', 'paises baixos', 'holanda', 'amsterdam', 'the hague', 'haia']],
  ['Espanha', 40.42, -3.7, 'pais', ['spain', 'espanha', 'madrid']],
  ['Portugal', 38.72, -9.14, 'pais', ['portugal', 'lisbon', 'lisboa']],
  ['Itália', 41.9, 12.5, 'pais', ['italy', 'italia', 'rome', 'roma', 'vatican', 'vaticano']],
  ['Suíça', 47.38, 8.54, 'pais', ['switzerland', 'suica', 'zurich', 'zurique', 'geneva', 'genebra', 'davos']],
  ['Noruega', 59.91, 10.75, 'pais', ['norway', 'noruega', 'oslo']],
  ['Suécia', 59.33, 18.07, 'pais', ['sweden', 'suecia', 'stockholm', 'estocolmo']],
  ['Finlândia', 60.17, 24.94, 'pais', ['finland', 'finlandia', 'helsinki', 'helsinque']],
  ['Polônia', 52.23, 21.01, 'pais', ['poland', 'polonia', 'warsaw', 'varsovia']],
  ['Ucrânia', 50.45, 30.52, 'pais', ['ukraine', 'ucrania', 'kyiv', 'kiev', 'ukrainian', 'ucraniano', 'ucraniana']],
  ['Rússia', 55.76, 37.62, 'pais', ['russia', 'moscow', 'moscou', 'kremlin', 'russian', 'russo', 'russa', 'russos']],
  ['Turquia', 39.93, 32.86, 'pais', ['turkey', 'turquia', 'turkiye', 'ankara', 'istanbul', 'istambul']],
  ['Grécia', 37.98, 23.73, 'pais', ['greece', 'grecia', 'athens', 'atenas']],
  ['Hungria', 47.5, 19.04, 'pais', ['hungary', 'hungria', 'budapest']],
  ['Islândia', 64.15, -21.94, 'pais', ['iceland', 'islandia', 'reykjavik']],
  ['Crimeia', 44.95, 34.1, 'regiao', ['crimea', 'crimeia']],
  ['Bielorrússia', 53.9, 27.57, 'pais', ['belarus', 'bielorrussia', 'minsk']],
  ['Romênia', 44.43, 26.1, 'pais', ['romania', 'romenia', 'bucharest']],
  ['Sérvia', 44.79, 20.45, 'pais', ['serbia', 'belgrade', 'belgrado']],
  ['Israel', 31.77, 35.22, 'pais', ['israel', 'israeli', 'israelense', 'jerusalem', 'tel aviv']],
  ['Gaza', 31.5, 34.47, 'regiao', ['gaza', 'hamas']],
  ['Cisjordânia', 31.95, 35.3, 'regiao', ['west bank', 'cisjordania', 'ramallah']],
  ['Líbano', 33.89, 35.5, 'pais', ['lebanon', 'libano', 'beirut', 'beirute', 'hezbollah']],
  ['Síria', 33.51, 36.29, 'pais', ['syria', 'siria', 'damascus', 'damasco']],
  ['Iraque', 33.31, 44.36, 'pais', ['iraq', 'iraque', 'baghdad', 'bagda']],
  ['Irã', 35.69, 51.39, 'pais', ['iran', 'teheran', 'tehran', 'teera', 'iranian', 'iraniano', 'iraniana']],
  ['Arábia Saudita', 24.71, 46.68, 'pais', ['saudi arabia', 'arabia saudita', 'riyadh', 'riad', 'saudi']],
  ['Emirados Árabes', 25.2, 55.27, 'pais', ['united arab emirates', 'emirados arabes', 'uae', 'dubai', 'abu dhabi']],
  ['Catar', 25.29, 51.53, 'pais', ['qatar', 'catar', 'doha']],
  ['Iêmen', 15.37, 44.19, 'pais', ['yemen', 'iemen', 'houthi', 'houthis', 'sanaa']],
  ['Mar Vermelho', 20.0, 38.0, 'regiao', ['red sea', 'mar vermelho']],
  ['Estreito de Ormuz', 26.57, 56.25, 'regiao', ['strait of hormuz', 'estreito de ormuz', 'hormuz', 'ormuz']],
  ['Egito', 30.04, 31.24, 'pais', ['egypt', 'egito', 'cairo', 'suez']],
  ['Jordânia', 31.95, 35.93, 'pais', ['jordania', 'amman']],
  ['Nigéria', 9.06, 7.49, 'pais', ['nigeria', 'lagos', 'abuja']],
  ['Quênia', -1.29, 36.82, 'pais', ['kenya', 'quenia', 'nairobi']],
  ['África do Sul', -26.2, 28.05, 'pais', ['south africa', 'africa do sul', 'johannesburg', 'joanesburgo', 'pretoria', 'cape town', 'cidade do cabo']],
  ['Etiópia', 9.03, 38.74, 'pais', ['ethiopia', 'etiopia', 'addis ababa', 'adis abeba']],
  ['Sudão do Sul', 4.85, 31.58, 'pais', ['south sudan', 'sudao do sul', 'juba']],
  ['Sudão', 15.5, 32.56, 'pais', ['sudan', 'sudao', 'khartoum', 'cartum']],
  ['Congo', -4.32, 15.31, 'pais', ['congo', 'kinshasa']],
  ['Líbia', 32.89, 13.19, 'pais', ['libya', 'libia', 'tripoli']],
  ['Argélia', 36.75, 3.06, 'pais', ['algeria', 'argelia', 'algiers', 'argel']],
  ['Marrocos', 34.02, -6.84, 'pais', ['morocco', 'marrocos', 'rabat']],
  ['Gana', 5.6, -0.19, 'pais', ['ghana', 'gana', 'accra']],
  ['Somália', 2.05, 45.32, 'pais', ['somalia', 'mogadishu', 'mogadiscio']],
  ['Mali', 12.64, -8.0, 'pais', ['mali', 'bamako']],
  ['Tunísia', 36.81, 10.18, 'pais', ['tunisia', 'tunis']],
  ['China', 39.9, 116.41, 'pais', ['china', 'beijing', 'pequim', 'chinese', 'chines', 'chinesa']],
  ['Xangai', 31.23, 121.47, 'cidade', ['shanghai', 'xangai']],
  ['Hong Kong', 22.32, 114.17, 'cidade', ['hong kong']],
  ['Taiwan', 25.03, 121.57, 'pais', ['taiwan', 'taipei', 'taiwanese', 'taiwanes']],
  ['Japão', 35.69, 139.69, 'pais', ['japan', 'japao', 'tokyo', 'toquio', 'japanese', 'japones', 'nikkei', 'bank of japan', 'banco do japao']],
  ['Coreia do Sul', 37.57, 126.98, 'pais', ['south korea', 'coreia do sul', 'seoul', 'seul']],
  ['Coreia do Norte', 39.02, 125.75, 'pais', ['north korea', 'coreia do norte', 'pyongyang']],
  ['Índia', 28.61, 77.21, 'pais', ['india', 'new delhi', 'nova delhi', 'nova deli', 'delhi', 'mumbai']],
  ['Paquistão', 33.68, 73.05, 'pais', ['pakistan', 'paquistao', 'islamabad']],
  ['Afeganistão', 34.53, 69.17, 'pais', ['afghanistan', 'afeganistao', 'kabul', 'taliban', 'talibas']],
  ['Bangladesh', 23.81, 90.41, 'pais', ['bangladesh', 'dhaka', 'daca']],
  ['Tailândia', 13.76, 100.5, 'pais', ['thailand', 'tailandia', 'bangkok']],
  ['Vietnã', 21.03, 105.85, 'pais', ['vietnam', 'vietna', 'hanoi']],
  ['Indonésia', -6.21, 106.85, 'pais', ['indonesia', 'jakarta', 'jacarta']],
  ['Filipinas', 14.6, 120.98, 'pais', ['philippines', 'filipinas', 'manila']],
  ['Singapura', 1.35, 103.82, 'pais', ['singapore', 'singapura']],
  ['Malásia', 3.14, 101.69, 'pais', ['malaysia', 'malasia', 'kuala lumpur']],
  ['Mianmar', 19.76, 96.08, 'pais', ['myanmar', 'mianmar', 'burma']],
  ['Austrália', -35.28, 149.13, 'pais', ['australia', 'canberra', 'sydney', 'sidney']],
  ['Nova Zelândia', -41.29, 174.78, 'pais', ['new zealand', 'nova zelandia', 'wellington', 'auckland']],
  ['Cazaquistão', 51.17, 71.45, 'pais', ['kazakhstan', 'cazaquistao', 'astana']],
  ['Mar do Sul da China', 14.0, 114.0, 'regiao', ['south china sea', 'mar do sul da china']],
  ['Nepal', 27.7, 85.3, 'pais', ['nepal', 'kathmandu', 'catmandu']],
];

// Centros de mercado: as "repercussões" das notícias importantes são ligadas a eles.
const HUBS = ['Nova York', 'Londres', 'Tóquio'];
const HUB_COORDS = { 'Nova York': [40.71, -74.01], Londres: [51.51, -0.13], Tóquio: [35.69, 139.69] };

const INDEX = [];
for (const [nome, lat, lng, tipo, ap] of LUGARES) {
  const entry = { nome, lat, lng, tipo };
  for (const a of ap) INDEX.push({ alias: norm(a), entry });
}
INDEX.sort((a, b) => b.alias.length - a.alias.length); // as expressões mais longas primeiro
for (const i of INDEX) {
  const kw = i.alias;
  i.re = new RegExp(`(?<![a-z0-9])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'g');
}

// Devolve até `max` lugares citados, na ordem em que aparecem no texto.
function localizar(texto, max = 3) {
  let work = ` ${norm(texto)} `;
  const found = new Map();
  for (const { re, entry } of INDEX) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(work))) {
      if (!found.has(entry.nome)) found.set(entry.nome, { ...entry, pos: m.index });
      work = `${work.slice(0, m.index)}${' '.repeat(m[0].length)}${work.slice(m.index + m[0].length)}`;
      re.lastIndex = 0;
    }
  }
  return [...found.values()].sort((a, b) => a.pos - b.pos).slice(0, max).map(({ pos, ...e }) => e);
}

module.exports = { localizar, LUGARES, HUBS, HUB_COORDS };
