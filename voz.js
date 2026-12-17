'use strict';
// Voz opcional pela ElevenLabs. O senhor escolhe UMA voz da biblioteca da ElevenLabs e coloca o ID no .env.
// Este projeto não clona nem imita a voz de pessoas reais.
const base = () => process.env.ELEVENLABS_URL || 'https://api.elevenlabs.io'; // ELEVENLABS_URL só para testes

function configurada() {
  return !!(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID);
}

async function sintetizar(texto, fetchFn = fetch) {
  if (!configurada()) return { ok: false, status: 501, message: 'Voz externa não configurada.' };
  const voice = process.env.ELEVENLABS_VOICE_ID;
  if (!/^[A-Za-z0-9]{8,40}$/.test(voice)) return { ok: false, status: 500, message: 'ELEVENLABS_VOICE_ID inválido.' };
  const text = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!text) return { ok: false, status: 400, message: 'Sem texto para falar.' };
  let res;
  try {
    res = await fetchFn(`${base()}/v1/text-to-speech/${voice}`, {
      method: 'POST',
      headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2' }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return { ok: false, status: 502, message: 'Não consegui falar com a ElevenLabs.' };
  }
  if (!res.ok) return { ok: false, status: 502, message: `A ElevenLabs respondeu com erro ${res.status}.` };
  return { ok: true, audio: Buffer.from(await res.arrayBuffer()), mime: 'audio/mpeg' };
}

module.exports = { configurada, sintetizar };
