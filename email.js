'use strict';
// Rascunho de e-mail: monta os links, NÃO envia nada. O senhor revisa e envia.
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;
const MAX_BODY = 4000;
const URL_BODY = 1800; // acima disso o endereço do Gmail pode ser cortado

const strip = (s) => String(s || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');

function rascunhar({ para, assunto, corpo } = {}) {
  const emails = String(para || '').split(/[,;\s]+/).filter(Boolean);
  if (emails.length > 5) return { ok: false, message: 'No máximo 5 destinatários por rascunho.' };
  const ruim = emails.find((e) => !EMAIL.test(e));
  if (ruim) return { ok: false, message: `O endereço "${ruim}" não parece válido.` };
  const subj = strip(assunto).replace(/\s+/g, ' ').trim().slice(0, 150);
  let body = strip(corpo).replace(/\r\n?/g, '\n').trim();
  if (!subj && !body) return { ok: false, message: 'Faltam o assunto e o texto do e-mail.' };
  if (body.length > MAX_BODY) return { ok: false, message: `O texto passou de ${MAX_BODY} caracteres. Resuma ou salve em um arquivo.` };
  const full = body;
  let truncado = false;
  if (encodeURIComponent(body).length > URL_BODY) {
    while (encodeURIComponent(body).length > URL_BODY) body = body.slice(0, Math.floor(body.length * 0.9));
    body = `${body.trim()}…`;
    truncado = true;
  }
  const to = encodeURIComponent(emails.join(','));
  const su = encodeURIComponent(subj);
  const bo = encodeURIComponent(body);
  return {
    ok: true,
    para: emails,
    assunto: subj,
    corpo: full,
    truncado,
    gmail: `https://mail.google.com/mail/?view=cm&fs=1&to=${to}&su=${su}&body=${bo}`,
    mailto: `mailto:${emails.join(',')}?subject=${su}&body=${bo}`,
    message: truncado
      ? 'Rascunho pronto, mas o texto era longo e foi cortado no link. O texto completo está na tela para o senhor colar. Eu não envio e-mails.'
      : 'Rascunho pronto. Eu não envio e-mails: o senhor revisa e envia.',
  };
}

module.exports = { rascunhar };
