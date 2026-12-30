// Voz neural que roda dentro do aparelho (Piper). Recebe texto, devolve MP3.
import * as ort from './lib/voz/ort.wasm.min.mjs';
import { createPiperPhonemize } from './lib/voz/piper_phonemize.mjs';
import { Mp3Encoder } from './lib/voz/lame.mjs';
import { frases } from './texto.js';
import './baixar.js';

const base = new URL('./lib/voz/', import.meta.url).href;
ort.env.wasm.wasmPaths = base;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

const MODELOS = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/';
let atual = null; // { nome, sessao, cfg }
let fon = null;   // { wasm, data }
const fila = [];
let ocupado = false;

async function baixar(url) {
  const cache = await caches.open('vozes-v1').catch(() => null);
  let r = cache && await cache.match(url);
  if (r) return r.arrayBuffer();
  r = await fetch(url);
  if (!r.ok) throw new Error('não consegui baixar a voz (' + r.status + ')');
  const b = await r.arrayBuffer();
  if (cache) await cache.put(url, new Response(b.slice(0))).catch(() => {});
  return b;
}

async function preparar(nome) {
  if (atual?.nome === nome) return;
  const u = `${MODELOS}${nome}/medium/pt_BR-${nome}-medium.onnx`;
  if (!fon) {
    const [wasm, data] = await Promise.all(['piper_phonemize.wasm', 'piper_phonemize.data'].map(async f => {
      if (f.endsWith('.data')) return baixarGrande(base + f, 18077249);
      const r = await fetch(base + f);
      if (!r.ok) throw new Error('faltou o arquivo ' + f);
      return r.arrayBuffer();
    }));
    fon = { wasm, data };
  }
  const cfg = JSON.parse(new TextDecoder().decode(await baixar(u + '.json')));
  const modelo = await baixarGrande(u, 63221984, p => postMessage({ progresso: Math.min(p, .99) }));
  postMessage({ progresso: 1 });
  if (atual) await atual.sessao.release();
  atual = null;
  atual = { nome, cfg, sessao: await ort.InferenceSession.create(modelo, { executionProviders: ['wasm'] }) };
}

function fonemas(texto) {
  return new Promise((ok, erro) => {
    createPiperPhonemize({
      wasmBinary: fon.wasm,
      getPreloadedPackage: () => fon.data,
      locateFile: f => base + f.split('/').pop(),
      print: d => { try { ok(JSON.parse(d).phoneme_ids); } catch (e) { erro(e); } },
      printErr: () => {},
    }).then(m => {
      m.callMain(['-l', atual.cfg.espeak.voice, '--input', JSON.stringify([{ text: texto }]), '--espeak_data', '/espeak-ng-data']);
      setTimeout(() => erro(new Error('não consegui pronunciar um trecho')), 3000);
    }).catch(erro);
  });
}

async function falar(texto, nome) {
  await preparar(nome);
  const { cfg, sessao } = atual;
  const taxa = cfg.audio.sample_rate;
  const mp3 = new Mp3Encoder(1, taxa, 64);
  const partes = [];
  const pausa = new Int16Array(Math.round(taxa * 0.28));
  for (const f of frases(texto)) {
    if (!/[\p{L}\d]/u.test(f)) continue;
    const ids = await fonemas(f);
    const inf = cfg.inference;
    const r = await sessao.run({
      input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
      scales: new ort.Tensor('float32', Float32Array.from([inf.noise_scale, inf.length_scale, inf.noise_w]), [3]),
    });
    const s = r.output.data;
    let pico = 0.01;
    for (const v of s) { const a = Math.abs(v); if (a > pico) pico = a; }
    const g = 29000 / Math.max(pico, 0.3);
    const pcm = new Int16Array(s.length);
    for (let i = 0; i < s.length; i++) pcm[i] = s[i] * g;
    for (const bloco of [pcm, pausa]) for (let i = 0; i < bloco.length; i += 1152) {
      const b = mp3.encodeBuffer(bloco.subarray(i, i + 1152));
      if (b.length) partes.push(new Uint8Array(b));
    }
  }
  const b = mp3.flush();
  if (b.length) partes.push(new Uint8Array(b));
  return new Blob(partes, { type: 'audio/mpeg' });
}

async function rodar() {
  if (ocupado) return;
  ocupado = true;
  while (fila.length) {
    const p = fila.shift();
    if (p.so) { await preparar(p.voz).catch(() => {}); continue; }
    try { postMessage({ id: p.id, blob: await falar(p.texto, p.voz) }); }
    catch (e) { postMessage({ id: p.id, erro: e.message || String(e) }); }
  }
  ocupado = false;
}

onmessage = ev => {
  if (ev.data.limpar) {
    for (const p of fila.splice(0)) postMessage({ id: p.id, erro: 'cancelado' });
    return;
  }
  if (ev.data.preparar) { fila.push({ so: true, voz: ev.data.preparar }); return rodar(); }
  fila.push(ev.data);
  rodar();
};
