import * as pdfjs from './lib/pdf/pdf.min.mjs';
import * as T from './texto.js';
import * as LG from './linguas.js';
import * as E from './estante.js';
import { semReferencias } from './referencias.js';

const aqui = f => new URL(f, import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = aqui('./lib/pdf/pdf.worker.min.mjs');

const VERSAO = '31/12/2026';
const $ = id => document.getElementById(id);
const espera = ms => new Promise(r => setTimeout(r, ms));

// ---------- Preferências ----------
const pref = Object.assign({ motor: 'aparelho', vozes: {}, vel: 1, chaves: {}, ocr: false, refs: false },
  JSON.parse(localStorage.getItem('leitor-pref') || '{}'));
const salvarPref = () => localStorage.setItem('leitor-pref', JSON.stringify(pref));
const VOZ_PADRAO = 'M3', VOZ_LEVE = 'faber';
if (!pref.natural) { pref.natural = 1; pref.vozes.aparelho = VOZ_PADRAO; salvarPref(); } // a voz natural substitui a antiga
// se o app fechou sozinho ao carregar a voz natural, faltou memória: volta para a leve
let semMemoria = false;
if (localStorage.getItem('leitor-carregando')) {
  localStorage.removeItem('leitor-carregando');
  if (/^[FM]\d$/.test(pref.vozes.aparelho)) { pref.vozes.aparelho = VOZ_LEVE; salvarPref(); semMemoria = true; }
}

// ---------- Guardar PDFs e páginas já processadas ----------
const banco = new Promise((ok, erro) => {
  const r = indexedDB.open('leitor-pdf', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('docs', { keyPath: 'id' }); r.result.createObjectStore('paginas'); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => erro(r.error);
});
async function db(loja, modo, f) {
  const b = await banco;
  return new Promise((ok, erro) => {
    const t = b.transaction(loja, modo);
    const r = f(t.objectStore(loja));
    t.oncomplete = () => ok(r?.result);
    t.onerror = t.onabort = () => erro(t.error);
  });
}

// ---------- Estado ----------
let abrindo = false;
let doc = null;            // { id, nome, pdf, n, pos:{p,i} }
let cachePaginas = new Map();
let cacheLinhas = new Map();
let cacheCru = new Map();
let brutos = new Map();    // linhas com posição de cada página, para o sublinhado
let bordasOcr = new Map(); // cabeçalhos e rodapés vistos nas páginas escaneadas
let audios = new Map();
let vez = 0;               // muda a cada salto; trabalho antigo se descarta
let querTocar = false;

const status = (t, erro) => { $('status').textContent = t || ''; $('status').classList.toggle('erro', !!erro); };

// ---------- Ler a página: texto do PDF ou OCR ----------
function linhas(p) {
  if (!cacheLinhas.has(p)) cacheLinhas.set(p, (async () => {
    const pg = await doc.pdf.getPage(p);
    const v = pg.getViewport({ scale: 1 });
    const c = await pg.getTextContent();
    return { l: T.linhasDoPdf(c.items, v.height), h: v.height };
  })());
  return cacheLinhas.get(p);
}

async function temImagem(p) {
  const ops = await (await doc.pdf.getPage(p)).getOperatorList({ intent: 'print' });
  const O = pdfjs.OPS;
  const im = new Set([O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject, O.paintImageXObjectRepeat, O.paintImageMaskXObjectGroup, O.paintInlineImageXObjectGroup]);
  return ops.fnArray.some(f => im.has(f));
}

let ocrPronto = null;
function ocr() {
  return ocrPronto ||= (async () => {
    if (!window.Tesseract) await new Promise((ok, erro) => {
      const s = document.createElement('script');
      s.src = aqui('./lib/ocr/tesseract.min.js'); s.onload = ok; s.onerror = () => erro(new Error('não consegui carregar o OCR'));
      document.head.append(s);
    });
    return Tesseract.createWorker(['eng', 'por'], 1, {
      workerPath: aqui('./lib/ocr/worker.min.js'), corePath: aqui('./lib/ocr'), langPath: aqui('./lib/ocr'), workerBlobURL: false,
    });
  })().catch(e => { ocrPronto = null; throw e; });
}

// Clareia o papel: divide a imagem pelo fundo estimado, tirando sombra e amarelado
function limparImagem(cv) {
  const w = cv.width, h = cv.height, B = 24;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const im = cx.getImageData(0, 0, w, h), d = im.data;
  const gw = Math.ceil(w / B), gh = Math.ceil(h / B);
  const fundo = new Uint8ClampedArray(gw * gh * 4).fill(255);
  const g = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
  const hist = new Uint16Array(256);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    hist.fill(0); let n = 0;
    for (let yy = y * B; yy < Math.min(h, y * B + B); yy += 2) for (let xx = x * B; xx < Math.min(w, x * B + B); xx += 2) { hist[g[yy * w + xx]]++; n++; }
    let k = 255, s = 0; while (k > 0 && (s += hist[k]) < n * 0.15) k--;
    const j = (y * gw + x) * 4; fundo[j] = fundo[j + 1] = fundo[j + 2] = Math.max(k, 60);
  }
  const p = document.createElement('canvas'); p.width = gw; p.height = gh;
  p.getContext('2d').putImageData(new ImageData(fundo, gw, gh), 0, 0);
  const q = document.createElement('canvas'); q.width = w; q.height = h;
  const qx = q.getContext('2d', { willReadFrequently: true });
  qx.imageSmoothingEnabled = true; qx.imageSmoothingQuality = 'high'; qx.drawImage(p, 0, 0, w, h);
  const f = qx.getImageData(0, 0, w, h).data;
  let escuros = 0;
  for (let i = 0; i < g.length; i++) {
    const v = Math.min(255, Math.max(0, (g[i] / f[i * 4] * 255 - 40) * 1.2));
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
    if (v < 140) escuros++;
  }
  cx.putImageData(im, 0, 0);
  q.width = p.width = 0;
  return escuros / g.length;
}

// Desiste de uma página que passe de 45 s (desenho muito cheio) para não travar as seguintes
async function reconhecer(cv) {
  const w = await ocr();
  let tm;
  const limite = new Promise(ok => { tm = setTimeout(() => ok(null), 45000); });
  const r = await Promise.race([w.recognize(cv, { rotateAuto: true }, { blocks: true, text: true }), limite]);
  clearTimeout(tm);
  if (!r) { ocrPronto = null; w.terminate(); return null; }
  return r.data;
}
let filaOcr = Promise.resolve(); // uma página de cada vez, para o limite de tempo valer por página
function lerPorOcr(p) {
  const pr = filaOcr.then(() => lerPorOcrJa(p));
  filaOcr = pr.catch(() => {});
  return pr;
}
async function lerPorOcrJa(p) {
  const pg = await doc.pdf.getPage(p);
  const tentar = async (giro, lado = 1900) => {
    const v1 = pg.getViewport({ scale: 1, rotation: (pg.rotate + giro) % 360 });
    const v = pg.getViewport({ scale: Math.min(4, lado / Math.max(v1.width, v1.height)), rotation: (pg.rotate + giro) % 360 });
    const cv = document.createElement('canvas');
    cv.width = Math.round(v.width); cv.height = Math.round(v.height);
    // intent print: não depende da tela estar ligada para desenhar
    await pg.render({ canvas: cv, viewport: v, intent: 'print' }).promise;
    // página de texto tem uns 5 a 20% de tinta; muito mais que isso é foto ou capa, e o OCR perderia minutos nela
    const tinta = limparImagem(cv);
    if (tinta > 0.36) { cv.width = 0; return { blocks: [], text: '', confidence: 0, altura: v.height, largura: v.width, vista: v }; }
    const altura = cv.height;
    const data = await reconhecer(cv);
    if (!data) return { blocks: [], text: '', confidence: 0, altura, largura: v.width, vista: v };
    cv.width = 0;
    return Object.assign(data, { altura, vista: v, largura: v.width });
  };
  const d = doc, g0 = d.giro || 0; // as páginas escaneadas de lado costumam vir todas iguais
  let melhor = await tentar(g0);
  // Página de lado ou de cabeça para baixo: procura a posição numa imagem pequena, e só então lê a boa.
  // Capas e fotos também dão nota baixa; depois de duas buscas sem sucesso, para de procurar neste PDF.
  if (melhor.confidence < 55 && melhor.text.trim().length > 40 && (d.buscas || 0) < 2) {
    let g1 = g0, nota = 60;
    for (const g of [0, 90, 270, 180]) {
      if (g === g0) continue;
      const r = await tentar(g, 1100);
      if (r.confidence > nota) { nota = r.confidence; g1 = g; }
      if (nota > 75) break;
    }
    if (g1 !== g0) { const r = await tentar(g1); if (r.confidence > melhor.confidence + 8) { melhor = r; d.giro = g1; } }
    else d.buscas = (d.buscas || 0) + 1;
  }
  if ((d.giro || 0) !== g0 && d === doc && $('dmarca').open) mostrarPagina(mk.p); // endireita a folha na tela de sublinhar
  bordasOcr.set(p, T.bordasDoOcr(melhor.blocks, melhor.altura));
  const viz = [p - 2, p - 1, p + 1, p + 2].flatMap(k => bordasOcr.get(k) || []);
  brutos.set(p, linhasDoOcr(melhor, new Set(viz)));
  return T.paragrafosDoOcr(melhor.blocks, melhor.altura, new Set(viz));
}

// Linhas do OCR com posição. O OCR endireita a página torta; "ponto" leva o toque para essa posição
function linhasDoOcr(d, bordas) {
  const ls = [];
  for (const b of d.blocks || []) for (const pa of b.paragraphs || []) for (const l of pa.lines)
    ls.push({ t: l.text.trim(), x: l.bbox.x0, x2: l.bbox.x1, y: l.bbox.y1 - (l.bbox.y1 - l.bbox.y0) * 0.2, h: (l.bbox.y1 - l.bbox.y0) * 0.8, l });
  const a = d.rotateRadians || 0, cx = d.largura / 2, cy = d.altura / 2, c = Math.cos(a), s = Math.sin(a);
  return {
    ls, vista: d.vista,
    ponto: (px, py) => { const [x, y] = d.vista.convertToViewportPoint(px, py); return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]; },
    volta: (x, y) => d.vista.convertToPdfPoint(cx + (x - cx) * c + (y - cy) * s, cy - (x - cx) * s + (y - cy) * c),
    desde: (i, corte) => {
      const fica = new Set(ls.slice(i).map(k => k.l)), prim = ls[i].l;
      return T.paragrafosDoOcr(d.blocks.map(b => ({ paragraphs: (b.paragraphs || []).map(pa => ({ ...pa, lines: pa.lines.filter(l => fica.has(l)).map(l => l === prim ? { ...l, text: ls[i].t.slice(corte) } : l) })) })), d.altura, bordas);
    },
  };
}

