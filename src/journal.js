'use strict';
// Diário de sinais: é assim que o Jarvis "aprende com os resultados".
//  1) registra todo sinal CONFIRMADO (quando o senhor pergunta ou quando a vigilância encontra);
//  2) mais tarde confere, com candles reais fechados, se bateu stop ou alvo (mesma regra do backtest);
//  3) mede o acerto por faixa de confiança, por gatilho e por lado;
//  4) devolve SUGESTÕES. Nada muda sozinho: regras e parâmetros só mudam se o senhor decidir.
const fs = require('fs');
const path = require('path');
const market = require('./market');
const sim = require('./sim');
const { TF_MS } = require('./speech');

const MIN_SAMPLE = 30; // abaixo disso, é cedo para concluir
const MAX_ENTRIES = 5000;

let resolveLock = null;

function dir() {
  return process.env.JARVIS_DATA_DIR || path.join(__dirname, '..', 'data');
}
function file() {
  return path.join(dir(), 'diario.jsonl');
}

function readAll() {
  if (!fs.existsSync(file())) return [];
  return fs
    .readFileSync(file(), 'utf-8')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

// Escrita atômica (temp + rename) para evitar arquivo truncado em queda abrupta.
function writeAll(items) {
  fs.mkdirSync(dir(), { recursive: true });
  const keep = items.slice(-MAX_ENTRIES);
  const content = keep.map((x) => JSON.stringify(x)).join('\n') + (keep.length ? '\n' : '');
  const tmp = `${file()}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file());
}

// Registra um sinal confirmado. Um sinal por ativo + tempo gráfico + candle (sem duplicar).
function log(e) {
  const id = `${e.ativo}|${e.tf}|${e.candleTime}`;
  if (readAll().some((x) => x.id === id)) return { added: false };
  fs.mkdirSync(dir(), { recursive: true });
  fs.appendFileSync(file(), JSON.stringify({ id, ...e, status: 'aberto', registradoEm: Date.now() }) + '\n');
  return { added: true, id };
}

// Confere os sinais em aberto com candles reais já fechados.
// Usa lock + mescla por id para nunca sobrescrever sinais adicionados durante as chamadas de rede.
async function resolveOpen({ fetchCandles, now = Date.now() } = {}) {
  if (resolveLock) return resolveLock;
  resolveLock = (async () => {
    const fetchFn = fetchCandles || ((e) => market.fetchKlines(e.ativo, e.tf, { limit: 500, source: e.fonte || 'spot' }));
    const useCache = !fetchCandles;
    const snapshot = readAll();
    const candleCache = new Map();
    const updates = new Map();
    let resolvidos = 0;

    for (const e of snapshot) {
      if (e.status !== 'aberto') continue;
      const cacheKey = `${e.fonte || 'spot'}|${e.ativo}|${e.tf}`;
      let candles;
      if (useCache && candleCache.has(cacheKey)) {
        candles = candleCache.get(cacheKey);
      } else {
        try {
          candles = await fetchFn(e);
          if (useCache) candleCache.set(cacheKey, candles);
        } catch {
          continue; // sem rede agora: tenta na próxima vez
        }
      }
      const after = candles.filter((k) => k.t > e.candleTime && k.closeTime < now);
      if (!after.length) continue;
      // o 1º candle depois do sinal tem de ser o imediato; senão o histórico não alcança e não dá para conferir
      if (after[0].t - e.candleTime > (TF_MS[e.tf] || 60000) * 1.5) {
        updates.set(e.id, { status: 'expirado' });
        continue;
      }
      const side = e.lado === 'COMPRA' ? 1 : -1;
      const bars = { h: after.map((k) => k.h), l: after.map((k) => k.l), c: after.map((k) => k.c) };
      const out = sim.simulateTrade(side, after[0].o, e.stop, { rr: e.rr || 2, partialR: e.partialR || 1, maxBars: 40, feePct: e.feePct ?? 0.05 }, bars, 0);
      if (out.invalid) {
        updates.set(e.id, { status: 'invalido' });
        continue;
      }
      if (!out.done) continue; // ainda em andamento
      updates.set(e.id, { status: 'fechado', R: out.R, resolvidoEm: now });
      resolvidos++;
    }

    // Relê o arquivo atual antes de gravar para preservar qualquer sinal adicionado durante os awaits acima.
    const latest = readAll();
    if (updates.size) {
      const merged = latest.map((item) => (updates.has(item.id) && item.status === 'aberto' ? { ...item, ...updates.get(item.id) } : item));
      writeAll(merged);
      return { resolvidos, abertas: merged.filter((x) => x.status === 'aberto').length };
    }
    return { resolvidos: 0, abertas: latest.filter((x) => x.status === 'aberto').length };
  })();
  try {
    return await resolveLock;
  } finally {
    resolveLock = null;
  }
}

const clean = (s) => (s && s.n ? { n: s.n, acerto: Number(s.winRate.toFixed(1)), mediaR: Number(s.avgR.toFixed(2)), fatorLucro: Number.isFinite(s.pf) ? Number(s.pf.toFixed(2)) : null, totalR: Number(s.totalR.toFixed(1)) } : { n: 0 });

function sugestoes(rep) {
  const out = [];
  const g = rep.geral;
  if (!g || g.n < MIN_SAMPLE) {
    out.push(`Ainda é cedo para concluir: tenho ${g ? g.n : 0} operações fechadas e preciso de pelo menos ${MIN_SAMPLE}. Sigo registrando.`);
    return out;
  }
  if (g.mediaR < 0) out.push('No geral o resultado está negativo. Considere subir a pontuação mínima (por exemplo de 7 para 8) e validar no backtest antes de adotar.');
  for (const [nome, s] of Object.entries(rep.gatilhos)) {
    if (s.n >= 15 && s.mediaR < -0.15) out.push(`O gatilho "${nome}" está perdendo (${s.n} operações, média ${s.mediaR}R). Considere desligá-lo ou exigir nota maior para ele.`);
  }
  const alta = rep.faixas['>=75'];
  const baixa = [rep.faixas['<60'], rep.faixas['60-74']].filter((x) => x.n);
  const nBaixa = baixa.reduce((a, x) => a + x.n, 0);
  if (alta.n >= 15 && nBaixa >= 15) {
    const mBaixa = baixa.reduce((a, x) => a + x.mediaR * x.n, 0) / nBaixa;
    if (alta.mediaR <= mBaixa) out.push('A confiança alta não está se saindo melhor que a baixa: a pontuação não está separando bons sinais de maus. Vale revisar os critérios.');
  }
  if (!out.length) out.push('Nenhuma mudança recomendada agora. Os números estão coerentes; continuo coletando.');
  out.push('Estas são sugestões: nada muda sozinho. Valide no backtest e decida o senhor.');
  return out;
}

// dias: considera só sinais registrados nos últimos N dias (omitido = tudo)
function report({ dias } = {}) {
  let all = readAll();
  if (dias) all = all.filter((x) => Date.now() - x.registradoEm <= dias * 86400000);
  const fechadas = all.filter((x) => x.status === 'fechado');
  const by = (pred) => clean(sim.stats(fechadas.filter(pred)));
  const gatilhos = {};
  for (const nome of [...new Set(fechadas.map((x) => x.gatilho || 'não informado'))]) gatilhos[nome] = by((x) => (x.gatilho || 'não informado') === nome);
  const rep = {
    periodo: dias ? `últimos ${dias} dias` : 'desde o início',
    registrados: all.length,
    abertas: all.filter((x) => x.status === 'aberto').length,
    fechadas: fechadas.length,
    geral: clean(sim.stats(fechadas)),
    faixas: {
      '<60': by((x) => x.confianca < 60),
      '60-74': by((x) => x.confianca >= 60 && x.confianca < 75),
      '>=75': by((x) => x.confianca >= 75),
    },
    lados: { COMPRA: by((x) => x.lado === 'COMPRA'), VENDA: by((x) => x.lado === 'VENDA') },
    gatilhos,
  };
  rep.sugestoes = sugestoes(rep);
  return rep;
}

module.exports = { log, resolveOpen, report, sugestoes, readAll, MIN_SAMPLE };
