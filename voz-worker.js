// Voz neural que roda dentro do aparelho (Piper). Recebe texto, devolve MP3.
import * as ort from './lib/voz/ort.wasm.min.mjs';
import { createPiperPhonemize } from './lib/voz/piper_phonemize.mjs';
import { Mp3Encoder } from './lib/voz/lame.mjs';
import { frases } from './texto.js';
import './baixar.js';
import * as N from './natural.js';
import { usarTabela } from './linguas.js';
import { paraFalar } from './pronuncia.js';

const base = new URL('./lib/voz/', import.meta.url).href;
ort.env.wasm.wasmPaths = base;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

const MODELOS = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/';
let atual = null; // { nome, sessao, cfg }
let fon = null;   // { wasm, data }
const fila = [];
let ocupado = false;

async function baixar(url) {
  const cache = self.caches ? await caches.open('vozes-v1').catch(() => null) : null; // sem https não há armazenamento
  let r = cache && await cache.match(url);
  if (r) return r.arrayBuffer();
  r = await fetch(url);
  if (!r.ok) throw new Error('não consegui baixar a voz (' + r.status + ')');
  const b = await r.arrayBuffer();
  if (cache) await cache.put(url, new Response(b.slice(0))).catch(() => {});
  return b;
}

let tabela = null;
const linguas = () => tabela ||= baixar(new URL('./lib/linguas.bin', import.meta.url).href).then(usarTabela).catch(e => { tabela = null; throw e; });

// Alfabeto fonético: usado inteiro pelas vozes leves e só nos nomes estrangeiros pela voz natural
async function carregarFon() {
  if (fon) return;
  const [wasm, data] = await Promise.all([baixar(base + 'piper_phonemize.wasm'), baixarGrande(base + 'piper_phonemize.data', 18077249)]);
  fon = { wasm, data };
}
function fonetizar(texto, voz) {
  return new Promise((ok, erro) => {
    createPiperPhonemize({
      wasmBinary: fon.wasm,
      getPreloadedPackage: () => fon.data,
      locateFile: f => base + f.split('/').pop(),
      print: d => { try { ok(JSON.parse(d)); } catch (e) { erro(e); } },
      printErr: () => {},
    }).then(m => {
      m.callMain(['-l', voz, '--input', JSON.stringify([{ text: texto }]), '--espeak_data', '/espeak-ng-data']);
      setTimeout(() => erro(new Error('não consegui pronunciar um trecho')), 3000);
    }).catch(erro);
  });
}
const somDe = async (w, l) => { await carregarFon(); return (await fonetizar(w, l)).phonemes.join(''); };
const ehNatural = nome => N.VOZES.includes(nome);
const progresso = p => postMessage({ progresso: Math.min(p, .99) });

async function preparar(nome) {
  await linguas();
  if (atual?.nome === nome) return;
  if (ehNatural(nome)) {
    if (!atual?.natural) {
      await atual?.sessao?.release(); atual = null;
      await N.preparar(ort, progresso, x => postMessage({ carregando: x }));
      postMessage({ progresso: 1 });
      carregarFon().catch(() => {});
    }
    atual = { nome, natural: true };
    return;
  }
  const u = `${MODELOS}${nome}/medium/pt_BR-${nome}-medium.onnx`;
  await carregarFon();
  const cfg = JSON.parse(new TextDecoder().decode(await baixar(u + '.json')));
  const modelo = await baixarGrande(u, 63221984, progresso);
  postMessage({ progresso: 1 });
  await atual?.sessao?.release();
  atual = null;
  atual = { nome, cfg, sessao: await ort.InferenceSession.create(modelo, { executionProviders: ['wasm'] }) };
}

async function somLeve(f) {
  const { cfg, sessao } = atual, ids = (await fonetizar(f, cfg.espeak.voice)).phoneme_ids, inf = cfg.inference;
  const r = await sessao.run({
    input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([inf.noise_scale, inf.length_scale, inf.noise_w]), [3]),
  });
  return { som: r.output.data, taxa: cfg.audio.sample_rate };
}

// Junta frases curtas: a voz natural acerta mais a entonação com um pouco de contexto
function juntarFrases(fs, max) {
  const out = [];
  for (const f of fs) if (out.length && out.at(-1).length + f.length < max) out[out.length - 1] += ' ' + f; else out.push(f);
  return out;
}

async function falar(texto, nome) {
  await preparar(nome);
  const natural = atual.natural, partes = [];
  let mp3 = null, fs = frases(texto).filter(f => /[\p{L}\d]/u.test(f));
  if (natural) fs = juntarFrases(fs, 220);
  for (const f of fs) {
    const dito = await paraFalar(f, somDe);
    const { som: s, taxa } = natural ? await N.falar(ort, dito, nome) : await somLeve(dito);
    mp3 ||= new Mp3Encoder(1, taxa, natural ? 96 : 64);
    let pico = 0.01;
    for (const v of s) { const a = Math.abs(v); if (a > pico) pico = a; }
    const g = 29000 / Math.max(pico, 0.3), pcm = new Int16Array(s.length);
    for (let i = 0; i < s.length; i++) pcm[i] = s[i] * g;
    for (const bloco of [pcm, new Int16Array(Math.round(taxa * (natural ? 0.32 : 0.28)))]) for (let i = 0; i < bloco.length; i += 1152) {
      const b = mp3.encodeBuffer(bloco.subarray(i, i + 1152));
      if (b.length) partes.push(new Uint8Array(b));
    }
  }
  const b = mp3 ? mp3.flush() : [];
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