function cru(p) {
  if (!cacheCru.has(p)) {
    const d = doc;
    const pr = (async () => {
      const { l, h } = await linhas(p);
      const texto = l.map(x => x.t).join('\n');
      let porOcr = pref.ocr || T.textoRuim(texto);
      if (!pref.ocr && texto.length < 200) {
        // legenda de figura num PDF que já tem texto de verdade nas páginas ao lado: não é página escaneada
        const boa = async k => { if (k < 1 || k > d.n) return false; const t = (await linhas(k)).l.map(x => x.t).join('\n'); return t.length > 900 && !T.textoRuim(t); };
        const legenda = texto && (await Promise.all([p - 3, p - 2, p - 1, p + 1, p + 2, p + 3].map(boa))).some(Boolean);
        porOcr = !legenda && (porOcr || await temImagem(p));
      }
      if (porOcr) {
        if (d === doc && p === doc.pos.p) status(`Página ${p} é imagem: reconhecendo o texto…`);
        const r = await lerPorOcr(p);
        if (r.length || !texto) return r;
      }
      const viz = await Promise.all([p - 2, p - 1, p + 1, p + 2].filter(k => k >= 1 && k <= d.n).map(async k => (await linhas(k)).l));
      const limpas = T.semMargens(l, h, viz);
      brutos.set(p, {
        ls: l, ponto: (px, py) => [px, h - py], volta: (x, y) => [x, h - y],
        desde: (i, corte) => T.paragrafos(l.slice(i).filter((k, n) => !n || limpas.includes(k)).map((k, n) => n ? k : { ...k, t: k.t.slice(corte) })),
      });
      return T.paragrafos(limpas);
    })();
    pr.catch(() => cacheCru.delete(p));
    cacheCru.set(p, pr);
  }
  return cacheCru.get(p);
}

