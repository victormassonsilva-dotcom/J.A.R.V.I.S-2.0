'use strict';
// minúsculas, sem acentos, espaços simples
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// palavra inteira (ou expressão inteira): "uk" não casa com "ukraine"
const wordRe = (kw) => new RegExp(`(?<![a-z0-9])${esc(norm(kw))}(?![a-z0-9])`, 'g');
module.exports = { norm, esc, wordRe };
