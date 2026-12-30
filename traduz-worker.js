// Tradução inglês -> português dentro do aparelho, com o motor e o modelo abertos da Mozilla (Firefox).
const PASTA = new URL('lib/trad/', self.location).href;
const FALLBACK = {
  int8_prepare_a: 'int8PrepareAFallback', int8_prepare_b: 'int8PrepareBFallback',
  int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
  int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
  int8_prepare_bias: 'int8PrepareBiasFallback', int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
  int8_select_columns_of_b: 'int8SelectColumnsOfBFallback',
};
var Module = {};

importScripts('baixar.js');
let dito = -1, lingua = '';
const baixar = (nome, tamanho, aviso) => baixarGrande(PASTA + nome, tamanho, aviso && (p => { const x = Math.floor(p * 100); if (x !== dito) postMessage({ progresso: dito = x, lingua }); }));

let pronto = null;
const preparar = () => pronto ||= (async () => {
  const [wasm, modelo, lex, vocab] = await Promise.all([baixar('bergamot-translator-worker.wasm', 5174294), baixar('model.enpt.bin', 31561787, true), baixar('lex.enpt.bin', 3970340), baixar('vocab.enpt.spm', 816726)]);
  await new Promise((ok, erro) => {
    Object.assign(Module, {
      instantiateWasm(info, aceitar) {
        const gemm = {};
        for (const k in FALLBACK) gemm[k] = (...a) => Module.asm[FALLBACK[k]](...a);
        WebAssembly.instantiate(wasm, { ...info, wasm_gemm: gemm }).then(r => aceitar(r.instance), erro);
        return {};
      },
      onRuntimeInitialized: ok,
      onAbort: m => erro(new Error('tradutor: ' + m)),
    });
    importScripts(PASTA + 'bergamot-translator-worker.js');
  });
  return { servico: new Module.BlockingService({ cacheSize: 0 }), modelo: montar(modelo, lex, vocab) };
})().catch(e => { pronto = null; throw e; });

function montar(modelo, lex, vocab) {
  const memoria = (b, alinhar) => { const m = new Module.AlignedMemory(b.byteLength, alinhar); m.getByteArrayView().set(new Int8Array(b)); return m; };
  const vocabs = new Module.AlignedMemoryList(); vocabs.push_back(memoria(vocab, 64));
  const cfg = 'beam-size: 1\nnormalize: 1.0\nword-penalty: 0\ncpu-threads: 0\ngemm-precision: int8shiftAlphaAll\nskip-cost: true\n' +
    'alignment: soft\nquiet: true\nquiet-translation: true\nmax-length-break: 128\nmini-batch-words: 1024\nworkspace: 128\nmax-length-factor: 2.0\n';
  return new Module.TranslationModel(cfg, memoria(modelo, 256), memoria(lex, 64), vocabs, null);
}

// Citações em outras línguas passam pelo inglês. Fica só uma dessas línguas na memória por vez.
const OUTRAS = { fr: [23175075, 2649934, 409706], de: [22403755, 2626658, 413879], it: [23301774, 2532929, 407598], es: [23288494, 2543246, 409312] };
let outra = null; // { l, modelo }
async function modeloDe(l) {
  if (outra?.l === l) return outra.modelo;
  const abrir = async b => new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  dito = -1; lingua = { fr: 'francês', de: 'alemão', it: 'italiano', es: 'espanhol' }[l];
  const nomes = ['model', 'lex', 'vocab'], bs = [];
  for (let k = 0; k < 3; k++) bs.push(await abrir(await baixar(`${l}en/${nomes[k]}.gz`, OUTRAS[l][k], !k)));
  outra?.modelo.delete(); outra = null;
  outra = { l, modelo: montar(...bs) };
  return outra.modelo;
}

function traduzir({ servico, modelo }, textos) {
  const ent = new Module.VectorString(), op = new Module.VectorResponseOptions();
  for (const t of textos) { ent.push_back(t); op.push_back({ alignment: false, html: false, qualityScores: false }); }
  const r = servico.translate(modelo, ent, op);
  ent.delete(); op.delete();
  const out = textos.map((_, i) => r.get(i).getTranslatedText());
  r.delete();
  return out;
}

let fila = Promise.resolve();
onmessage = ({ data: { id, textos, de, ate } }) => {
  fila = fila.then(async () => {
    try {
      const m = await preparar(), out = [];
      const pre = de && { servico: m.servico, modelo: await modeloDe(de) };
      for (const t of textos) {
        const x = pre && t.trim() ? traduzir(pre, [t])[0] : t;
        out.push(ate === 'en' ? x : x.trim() ? traduzir(m, [x])[0] : '');
      } // um a um: gasta menos memória
      postMessage({ id, textos: out });
    } catch (e) { postMessage({ id, erro: e.message || String(e) }); }
  });
};