// ---------- Tradução ----------
// Roda no próprio aparelho: sem limite de uso e sem internet depois da primeira vez
let tradutor = null, pedTrad = new Map(), nTrad = 0;
function pedirTraducao(textos, de, ate) {
  if (!tradutor) {
    tradutor = new Worker(aqui('./traduz-worker.js'));
    tradutor.onmessage = ({ data: m }) => {
      if (m.progresso != null) {
        if (pedTrad.size && !$('dmarca').open) status(m.progresso < 100 ? `Baixando o tradutor${m.lingua ? ' de ' + m.lingua : ''} (só na primeira vez): ${m.progresso}%` : 'Traduzindo…');
        return;
      }
      const p = pedTrad.get(m.id); pedTrad.delete(m.id);
      if (p) m.erro ? p[1](new Error('Não consegui traduzir: ' + (navigator.onLine ? m.erro : 'na primeira vez é preciso internet'))) : p[0](m.textos);
    };
    tradutor.onerror = e => {
      for (const p of pedTrad.values()) p[1](new Error('Não consegui traduzir: ' + (e.message || 'o tradutor não abriu')));
      pedTrad.clear(); tradutor.terminate(); tradutor = null;
    };
  }
  return new Promise((ok, erro) => { const id = ++nTrad; pedTrad.set(id, [ok, erro]); tradutor.postMessage({ id, textos, de, ate }); });
}

let tabela = null;
const prepararLinguas = () => tabela ||= fetch(aqui('./lib/linguas.bin')).then(r => { if (!r.ok) throw new Error('faltou um arquivo do app'); return r.arrayBuffer(); }).then(LG.usarTabela).catch(e => { tabela = null; throw e; });

