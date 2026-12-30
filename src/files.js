'use strict';
// Criação de arquivos SÓ dentro da pasta do Jarvis ("arquivos/"). Só texto simples, nunca sobrescreve,
// nunca executáveis ou scripts. O nome é limpo no código, então "../../x" ou "carta.bat" não passam.
const fs = require('fs');
const path = require('path');

const TEXT_EXT = ['.txt', '.md', '.csv', '.json'];
const READ_EXT = [...TEXT_EXT, '.png'];
const MAX_BYTES = 100000;

function dir() {
  return process.env.JARVIS_FILES_DIR || path.join(__dirname, '..', 'arquivos');
}

function safeName(nome) {
  let b = path.basename(String(nome || '').trim()).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  b = b.replace(/\s+/g, '-').replace(/[^A-Za-z0-9._-]/g, '').replace(/^\.+/, '');
  return b.slice(0, 80);
}

// Planilhas interpretam "=...", "@...", "+/-letra" e "\t/\r" como fórmula (inclusive entre aspas).
function neutralizeCsv(text) {
  return String(text || '').replace(/(^|[,;\r\n])("?)([=@\t\r]|[+-](?![\d.]))/g, "$1$2'$3");
}

function uniquePath(base, ext, make) {
  const stem = base.slice(0, base.length - ext.length);
  let final = base;
  for (let i = 1; i < 1000; i++) {
    try {
      make(path.join(dir(), final));
      return final;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      final = `${stem}-${i}${ext}`;
    }
  }
  throw new Error('Não consegui um nome livre para o arquivo.');
}

function criar(nome, conteudo) {
  let safe = safeName(nome);
  if (!safe) return { ok: false, message: 'Nome de arquivo inválido.' };
  let ext = path.extname(safe).toLowerCase();
  if (!ext) {
    safe += '.txt';
    ext = '.txt';
  }
  if (!TEXT_EXT.includes(ext)) return { ok: false, message: `Só crio arquivos de texto: ${TEXT_EXT.join(', ')}.` };
  let text = String(conteudo ?? '');
  if (Buffer.byteLength(text) > MAX_BYTES) return { ok: false, message: 'Conteúdo grande demais (máximo 100 KB).' };
  if (ext === '.json') {
    try {
      JSON.parse(text);
    } catch {
      return { ok: false, message: 'O conteúdo não é um JSON válido. Corrija e tente de novo.' };
    }
  }
  if (ext === '.csv') text = neutralizeCsv(text);
  fs.mkdirSync(dir(), { recursive: true });
  const final = uniquePath(safe, ext, (p) => fs.writeFileSync(p, text, { flag: 'wx' }));
  return { ok: true, arquivo: final, caminho: path.join(dir(), final), url: `/arquivos/${encodeURIComponent(final)}`, message: `Arquivo ${final} criado na pasta do Jarvis.` };
}

function salvarPng(nome, buffer) {
  let safe = safeName(nome).replace(/\.[a-z0-9]+$/i, '') || 'desenho';
  safe += '.png';
  fs.mkdirSync(dir(), { recursive: true });
  const final = uniquePath(safe, '.png', (p) => fs.writeFileSync(p, buffer, { flag: 'wx' }));
  return { arquivo: final, caminho: path.join(dir(), final), url: `/arquivos/${encodeURIComponent(final)}` };
}

// Leitura para download/visualização: só pelo nome simples, sem pastas, só extensões permitidas.
function leitura(nome) {
  const n = String(nome || '');
  if (!n || n !== path.basename(n) || n.startsWith('.') || n.includes('/') || n.includes('\\')) return null;
  const ext = path.extname(n).toLowerCase();
  if (!READ_EXT.includes(ext)) return null;
  const baseDir = path.resolve(dir());
  const p = path.resolve(baseDir, n);
  const rel = path.relative(baseDir, p);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return null;
  return { caminho: p, ext };
}

module.exports = { criar, salvarPng, leitura, safeName, neutralizeCsv, dir, TEXT_EXT, MAX_BYTES };
