'use strict';
// Dados de mercado: API pública da Binance (sem chave). Só leitura.
const I = require('./indicators');

// As variáveis BINANCE_SPOT_URL / BINANCE_FUTURES_URL existem só para os testes (servidor falso).
const SOURCES = {
  get spot() { return process.env.BINANCE_SPOT_URL || 'https://data-api.binance.vision/api/v3/klines'; },
  get futures() { return process.env.BINANCE_FUTURES_URL || 'https://fapi.binance.com/fapi/v1/klines'; },
};

const INTERVALS = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '1d'];

// timeframes maiores usados na confirmação de tendência (equivalentes ao 5x e 15x do indicador)
const HTF = {
  '1m': ['5m', '15m'],
  '3m': ['15m', '1h'],
  '5m': ['30m', '1h'],
  '15m': ['1h', '4h'],
  '30m': ['2h', '4h'],
  '1h': ['4h', '1d'],
  '2h': ['4h', '1d'],
  '4h': ['1d', '1d'],
  '1d': ['1d', '1d'],
};

const ALIASES = {
  bitcoin: 'BTC', btc: 'BTC', ethereum: 'ETH', ether: 'ETH', eth: 'ETH', solana: 'SOL', sol: 'SOL',
  ripple: 'XRP', xrp: 'XRP', dogecoin: 'DOGE', doge: 'DOGE', cardano: 'ADA', ada: 'ADA', bnb: 'BNB',
  zama: 'ZAMA', chainlink: 'LINK', link: 'LINK', avalanche: 'AVAX', avax: 'AVAX',
};

const QUOTES = ['USDT', 'USDC', 'FDUSD'];

function normalizeSymbol(input) {
  if (typeof input !== 'string') throw new Error('Informe o ativo, por exemplo BTC ou ZAMAUSDT.');
  let s = input.trim().toLowerCase().replace(/[\s/_-]/g, '');
  if (ALIASES[s]) s = ALIASES[s];
  s = s.toUpperCase();
  if (!/^[A-Z0-9]{2,20}$/.test(s)) throw new Error('Nome de ativo inválido.');
  if (!QUOTES.some((q) => s.endsWith(q))) s += 'USDT';
  return s;
}

function normalizeInterval(input) {
  const raw = String(input || '').trim().toLowerCase().replace(/\s/g, '');
  const map = { '1': '1m', '3': '3m', '5': '5m', '15': '15m', '30': '30m', '60': '1h', '120': '2h', '240': '4h', d: '1d', '1d': '1d', '1h': '1h', '4h': '4h', '2h': '2h' };
  const v = INTERVALS.includes(raw) ? raw : map[raw];
  if (!v) throw new Error(`Tempo gráfico inválido. Use um destes: ${INTERVALS.join(', ')}.`);
  return v;
}

function parseKline(k) {
  return { t: k[0], o: Number(k[1]), h: Number(k[2]), l: Number(k[3]), c: Number(k[4]), v: Number(k[5]), closeTime: k[6] };
}

async function fetchKlines(symbol, interval, { limit = 500, endTime, source = 'spot' } = {}) {
  const base = SOURCES[source] || SOURCES.spot;
  const url = new URL(base);
  url.searchParams.set('symbol', symbol);
  url.searchParams.set('interval', interval);
  url.searchParams.set('limit', String(limit));
  if (endTime) url.searchParams.set('endTime', String(endTime));
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  } catch (e) {
    throw new Error('Não consegui acessar a Binance agora (sem internet ou bloqueio de rede).');
  }
  if (!res.ok) {
    if (res.status === 400) throw new Error(`Ativo ${symbol} não encontrado na Binance (${source}).`);
    throw new Error(`A Binance respondeu com erro ${res.status}.`);
  }
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0) throw new Error(`Sem candles para ${symbol} ${interval}.`);
  return data.map(parseKline);
}

const MAX_CACHE = 100;
const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < ttlMs) return hit.data;
  const data = await fn();
  if (cache.has(key)) cache.delete(key);
  cache.set(key, { ts: Date.now(), data });
  while (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
  return data;
}

// Candles fechados + contexto de tendência dos timeframes maiores
async function getContext(symbol, interval, source = 'spot') {
  const [main, h1, h2] = await Promise.all([
    cached(`${source}:${symbol}:${interval}`, 15000, () => fetchKlines(symbol, interval, { limit: 500, source })),
    cached(`${source}:${symbol}:${HTF[interval][0]}`, 60000, () => fetchKlines(symbol, HTF[interval][0], { limit: 120, source })),
    cached(`${source}:${symbol}:${HTF[interval][1]}`, 60000, () => fetchKlines(symbol, HTF[interval][1], { limit: 120, source })),
  ]);
  const now = Date.now();
  const candles = main.filter((k) => k.closeTime < now); // só candles fechados: não repinta
  const up = (arr) => {
    const closes = arr.map((k) => k.c);
    const e = I.ema(closes, 50);
    const last = e[e.length - 1];
    return Number.isNaN(last) ? false : closes[closes.length - 1] > last;
  };
  return { candles, htfUp1: up(h1), htfUp2: up(h2), htf: HTF[interval] };
}

// Busca histórica paginada (para o backtest)
async function getHistory(symbol, interval, total, source = 'spot') {
  let out = [];
  let end;
  while (out.length < total) {
    const batch = await fetchKlines(symbol, interval, { limit: 1000, endTime: end, source });
    out = batch.concat(out);
    end = batch[0].t - 1;
    if (batch.length < 1000) break;
  }
  const now = Date.now();
  return out.filter((k) => k.closeTime < now).slice(-total);
}

module.exports = { INTERVALS, HTF, normalizeSymbol, normalizeInterval, fetchKlines, getContext, getHistory };