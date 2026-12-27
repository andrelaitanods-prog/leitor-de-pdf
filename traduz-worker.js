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

async function baixar(nome, aviso) {
  const r = await fetch(PASTA + nome);
  if (!r.ok) throw new Error('não consegui baixar o tradutor (' + r.status + ')');
  if (!aviso || !r.body) return r.arrayBuffer();
  const total = 31561787, partes = []; let n = 0, dito = -1;
  const l = r.body.getReader();
  for (;;) {
    const { done, value } = await l.read();
    if (done) break;
    partes.push(value); n += value.length;
    const p = Math.floor(n / total * 100);
    if (p !== dito) postMessage({ progresso: Math.min(p, 100) }), dito = p;
  }
  return new Blob(partes).arrayBuffer();
}

let pronto = null;
const preparar = () => pronto ||= (async () => {
  const [wasm, modelo, lex, vocab] = await Promise.all([baixar('bergamot-translator-worker.wasm'), baixar('model.enpt.bin', true), baixar('lex.enpt.bin'), baixar('vocab.enpt.spm')]);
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
  const memoria = (b, alinhar) => { const m = new Module.AlignedMemory(b.byteLength, alinhar); m.getByteArrayView().set(new Int8Array(b)); return m; };
  const vocabs = new Module.AlignedMemoryList(); vocabs.push_back(memoria(vocab, 64));
  const cfg = 'beam-size: 1\nnormalize: 1.0\nword-penalty: 0\ncpu-threads: 0\ngemm-precision: int8shiftAlphaAll\nskip-cost: true\n' +
    'alignment: soft\nquiet: true\nquiet-translation: true\nmax-length-break: 128\nmini-batch-words: 1024\nworkspace: 128\nmax-length-factor: 2.0\n';
  return {
    servico: new Module.BlockingService({ cacheSize: 0 }),
    modelo: new Module.TranslationModel(cfg, memoria(modelo, 256), memoria(lex, 64), vocabs, null),
  };
})().catch(e => { pronto = null; throw e; });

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
onmessage = ({ data: { id, textos } }) => {
  fila = fila.then(async () => {
    try {
      const m = await preparar(), out = [];
      for (const t of textos) out.push(t.trim() ? traduzir(m, [t])[0] : ''); // um a um: gasta menos memória
      postMessage({ id, textos: out });
    } catch (e) { postMessage({ id, erro: e.message || String(e) }); }
  });
};
