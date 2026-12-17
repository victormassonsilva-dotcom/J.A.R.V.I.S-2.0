'use strict';
const { fmt } = require('./engine');

const TF_WORDS = {
  '1m': '1 minuto', '3m': '3 minutos', '5m': '5 minutos', '15m': '15 minutos', '30m': '30 minutos',
  '1h': '1 hora', '2h': '2 horas', '4h': '4 horas', '1d': 'diário',
};
const TF_MS = { '1m': 60e3, '3m': 180e3, '5m': 300e3, '15m': 900e3, '30m': 1800e3, '1h': 3600e3, '2h': 7200e3, '4h': 14400e3, '1d': 86400e3 };

const nf = (x) => fmt(x).replace('.', ',');

// Texto falado de um resultado do motor. Usa SOMENTE números que vieram do motor.
function falaTrade(r, meta) {
  const tf = TF_WORDS[meta.interval] || meta.interval;
  const ageMin = Math.round((meta.now - meta.dadosAte) / 60000);
  const stale = meta.now - meta.dadosAte > 2.5 * (TF_MS[meta.interval] || 60e3);
  const aviso = stale ? ` Atenção: o último candle fechado tem ${ageMin} minutos, os dados podem estar atrasados.` : '';
  if (r.confirmado) {
    const lado = r.lado === 'COMPRA' ? 'Compra' : 'Venda';
    return (
      `${lado} ${meta.symbol} no gráfico de ${tf}, confiança ${r.confianca} por cento. ` +
      `Entrada ${nf(r.entrada)}, stop ${nf(r.stop)}, alvo um ${nf(r.alvo1)}, alvo dois ${nf(r.alvo2)}. ` +
      `Motivo: ${r.motivo}.${aviso}`
    );
  }
  const faltas = r.oQueFalta.length ? r.oQueFalta.slice(0, 3).join('; ') : 'nenhum gatilho confirmado';
  return (
    `Eu não entraria agora em ${meta.symbol}, no gráfico de ${tf}. Falta: ${faltas}. ` +
    `Há inclinação para ${r.lado === 'COMPRA' ? 'compra' : 'venda'} com ${r.confianca} por cento, mas ainda sem entrada. Apenas espere.${aviso}`
  );
}

const num = (x) => String(x).replace('.', ',');

// Texto falado do relatório do diário. Só usa números do relatório.
function falaRelatorio(rep) {
  if (!rep.fechadas) {
    return `Ainda não tenho operações fechadas para avaliar. Tenho ${rep.abertas} sinal(is) em aberto e sigo registrando os confirmados. ${rep.sugestoes[0]}`;
  }
  const g = rep.geral;
  let t = `${rep.periodo}: ${g.n} operações fechadas, acerto de ${Math.round(g.acerto)} por cento, média de ${num(g.mediaR)} R por operação.`;
  const alta = rep.faixas['>=75'];
  if (alta.n >= 5) t += ` Na confiança 75 ou mais: ${alta.n} operações, acerto de ${Math.round(alta.acerto)} por cento.`;
  if (rep.abertas) t += ` ${rep.abertas} em aberto.`;
  return `${t} ${rep.sugestoes.join(' ')}`;
}

// Texto falado do panorama mundial. Só usa o que veio do monitor e fala de impacto como HIPÓTESE.
function falaPanorama(r) {
  if (!r.itens.length) return 'Ainda não tenho notícias do mundo carregadas. Estou lendo as fontes e tento de novo em instantes.';
  const top = r.itens.slice(0, 3).map((i, k) => {
    const lug = i.lugares.length ? ` (${i.lugares.map((l) => l.nome).slice(0, 2).join(' e ')})` : '';
    const cat = i.categorias.length ? ` Tema: ${i.categorias.map((c) => c.rotulo.toLowerCase()).join(' e ')}.` : '';
    const imp = i.hipoteses.length ? ` Possível impacto, como hipótese geral: ${i.hipoteses[0]}` : '';
    return `${k + 1}. ${i.titulo}${lug}.${cat}${imp}`;
  });
  return `Panorama das últimas ${r.janelaHoras} horas, em ordem de importância. ${top.join(' ')} Isso são hipóteses gerais, não previsões.`;
}

module.exports = { falaTrade, falaRelatorio, falaPanorama, TF_WORDS, TF_MS };