// Tudo vira português: o texto principal e também as citações em francês, alemão, italiano ou espanhol.
// Nomes de pessoas e títulos de obras ficam como no original.
async function traduzir(ps) {
  if (!ps.length) return ps;
  await prepararLinguas();
  const junto = ps.join(' '), geral = LG.linguaDoTexto(junto) || (T.ehIngles(junto) ? 'en' : 'pt'), alvo = geral === 'pt' ? 'pt' : 'en';
  if (!pref.refs) { ps = ps.map(t => semReferencias(t, alvo === 'pt' ? 'Nota' : 'Note')).filter(Boolean); if (!ps.length) return ps; }
  const saida = [...ps], porLingua = {};
  ps.forEach((t, k) => {
    // parágrafo inteiro em outra língua, ou citações no meio dele
    const l = LG.linguaDoTexto(t), inteiro = l && l !== alvo && LG.TRADUZIVEIS.has(l) && l === geral;
    const cs = inteiro ? [{ l, i: 0, f: t.length }] : LG.citacoes(t, geral === 'pt' ? 'pt' : 'en');
    for (const c of cs) (porLingua[c.l] ||= []).push({ ...c, k, t: t.slice(c.i, c.f) });
  });
  const feitas = [];
  for (const [l, cs] of Object.entries(porLingua)) {
    const r = await pedirTraducao(cs.map(c => c.t), l === 'en' ? null : l, alvo);
    cs.forEach((c, i) => feitas.push({ ...c, r: r[i].trim() }));
  }
  // de trás para a frente, para as posições continuarem valendo
  for (const c of feitas.sort((x, y) => y.i - x.i)) saida[c.k] = saida[c.k].slice(0, c.i) + c.r + saida[c.k].slice(c.f);
  const pt = alvo === 'pt' ? saida : T.corrigirMusica(saida, await pedirTraducao(T.vocabularioMusical(saida)));
  return pt.map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// Página pronta para ouvir: lista de trechos em português
function pagina(p) {
  if (!cachePaginas.has(p)) {
    const d = doc;
    const chave = `4|${d.id}|${pref.ocr ? 'ocr' : 'auto'}|${pref.refs ? 'refs|' : ''}${p}`;
    const pr = (async () => {
      const g = await db('paginas', 'readonly', s => s.get(chave)).catch(() => null);
      if (g) return g;
      let [ps, ] = p < d.n ? T.separarRabo(await cru(p)) : [await cru(p)];
      if (p > 1) ps = T.juntarRabo(T.separarRabo(await cru(p - 1))[1], ps);
      if (d === doc && p === doc.pos.p) status('Traduzindo…');
      const r = T.trechos(await traduzir(ps));
      db('paginas', 'readwrite', s => s.put(r, chave)).catch(() => {});
      return r;
    })();
    pr.catch(() => cachePaginas.delete(p));
    cachePaginas.set(p, pr);
  }
  return cachePaginas.get(p);
}

// ---------- Vozes ----------
let operario = null, pedidos = new Map(), nPedido = 0;
function ligarVoz() {
  if (!operario) {
    operario = new Worker(aqui('./voz-worker.js'), { type: 'module' });
    operario.onmessage = ({ data: m }) => {
      if (m.carregando != null) { m.carregando ? localStorage.setItem('leitor-carregando', '1') : localStorage.removeItem('leitor-carregando'); return; }
      if (m.progresso != null) {
        const t = m.progresso < 1 ? `Baixando a voz (só na primeira vez): ${Math.round(m.progresso * 100)}%` : '';
        if ($('dvoz').open) $('vozst').textContent = t || 'Preparando…';
        else if ($('dmp3').open) $('mp3st').textContent = t || 'Preparando a voz…';
        else status(t || (querTocar && noEspaco ? 'Preparando a voz…' : ''));
        return;
      }
      const p = pedidos.get(m.id); pedidos.delete(m.id);
      if (p) m.erro ? p[1](new Error(m.erro)) : p[0](m.blob);
    };
    operario.onerror = e => {
      for (const p of pedidos.values()) p[1](new Error('a voz do aparelho falhou: ' + (e.message || 'navegador antigo?')));
      pedidos.clear(); operario = null;
    };
  }
}
function vozAparelho(texto, voz) {
  ligarVoz();
  return new Promise((ok, erro) => { const id = ++nPedido; pedidos.set(id, [ok, erro]); operario.postMessage({ id, texto, voz }); });
}

async function conferir(r, nome) {
  if (r.ok) return r;
  let m = '';
  try { const j = await r.json(); m = j.detail?.message || j.error?.message || ''; } catch {}
  const e = new Error(r.status === 401 || r.status === 403 || (r.status === 400 && /key/i.test(m)) ? `${nome} não aceitou a chave. ${m}` : `${nome}: ${m || 'erro ' + r.status}`);
  e.definitivo = r.status >= 400 && r.status < 500 && r.status !== 429;
  throw e;
}

const MOTORES = {
  aparelho: {
    adiante: 4000, max: 650,
    vozes: async () => [...['M3', 'M4', 'M1', 'M5', 'M2'].map((v, i) => [v, 'Natural, masculina ' + (i + 1)]), ...['F3', 'F1', 'F4', 'F2', 'F5'].map((v, i) => [v, 'Natural, feminina ' + (i + 1)]), ['faber', 'Leve: Faber'], ['cadu', 'Leve: Cadu'], ['jeff', 'Leve: Jeff']],
    falar: vozAparelho,
  },
  eleven: {
    adiante: 900, max: 650, nome: 'ElevenLabs',
    vozes: async k => (await (await conferir(await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': k } }), 'ElevenLabs')).json())
      .voices.map(v => [v.voice_id, v.name]),
    falar: async (text, voz, k) => (await conferir(await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voz)}?output_format=mp3_44100_64`, {
      method: 'POST', headers: { 'xi-api-key': k, 'Content-Type': 'application/json' }, body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' }),
    }), 'ElevenLabs')).blob(),
  },
  google: {
    adiante: 1800, max: 650, nome: 'Google',
    vozes: async k => (await (await conferir(await fetch('https://texttospeech.googleapis.com/v1/voices?languageCode=pt-BR', { headers: { 'X-Goog-Api-Key': k } }), 'Google')).json())
      .voices.filter(v => /Chirp3-HD/.test(v.name)).map(v => [v.name, v.name.split('-').pop() + (v.ssmlGender === 'FEMALE' ? ' (feminina)' : ' (masculina)')]),
    falar: async (text, name, k) => {
      const j = await (await conferir(await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
        method: 'POST', headers: { 'X-Goog-Api-Key': k, 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: { text }, voice: { languageCode: 'pt-BR', name }, audioConfig: { audioEncoding: 'MP3' } }),
      }), 'Google')).json();
      return new Blob([Uint8Array.from(atob(j.audioContent), c => c.charCodeAt(0))], { type: 'audio/mpeg' });
    },
  },
};

async function falar(texto) {
  const m = MOTORES[pref.motor];
  const voz = pref.vozes[pref.motor] || (pref.motor === 'aparelho' ? VOZ_PADRAO : '');
  const chave = pref.chaves[pref.motor];
  if (m.nome && !chave) throw Object.assign(new Error(`Coloque sua chave do ${m.nome} em Voz.`), { definitivo: true });
  if (!voz) throw Object.assign(new Error('Escolha uma voz em Voz.'), { definitivo: true });
  for (let i = 0; ; i++) {
    try { return await m.falar(texto, voz, chave); } catch (e) {
      if (e.definitivo || e.message === 'cancelado' || i >= 3) throw e;
      await espera(1500 * 2 ** i);
    }
  }
}

// ---------- Fila de leitura ----------
const chavePos = q => q.p + ':' + q.i;

// Primeiro trecho válido a partir de q (pula páginas vazias). null = fim
async function achar(q) {
  let { p, i } = q;
  for (; p <= doc.n; p++, i = 0) if (i < (await pagina(p)).length) return { p, i };
  return null;
}

function audioDe(q) {
  const k = chavePos(q);
  if (!audios.has(k)) {
    const pr = pagina(q.p).then(ts => falar(ts[q.i])).then(b => URL.createObjectURL(b));
    pr.catch(() => audios.delete(k));
    audios.set(k, pr);
  }
  return audios.get(k);
}

function esquecerAudios(manter = () => false) {
  for (const [k, pr] of audios) if (!manter(k)) { audios.delete(k); pr.then(URL.revokeObjectURL, () => {}); }
}

async function adiantar(q, minha) {
  try {
    // adiante = letras já faladas à frente (1000 letras são mais ou menos 1 minuto)
    for (let n = 0; n < MOTORES[pref.motor].adiante;) {
      q = await achar({ p: q.p, i: q.i + 1 });
      if (!q || minha !== vez) return;
      n += (await pagina(q.p))[q.i].length;
      await audioDe(q);
      if (minha !== vez) return;
    }
    if (q.p < doc.n) await pagina(q.p + 1);
  } catch {} // se falhou, tenta de novo quando chegar a hora
}

// Enquanto o próximo trecho não fica pronto, toca um som inaudível: sem som, o celular congela a página
const espaco = (() => {
  const n = 22050, b = new DataView(new ArrayBuffer(44 + n * 2));
  const s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, n, true); b.setUint32(28, n * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.round(24 * Math.sin(2 * Math.PI * 40 * i / n)), true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
})();

const som = $('som');
let noEspaco = false, trocando = false;
// Alguns Safari não tocam áudio guardado na memória (blob); aí o mesmo áudio vai dentro do endereço
let semBlob = false;
const paraData = async u => new Promise(async (ok, erro) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = () => erro(l.error); l.readAsDataURL(await (await fetch(u)).blob()); });
async function tocarAudio(u, valendo) {
  trocando = true;
  const por = async src => { if (!valendo()) return; som.src = src; som.defaultPlaybackRate = som.playbackRate = pref.vel; if (querTocar) await som.play(); };
  try {
    if (semBlob) await por(await paraData(u));
    else try { await por(u); } catch (e) {
      if (e.name !== 'NotSupportedError') throw e;
      await por(await paraData(u)); semBlob = true;
    }
  } finally { trocando = false; }
}
function tocarEspaco() { noEspaco = true; som.loop = true; som.src = espaco; som.play().catch(() => {}); }

async function tocar(q) {
  const minha = ++vez;
  querTocar = true; botao();
  let pronto = false;
  const url0 = audios.get(chavePos(q));
  if (url0) await Promise.race([url0.then(() => { pronto = true; }, () => {}), Promise.resolve()]);
  if (!pronto) tocarEspaco();
  try {
    q = await achar(q);
    if (minha !== vez) return;
    if (!q) { parar(); status('Fim do documento.'); return; }
    irPara(q);
    if (!pronto) status('Preparando a voz…');
    let url;
    for (let n = 0; ; n++) {
      try { url = await audioDe(q); break; } catch (e) {
        if (minha !== vez) return;
        if (e.definitivo || (n >= 4 && e.message !== 'cancelado')) throw e;
        await espera(e.message === 'cancelado' ? 50 : 4000);
      }
    }
    if (minha !== vez) return;
    noEspaco = false; som.loop = false; status('');
    await tocarAudio(url, () => minha === vez);
    if (minha !== vez) return;
    esquecerAudios(k => { const [p, i] = k.split(':').map(Number); return p > q.p || (p === q.p && i >= q.i - 1); });
    adiantar(q, minha);
  } catch (e) {
    if (minha !== vez || e.name === 'AbortError') return;
    parar();
    status(e.name === 'NotAllowedError' ? 'Toque em ▶ para ouvir.' : e.message, e.name !== 'NotAllowedError');
  }
}

function saltar(q) {
  operario?.postMessage({ limpar: true });
  esquecerAudios();
  if (querTocar) tocar(q); else { vez++; noEspaco = false; som.removeAttribute('src'); mostrarEm(q); }
}
async function mostrarEm(q) {
  const minha = vez;
  doc.pos = q; contador();
  status('Preparando a página…');
  try { const r = await achar(q); if (minha !== vez) return; status(''); if (r) irPara(r); } catch (e) { if (minha === vez) status(e.message, true); }
}

function parar() { querTocar = false; som.pause(); botao(); }
function alternar() {
  if (!doc) return;
  if (querTocar) return parar();
  if (som.src && !noEspaco && !som.ended) { querTocar = true; botao(); som.play().catch(e => status(e.message, true)); adiantar(doc.pos, vez); }
  else tocar(doc.pos);
}
async function vizinho(d) {
  if (!doc) return;
  let { p, i } = doc.pos; i += d;
  if (i < 0) {
    if (p === 1) i = 0;
    else { p--; try { i = Math.max(0, (await pagina(p)).length - 1); } catch (e) { return status(e.message, true); } }
  }
  if (d > 0 && querTocar) tocar({ p, i }); else saltar({ p, i });
}

som.onended = () => { if (querTocar && !noEspaco) tocar({ p: doc.pos.p, i: doc.pos.i + 1 }); };
// pausado por ligação, fone desconectado etc.
som.onpause = () => { if (querTocar && !som.ended && !noEspaco && som.currentTime > 0 && !som.seeking) setTimeout(() => { if (som.paused && querTocar && !noEspaco && !som.ended && som.currentTime > 0) { querTocar = false; botao(); } }, 400); };
som.onerror = () => { if (querTocar && !trocando && !noEspaco && som.getAttribute('src')) { audios.delete(chavePos(doc.pos)); tocar({ p: doc.pos.p, i: doc.pos.i + 1 }); } };

// Controles na tela bloqueada e no fone
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  const h = { play: () => querTocar || alternar(), pause: parar, stop: parar, previoustrack: () => vizinho(-1), nexttrack: () => vizinho(1),
    seekbackward: () => { som.currentTime = Math.max(0, som.currentTime - 10); }, seekforward: () => { som.currentTime = Math.min(som.duration || 0, som.currentTime + 10); } };
  for (const k in h) try { ms.setActionHandler(k, h[k]); } catch {}
}

// ---------- Tela ----------
function botao() {
  $('tocar').textContent = querTocar ? '❚❚' : '▶';
  $('tocar').setAttribute('aria-label', querTocar ? 'Pausar' : 'Ouvir');
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = querTocar ? 'playing' : 'paused';
}
function contadorDe(p) { $('pag').value = p; $('total').textContent = 'de ' + doc.n; }
function contador() {
  $('pag').value = doc.pos.p; $('total').textContent = 'de ' + doc.n;
  localStorage.setItem('leitor-pos-' + doc.id, JSON.stringify(doc.pos));
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: doc.nome, artist: `Página ${doc.pos.p} de ${doc.n}`, album: 'Leitor de PDF', artwork: [{ src: aqui('./icone-512.png'), sizes: '512x512', type: 'image/png' }] });
}
// Tela larga (PC, iPad deitado): a página original fica ao lado do texto
let lado = '';
const larga = matchMedia('(min-width:1000px)');
async function mostrarLado() {
  if (!larga.matches || !doc) return;
  const d = doc, p = doc.pos.p, chave = d.id + p + (d.giro || 0);
  if (lado === chave) return;
  lado = chave;
  try {
    const pg = await d.pdf.getPage(p), rot = (pg.rotate + (d.giro || 0)) % 360, v1 = pg.getViewport({ scale: 1, rotation: rot });
    const v = pg.getViewport({ scale: Math.min(3, 1600 / Math.max(v1.width, v1.height)), rotation: rot });
    const cv = document.createElement('canvas'); cv.width = Math.round(v.width); cv.height = Math.round(v.height);
    await pg.render({ canvas: cv, viewport: v, intent: 'print' }).promise;
    if (lado === chave) $('lado').replaceChildren(cv);
  } catch { if (lado === chave) lado = ''; }
}
larga.onchange = mostrarLado;
let mostrada = null;
async function irPara(q) {
  const d = doc;
  doc.pos = q; contador(); mostrarLado();
  const chave = d.id + q.p;
  if (mostrada !== chave || !$('texto').children.length) {
    const ts = await pagina(q.p);
    if (d !== doc || doc.pos.p !== q.p) return;
    mostrada = chave;
    $('texto').replaceChildren(...ts.map((t, i) => {
      const e = document.createElement('p'); e.textContent = t;
      e.onclick = () => { querTocar = true; tocarEspaco(); saltar({ p: q.p, i }); };
      return e;
    }));
  }
  [...$('texto').children].forEach((e, i) => e.classList.toggle('agora', i === doc.pos.i));
  $('texto').children[doc.pos.i]?.scrollIntoView({ block: 'center', behavior: document.hidden ? 'auto' : 'smooth' });
}

// Entrega ao pdf.js só os pedaços do arquivo que ele pedir: PDF de 200 MB abre como um pequeno
function pedacos(blob) {
  const t = new pdfjs.PDFDataRangeTransport(blob.size, null);
  t.requestDataRange = (ini, fim) => blob.slice(ini, fim).arrayBuffer().then(b => t.onDataRange(ini, new Uint8Array(b)));
  return t;
}

const lerPdf = blob => pdfjs.getDocument({ range: pedacos(blob), rangeChunkSize: 262144, disableAutoFetch: true, disableStream: true, cMapUrl: aqui('./lib/pdf/cmaps/'), standardFontDataUrl: aqui('./lib/pdf/standard_fonts/'), wasmUrl: aqui('./lib/pdf/wasm/') });

async function abrir(id, nome, blob) {
  abrindo = true;
  parar(); vez++; som.removeAttribute('src');
  operario?.postMessage({ limpar: true });
  esquecerAudios(); cachePaginas = new Map(); cacheLinhas = new Map(); cacheCru = new Map(); bordasOcr = new Map(); brutos = new Map(); mostrada = null;
  $('inicio').hidden = true; $('leitura').hidden = false; $('texto').replaceChildren();
  $('nome').textContent = E.tituloEAutor(nome).titulo; status('Abrindo o PDF…'); lado = ''; $('lado').replaceChildren();
  try {
    doc?.pdf.destroy?.();
    const tarefa = lerPdf(blob);
    tarefa.onPassword = (dar, motivo) => {
      const s = prompt(motivo === 2 ? 'Senha errada. Tente de novo:' : 'Este PDF pede senha:');
      if (s == null) tarefa.destroy(); else dar(s);
    };
    const pdf = await tarefa.promise;
    doc = { id, nome, pdf, n: pdf.numPages, pos: { p: 1, i: 0 } };
    // já deixa prontos o tradutor e depois a voz, enquanto a pessoa escolhe onde começar
    pedirTraducao([]).catch(() => {}).then(() => { if (pref.motor === 'aparelho') { ligarVoz(); operario.postMessage({ preparar: pref.vozes.aparelho || VOZ_PADRAO }); } });
    abrindo = false;
  } catch (e) { abrindo = false; doc = null; inicio(); aviso('Não consegui abrir este PDF: ' + e.message); return; }
  const g = JSON.parse(localStorage.getItem('leitor-pos-' + id) || 'null');
  if (g && g.p <= doc.n) return mostrarEm(g);
  status(''); contadorDe(1);
  abrirMarcar(1);
}

const aviso = t => { $('aviso').textContent = t; };

async function escolher(f) {
  if (!f) return;
  aviso('');
  const nome = f.name.replace(/\.pdf$/i, '');
  const id = `${f.name}|${f.size}`;
  await abrir(id, nome, f);
  if (doc?.id !== id) return;
  // se faltar espaço, continua aberto; só não fica guardado
  setTimeout(() => db('docs', 'readwrite', s => s.put({ id, nome, blob: f, quando: Date.now() })).then(() => navigator.storage?.persist?.()).catch(() => {}), 1500);
}

let estante = 0;
async function inicio() {
  const eu = ++estante;
  $('inicio').hidden = false; $('leitura').hidden = true;
  let ds = [];
  try { ds = (await db('docs', 'readonly', s => s.getAll())).sort((a, b) => b.quando - a.quando); } catch {}
  if (eu !== estante) return;
  const itens = ds.map(d => E.cartao(d, JSON.parse(localStorage.getItem('leitor-pos-' + d.id) || 'null'), {
    abrir: () => { db('docs', 'readwrite', s => s.put({ ...d, quando: Date.now() })).catch(() => {}); abrir(d.id, d.nome, d.blob); },
    tirar: async titulo => {
      if (!confirm(`Tirar “${titulo}” do leitor? O arquivo original continua no aparelho.`)) return;
      await db('docs', 'readwrite', s => s.delete(d.id));
      for (const k of ['', '3|', '4|']) await db('paginas', 'readwrite', s => s.delete(IDBKeyRange.bound(k + d.id + '|', k + d.id + '|\uffff')));
      await db('paginas', 'readwrite', s => s.delete('capa|' + d.id));
      localStorage.removeItem('leitor-pos-' + d.id); inicio();
    },
  }));
  $('guardados').hidden = !ds.length; $('outros').hidden = ds.length < 2;
  $('atual').replaceChildren(...itens.slice(0, 1)); $('lista').replaceChildren(...itens.slice(1));
  // primeiro as capas já guardadas; depois faz as que faltam, uma por vez
  const faltam = [];
  await Promise.all(ds.map(async (d, k) => {
    const c = await db('paginas', 'readonly', s => s.get('capa|' + d.id)).catch(() => null);
    if (c) itens[k].vestir(c); else faltam.push(k);
  }));
  for (const k of faltam.sort((a, b) => a - b)) {
    if (eu !== estante || abrindo || $('inicio').hidden) return;
    const d = ds[k];
    try {
      const c = await E.fazerCapa(() => lerPdf(d.blob));
      itens[k].vestir(c);
      await db('paginas', 'readwrite', s => s.put(c, 'capa|' + d.id));
    } catch (e) { console.warn('capa', e.message); }
  }
}

// ---------- Sublinhar onde a leitura começa ----------
let mk = null; // { p, vista, marca, desenho }
function abrirMarcar(p) {
  parar();
  if (!$('dmarca').open) $('dmarca').showModal();
  mostrarPagina(p);
}
async function mostrarPagina(p) {
  p = Math.min(doc.n, Math.max(1, Math.round(p) || 1));
  mk?.desenho?.cancel();
  const eu = mk = { p, vez: 0 }, d = doc;
  $('mkpag').value = p; $('mktotal').textContent = 'de ' + d.n;
  $('mkantes').disabled = p <= 1; $('mkdepois').disabled = p >= d.n;
  limparMarca('Passe o dedo embaixo da primeira palavra.');
  try {
    const pg = await d.pdf.getPage(p);
    if (eu !== mk) return;
    const largura = $('mkfolha').clientWidth || 360;
    const rot = (pg.rotate + (d.giro || 0)) % 360;
    const v1 = pg.getViewport({ scale: 1, rotation: rot });
    const cv = document.createElement('canvas');
    eu.vista = pg.getViewport({ scale: largura * Math.min(2, Math.max(1.5, devicePixelRatio || 1)) / v1.width, rotation: rot });
    cv.width = Math.round(eu.vista.width); cv.height = Math.round(eu.vista.height);
    eu.desenho = pg.render({ canvas: cv, viewport: eu.vista, intent: 'print' });
    await eu.desenho.promise;
    if (eu !== mk) return;
    $('mkcanvas').replaceChildren(cv);
    $('mkrola').scrollTop = 0;
    await espera(1200);
    if (eu === mk && !brutos.has(p)) cru(p).catch(() => {});
  } catch (e) { if (eu === mk && e.name !== 'RenderingCancelledException') $('mkst').textContent = 'Não consegui mostrar a página: ' + e.message; }
}
function limparMarca(t) {
  if (mk) mk.marca = null;
  $('mkrisco').setAttribute('points', ''); $('mklinha').style.display = 'none'; $('mkouvir').disabled = true; $('mkst').textContent = t || '';
}
async function marcar(x, y) { // x, y de 0 a 1 dentro da folha
  const eu = mk; if (!eu?.vista) return;
  const n = ++eu.vez;
  if (!brutos.has(eu.p)) $('mkst').textContent = 'Lendo as linhas desta página…';
  try {
    if (!brutos.has(eu.p)) await cru(eu.p);
    if (eu !== mk || n !== eu.vez) return;
    const b = brutos.get(eu.p);
    const m = b && T.acharMarca(b.ls, ...b.ponto(...eu.vista.convertToPdfPoint(x * eu.vista.width, y * eu.vista.height)));
    if (!m) return limparMarca('Não achei texto aí. Tente embaixo de uma palavra.');
    const l = b.ls[m.i], x0 = l.x + (l.x2 - l.x) * m.corte / l.t.length, yb = l.y + l.h * 0.22;
    const [ax, ay] = eu.vista.convertToViewportPoint(...b.volta(x0, yb)), [bx, by] = eu.vista.convertToViewportPoint(...b.volta(l.x2, yb));
    const L = $('mklinha'), pc = (v, t) => v / t * 100;
    L.setAttribute('x1', pc(ax, eu.vista.width) + '%'); L.setAttribute('x2', pc(bx, eu.vista.width) + '%');
    L.setAttribute('y1', pc(ay, eu.vista.height) + '%'); L.setAttribute('y2', pc(by, eu.vista.height) + '%');
    $('mkrisco').setAttribute('points', ''); L.style.display = '';
    eu.marca = m; $('mkouvir').disabled = false;
    $('mkst').textContent = `Começa em “${l.t.slice(m.corte).slice(0, 60)}”`;
  } catch (e) { if (eu === mk) limparMarca(e.message); }
}
async function ouvirDaMarca() {
  const { p, marca } = mk || {}; if (!marca) return;
  const d = doc, minha = ++vez;
  querTocar = true; botao(); tocarEspaco();
  fecharMarcar();
  operario?.postMessage({ limpar: true }); esquecerAudios();
  doc.pos = { p, i: 0 }; contador(); mostrada = null; $('texto').replaceChildren(); status('Traduzindo…');
  const pr = (async () => {
    let ps = brutos.get(p).desde(marca.i, marca.corte);
    if (p < d.n) ps = T.separarRabo(ps)[0];
    return T.trechos(await traduzir(ps));
  })();
  try {
    const r = await pr;
    if (d !== doc) return;
    // a página passa a começar no sublinhado, também quando o PDF for reaberto
    cachePaginas.set(p, Promise.resolve(r));
    db('paginas', 'readwrite', s => s.put(r, `4|${d.id}|${pref.ocr ? 'ocr' : 'auto'}|${pref.refs ? 'refs|' : ''}${p}`)).catch(() => {});
    if (minha === vez) { if (querTocar) tocar({ p, i: 0 }); else mostrarEm({ p, i: 0 }); }
  } catch (e) { if (minha === vez) { parar(); status(e.message, true); } }
}
{
  const f = $('mkfolha'); let pts = null;
  const em = e => { const r = f.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  f.onpointerdown = e => { if (!e.isPrimary || e.button) return; pts = [em(e)]; };
  f.onpointermove = e => {
    if (!pts || !e.isPrimary) return;
    if (pts.length === 1) { try { f.setPointerCapture(e.pointerId); } catch {} limparMarca(''); }
    pts.push(em(e));
    const r = f.getBoundingClientRect();
    $('mkrisco').setAttribute('points', pts.map(([x, y]) => `${x * r.width},${y * r.height}`).join(' '));
  };
  f.onpointerup = e => {
    if (!pts || !e.isPrimary) return;
    const ys = pts.map(q => q[1]).sort((a, b) => a - b), x = Math.min(...pts.map(q => q[0])); pts = null;
    marcar(x, ys[ys.length >> 1]);
  };
  f.onpointercancel = () => { pts = null; $('mkrisco').setAttribute('points', ''); }; // virou rolagem
}
$('abrirMarca').onclick = () => abrirMarcar(doc.pos.p);
function fecharMarcar() {
  if (!mk) return;
  mk.desenho?.cancel(); mk = null;
  if ($('dmarca').open) $('dmarca').close();
  if (doc && !querTocar && !$('texto').children.length) mostrarEm(doc.pos);
}
$('mkfechar').onclick = fecharMarcar;
$('dmarca').onclose = fecharMarcar; // botão voltar do Android e tecla Esc
$('mkantes').onclick = () => mostrarPagina(mk.p - 1);
$('mkdepois').onclick = () => mostrarPagina(mk.p + 1);
$('mkpag').onchange = () => mostrarPagina(+$('mkpag').value);
$('mkouvir').onclick = ouvirDaMarca;

// ---------- Salvar MP3 ----------
let salvando = false;
async function salvarMp3() {
  if (salvando) { salvando = false; return; }
  const de = Math.max(1, +$('mp3de').value || 1), ate = Math.min(doc.n, +$('mp3ate').value || doc.n), d = doc;
  if (de > ate) { $('mp3st').textContent = 'Confira o intervalo de páginas.'; return; }
  parar(); salvando = true; $('mp3ok').textContent = 'Cancelar';
  tocarEspaco(); // mantém o celular trabalhando com a tela apagada
  const partes = [];
  try {
    for (let p = de; p <= ate; p++) {
      const ts = await pagina(p);
      for (let i = 0; i < ts.length; i++) {
        if (!salvando || d !== doc) throw new Error('cancelado');
        $('mp3st').textContent = `Página ${p} de ${ate}, trecho ${i + 1} de ${ts.length}`;
        partes.push(await falar(ts[i]));
      }
    }
    if (!partes.length) throw new Error('não achei texto nessas páginas');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(partes, { type: 'audio/mpeg' }));
    a.download = `${d.nome} - p${de}-${ate}.mp3`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    $('mp3st').textContent = 'Pronto. O MP3 está nos seus downloads.';
  } catch (e) { $('mp3st').textContent = e.message === 'cancelado' ? 'Cancelado.' : 'Parou: ' + e.message; }
  salvando = false; $('mp3ok').textContent = 'Salvar MP3';
  if (noEspaco && !querTocar) som.pause();
}

// ---------- Painel de voz ----------
async function painelVoz() {
  const m = pref.motor;
  document.querySelectorAll('[name=motor]').forEach(r => { r.checked = r.value === m; });
  document.querySelectorAll('[data-motor]').forEach(e => { e.hidden = e.dataset.motor !== m; });
  $('blocoChave').hidden = m === 'aparelho';
  $('chave').value = pref.chaves[m] || '';
  const sel = $('voz'); sel.replaceChildren(); $('vozst').textContent = '';
  if (m !== 'aparelho' && !pref.chaves[m]) return;
  try {
    const vs = await MOTORES[m].vozes(pref.chaves[m]);
    if (m !== pref.motor) return;
    sel.replaceChildren(...vs.map(([v, n]) => new Option(n, v)));
    if (!vs.some(v => v[0] === pref.vozes[m])) { pref.vozes[m] = vs[0]?.[0]; salvarPref(); }
    sel.value = pref.vozes[m];
  } catch (e) { $('vozst').textContent = e.message; }
}
function vozMudou() {
  salvarPref(); operario?.postMessage({ limpar: true }); esquecerAudios();
  if (doc) { const q = doc.pos; if (querTocar) tocar(q); else { vez++; som.removeAttribute('src'); } }
}
async function testarVoz() {
  parar(); vez++; tocarEspaco(); $('vozst').textContent = 'Preparando…';
  const minha = vez;
  try {
    const u = URL.createObjectURL(await falar('Olá! Eu vou ler os seus livros em português. Em 1812, Choron citou os solfeggi de Fenaroli, e Bach já era estudado em Leipzig.'));
    if (minha !== vez) return;
    noEspaco = false; som.loop = false; querTocar = true; try { await tocarAudio(u, () => minha === vez); } finally { querTocar = false; } $('vozst').textContent = '';
    status('');
    som.addEventListener('ended', () => { if (minha === vez) som.removeAttribute('src'); }, { once: true });
  } catch (e) { som.pause(); $('vozst').textContent = e.message; }
}

// ---------- Ligações ----------
$('arquivo').onchange = e => { escolher(e.target.files[0]); e.target.value = ''; };
$('voltar').onclick = () => { parar(); vez++; inicio(); };
$('tocar').onclick = alternar;
$('antes').onclick = () => vizinho(-1);
$('depois').onclick = () => vizinho(1);
$('pag').onchange = () => { const p = Math.min(doc.n, Math.max(1, Math.round(+$('pag').value) || 1)); if (querTocar) tocarEspaco(); saltar({ p, i: 0 }); };
$('vel').value = String(pref.vel);
$('vel').onchange = () => { pref.vel = +$('vel').value; salvarPref(); if (!noEspaco) som.playbackRate = pref.vel; };
document.querySelectorAll('.abrirVoz').forEach(b => { b.onclick = () => { painelVoz(); $('ocr').checked = pref.ocr; $('pulaRefs').checked = !pref.refs; $('dvoz').showModal(); }; });
document.querySelectorAll('[name=motor]').forEach(r => { r.onchange = () => { pref.motor = r.value; painelVoz(); vozMudou(); }; });
$('chave').onchange = () => { pref.chaves[pref.motor] = $('chave').value.trim(); painelVoz().then(vozMudou); };
$('voz').onchange = () => { pref.vozes[pref.motor] = $('voz').value; vozMudou(); };
$('testar').onclick = testarVoz;
$('ocr').onchange = $('pulaRefs').onchange = () => {
  pref.ocr = $('ocr').checked; pref.refs = !$('pulaRefs').checked; salvarPref();
  if (doc) { cachePaginas = new Map(); cacheCru = new Map(); mostrada = null; saltar({ p: doc.pos.p, i: 0 }); }
};
$('abrirMp3').onclick = () => { $('mp3de').value = doc.pos.p; $('mp3ate').value = doc.n; $('mp3de').max = $('mp3ate').max = doc.n; $('dmp3').showModal(); };
$('mp3ok').onclick = salvarMp3;
document.querySelectorAll('dialog .fechar').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); escolher([...e.dataTransfer.files].find(f => /pdf$/i.test(f.name))); });
$('lado').onclick = () => abrirMarcar(doc.pos.p);
const irPagina = d => { const p = Math.min(doc.n, Math.max(1, doc.pos.p + d)); if (p !== doc.pos.p) { if (querTocar) tocarEspaco(); saltar({ p, i: 0 }); } };
document.addEventListener('keydown', e => {
  if (!doc || $('leitura').hidden || /INPUT|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]') || e.ctrlKey || e.altKey || e.metaKey) return;
  const f = { ArrowLeft: () => vizinho(-1), ArrowRight: () => vizinho(1), PageUp: () => irPagina(-1), PageDown: () => irPagina(1) }[e.key];
  if (f) { e.preventDefault(); f(); }
});
// app instalado no PC: abrir um PDF pelo Windows com "Abrir com > Leitor de PDF"
window.launchQueue?.setConsumer(async l => { if (l.files?.[0]) escolher(await l.files[0].getFile()); });
let convite = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); convite = e; $('instalar').hidden = false; });
addEventListener('appinstalled', () => { $('instalar').hidden = true; });
$('instalar').onclick = async () => { convite?.prompt(); if ((await convite?.userChoice)?.outcome === 'accepted') $('instalar').hidden = true; };
$('versao').textContent = 'Versão ' + VERSAO;
document.addEventListener('keydown', e => { if (e.code === 'Space' && doc && !$('leitura').hidden && !/INPUT|SELECT|BUTTON/.test(e.target.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); alternar(); } });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => {
  // na primeira visita, recarrega uma vez para a voz poder usar vários núcleos
  if (window.crossOriginIsolated || doc || abrindo || sessionStorage.getItem('leitor-recarregou')) return;
  sessionStorage.setItem('leitor-recarregou', '1');
  if (navigator.serviceWorker.controller) location.reload();
  else navigator.serviceWorker.addEventListener('controllerchange', () => { if (!doc && !abrindo) location.reload(); }, { once: true });
}).catch(() => {});
if (semMemoria) aviso('Este aparelho não teve memória para a voz natural. Voltei para a voz leve; dá para trocar em Voz.');
inicio();
