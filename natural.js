// Voz natural (Supertonic 2) rodando dentro do aparelho. Quatro redes pequenas: duração, texto, som e onda.
const PASTA = new URL('./lib/voz/natural/', import.meta.url).href;
const REDES = { duration_predictor: 857416, text_encoder: 13933354, vector_estimator: 66683177, vocoder: 50789298 };
const TOTAL = Object.values(REDES).reduce((a, b) => a + b);
export const VOZES = ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'];
let pronta = null;

export function preparar(ort, aviso, abrindo) {
  return pronta ||= (async () => {
    const pegar = async f => { const r = await fetch(PASTA + f); if (!r.ok) throw new Error('faltou o arquivo ' + f); return r; };
    const [cfg, estilos] = await Promise.all([pegar('config.json').then(r => r.json()), pegar('vozes.bin').then(r => r.arrayBuffer())]);
    const s = {}; let antes = 0;
    for (const [nome, tam] of Object.entries(REDES)) {
      const b = await baixarGrande(PASTA + nome + '.onnx', tam, p => aviso((antes + p * tam) / TOTAL));
      antes += tam;
      abrindo(true); s[nome] = await ort.InferenceSession.create(b, { executionProviders: ['wasm'] }); abrindo(false);
    }
    return { cfg, estilos: new Float32Array(estilos), s };
  })().catch(e => { pronta = null; throw e; });
}

function normal(n) {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i += 2) {
    const r = Math.sqrt(-2 * Math.log(1 - Math.random())), a = 2 * Math.PI * Math.random();
    x[i] = r * Math.cos(a); if (i + 1 < n) x[i + 1] = r * Math.sin(a);
  }
  return x;
}

// Devolve { som, taxa }
export async function falar(ort, texto, voz, passos = 6) {
  const { cfg, estilos, s } = await pronta;
  const F = (d, dims) => new ort.Tensor('float32', d, dims);
  const t = `<pt>${texto.normalize('NFKD').replace(/[“”«»]/g, '"').replace(/[‘’´`]/g, "'").replace(/[–—‑]/g, '-').replace(/[[\]_|/#\\]/g, ' ').replace(/ +([,.;:!?])/g, '$1').replace(/\s+/g, ' ').trim()}</pt>`;
  // letra que a voz não conhece é pulada
  const ids = [...t].map(c => cfg.letras[c.codePointAt(0)] ?? -1).filter(x => x >= 0);
  const n = ids.length, L1 = cfg.ttl[1] * cfg.ttl[2], L2 = cfg.dp[1] * cfg.dp[2], k = Math.max(0, VOZES.indexOf(voz)) * (L1 + L2);
  const ttl = F(estilos.slice(k, k + L1), cfg.ttl), dp = F(estilos.slice(k + L1, k + L1 + L2), cfg.dp);
  const text_ids = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, n]), text_mask = F(new Float32Array(n).fill(1), [1, 1, n]);
  const dur = (await s.duration_predictor.run({ text_ids, style_dp: dp, text_mask })).duration.data[0];
  const { text_emb } = await s.text_encoder.run({ text_ids, style_ttl: ttl, text_mask });
  const q = Math.floor(dur * cfg.taxa), L = Math.ceil(q / cfg.bloco), latent_mask = F(new Float32Array(L).fill(1), [1, 1, L]);
  let x = normal(cfg.canais * L);
  for (let i = 0; i < passos; i++) {
    x = (await s.vector_estimator.run({ noisy_latent: F(x, [1, cfg.canais, L]), text_emb, style_ttl: ttl, latent_mask, text_mask, current_step: F(Float32Array.of(i), [1]), total_step: F(Float32Array.of(passos), [1]) })).denoised_latent.data;
  }
  const { wav_tts } = await s.vocoder.run({ latent: F(x, [1, cfg.canais, L]) });
  return { som: wav_tts.data.subarray(0, q), taxa: cfg.taxa };
}
