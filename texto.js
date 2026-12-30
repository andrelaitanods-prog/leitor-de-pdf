// Transforma o conteúdo de uma página de PDF em parágrafos limpos, prontos para ouvir.

const PALAVRAS_EN = new Set('the of and to in is that for it as was with be by on not he his are this at from but have an they which you were her she all their one we can has there been if more when will would who so no out up into than them its only some could these two may then do any my now such like other our over also after did many must through where your how each those because very just most should about'.split(' '));
const PALAVRAS_PT = new Set('de que não do da em um para com uma os no se na por mais as dos como mas ao ele das tem seu sua ou quando muito nos já eu também só pelo pela até isso ela entre depois sem mesmo aos seus quem nas me esse eles você essa num nem suas meu às minha numa pelos elas qual nós lhe deles essas esses pelas este dele são está foi ser há é era à'.split(' '));

const palavras = t => t.toLowerCase().match(/\p{L}+/gu) || [];

export function ehPortugues(t) {
  let en = 0, pt = 0;
  for (const p of palavras(t)) { if (PALAVRAS_EN.has(p)) en++; if (PALAVRAS_PT.has(p)) pt++; }
  return pt > en * 1.5 && pt >= 3;
}

// A camada de texto do PDF presta? (fontes quebradas e OCR ruim viram sopa de letras)
export function textoRuim(t) {
  const semEspaco = t.replace(/\s/g, '');
  if (semEspaco.length < 60) return false;
  const letras = (semEspaco.match(/\p{L}/gu) || []).length;
  if (letras / semEspaco.length < 0.55) return true;
  if ((t.match(/[\ufffd\ue000-\uf8ff]/g) || []).length > semEspaco.length * 0.03) return true;
  const ps = palavras(t);
  if (ps.length < 40) return ps.length < 4;
  const latinas = (t.match(/[a-zà-ÿ]/gi) || []).length;
  if (latinas < letras * 0.6) return false; // outro alfabeto: não dá para julgar por palavras
  const comuns = ps.filter(p => PALAVRAS_EN.has(p) || PALAVRAS_PT.has(p)).length;
  const soltas = ps.filter(p => p.length === 1).length;
  return comuns / ps.length < 0.1 || soltas / ps.length > 0.35;
}

// itens do pdf.js -> linhas com posição
export function linhasDoPdf(itens, altura) {
  const linhas = [];
  let l = null;
  for (const it of itens) {
    if (typeof it.str !== 'string') continue;
    const x = it.transform[4], y = altura - it.transform[5];
    const h = it.height || Math.hypot(it.transform[2], it.transform[3]) || 10;
    if (it.str.trim()) {
      const mesma = l && Math.abs(y - l.y) < Math.max(h, l.h) * 0.6 && x >= l.x2 - l.h * 2 && x - l.x2 < l.h * 4;
      // número de nota de rodapé sobrescrito: não vale a pena ouvir
      if (mesma && h < l.h * 0.75 && /^[\d,*†‡]+$/.test(it.str.trim())) { l.x2 = Math.max(l.x2, x + it.width); l.nota = true; continue; }
      if (mesma) {
        // depois de uma nota retirada o espaço pode ter ido junto com ela
        const espaco = (x - l.x2 > l.h * 0.15 || (l.nota && /^[\p{L}“‘"(]/u.test(it.str))) && !/\s$/.test(l.t) && !/^\s/.test(it.str);
        l.t += (espaco ? ' ' : '') + it.str; l.nota = false;
        l.x2 = Math.max(l.x2, x + it.width);
        if (h > l.h) { l.h = h; l.y = y; }
      } else {
        l = { t: it.str, x, y, h, x2: x + it.width };
        linhas.push(l);
      }
    } else if (l && it.str) l.t += ' ';
  }
  for (const k of linhas) k.t = k.t.replace(/\s+/g, ' ').trim();
  return linhas.filter(k => k.t);
}

const molde = t => t.toLowerCase().replace(/[\divxlc]+/g, '#').replace(/[^\p{L}#]+/gu, '');
const soNumero = t => /^[\s\-–—|.[\]()]*(page|p\.|página)?\s*(\d{1,4}|[ivxlc]{1,7})(\s*(of|de|\/)\s*\d+)?[\s\-–—|.[\]()]*$/i.test(t);

// Tira cabeçalho, rodapé e número de página. vizinhas = linhas das páginas próximas
export function semMargens(linhas, altura, vizinhas) {
  const naBorda = l => l.y < altura * 0.11 || l.y > altura * 0.9;
  const repetidas = new Set();
  for (const v of vizinhas) for (const l of v) if (naBorda(l)) repetidas.add(molde(l.t));
  return linhas.filter(l => !(naBorda(l) && (soNumero(l.t) || repetidas.has(molde(l.t)))));
}

function emendar(a, b) {
  if (/\p{L}[-\u00ad\u2010]$/u.test(a) && /^\p{Ll}/u.test(b)) return a.slice(0, -1) + b;
  return a + ' ' + b;
}

export function paragrafos(linhas) {
  if (!linhas.length) return [];
  const saltos = [];
  for (let i = 1; i < linhas.length; i++) { const d = linhas[i].y - linhas[i - 1].y; if (d > 0) saltos.push(d); }
  saltos.sort((a, b) => a - b);
  const passo = saltos[Math.floor(saltos.length * 0.4)] || linhas[0].h * 1.2;
  const out = [];
  let p = linhas[0].t;
  for (let i = 1; i < linhas.length; i++) {
    const a = linhas[i - 1], b = linhas[i];
    const d = b.y - a.y;
    const terminou = /[.!?:;"”’)\]]$/.test(a.t);
    const mudouFonte = Math.max(a.h, b.h) / Math.min(a.h, b.h) > 1.18;
    const longe = d > passo * 1.45;
    const recuo = d > 0 && b.x - a.x > b.h * 0.8 && terminou;
    if (mudouFonte || longe || recuo) { out.push(p); p = b.t; } else p = emendar(p, b.t);
  }
  out.push(p);
  return out.map(limpar).filter(Boolean);
}

export function limpar(t) {
  return t.normalize('NFKC')
    .replace(/\u00ad/g, '')
    .replace(/https?:\/\/\S+|www\.\S+/g, '')
    .replace(/\s?[[(]?\b\d+(\s*[,–-]\s*\d+)*\]/g, '')
    .replace(/([.\-_·•*=~])(\s?\1){3,}/g, ' ')
    .replace(/[|¦•■□▪●◆]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

// Qual linha foi sublinhada? linhas têm x, x2, y (base das letras) e h. Devolve { i, corte } ou null
export function acharMarca(linhas, x, y) {
  let melhor = null;
  linhas.forEach((l, i) => {
    const fora = Math.max(0, l.x - x, x - l.x2);
    const custo = Math.abs(y - l.y - l.h * 0.1) + fora * 0.5;
    if (!melhor || custo < melhor.custo) melhor = { i, custo };
  });
  if (!melhor || melhor.custo > linhas[melhor.i].h * 6) return null;
  const l = linhas[melhor.i];
  // palavra onde o traço começou (ou a seguinte, se começou no espaço antes dela)
  const alvo = (x - l.x) / Math.max(1, l.x2 - l.x) * l.t.length;
  let corte = 0;
  for (const m of l.t.matchAll(/\S+/g)) if (m.index <= alvo + 1.5) corte = m.index;
  return { i: melhor.i, corte };
}

// Resultado do OCR (tesseract) -> parágrafos, jogando fora sujeira do papel
// bordas = moldes das linhas de borda das páginas vizinhas já lidas; altura = altura da imagem
export function bordasDoOcr(blocos, altura) {
  const out = [];
  for (const b of blocos || []) for (const p of b.paragraphs || []) for (const l of p.lines)
    if (l.bbox.y1 < altura * 0.12 || l.bbox.y0 > altura * 0.89) out.push(molde(l.text));
  return out.filter(m => m.length > 2);
}

export function paragrafosDoOcr(blocos, altura = Infinity, bordas = new Set()) {
  const out = [];
  for (const b of blocos || []) for (const p of b.paragraphs || []) {
    const ls = p.lines.filter(l => l.confidence > 30 && /\p{L}{2}/u.test(l.text)
      && !((l.bbox.y1 < altura * 0.12 || l.bbox.y0 > altura * 0.89) && (soNumero(l.text) || bordas.has(molde(l.text))))).map(l => l.text.trim());
    if (!ls.length || p.confidence < 40) continue;
    const t = limpar(ls.reduce(emendar));
    if (!t || soNumero(t)) continue;
    const letras = (t.match(/\p{L}/gu) || []).length;
    if (letras < 3 || letras / t.replace(/\s/g, '').length < 0.55) continue;
    // o mesmo parágrafo cortado em dois pelo OCR
    if (out.length && !/[.!?:;"”)]$/.test(out[out.length - 1]) && /^\p{Ll}/u.test(t)) out[out.length - 1] = emendar(out[out.length - 1], t);
    else out.push(t);
  }
  return out;
}

const ABREV = /(?:\b(?:Mr|Mrs|Ms|Dr|Dra|Sr|Sra|St|Prof|Profa|vs|etc|cf|ex|fig|Fig|vol|Vol|no|No|p|pp|pág|op|Op|ed|Ed|séc|av|Av|e\.g|i\.e|al)|\b\p{Lu})\.$/u;

export function frases(t) {
  const out = [];
  let ini = 0;
  for (const m of t.matchAll(/[.!?…]+["”’)\]]*\s+/g)) {
    const fim = m.index + m[0].length;
    const f = t.slice(ini, fim).trim();
    if (ABREV.test(f)) continue;
    out.push(f); ini = fim;
  }
  const r = t.slice(ini).trim();
  if (r) out.push(r);
  return out;
}

// Frase que continua na página seguinte: separa o pedaço final para ser lido junto com ela
export function separarRabo(ps) {
  if (!ps.length) return [ps, ''];
  const ult = ps[ps.length - 1];
  if (/[.!?…:]["”’)\]]*$/.test(ult) || ult.length < 40) return [ps, ''];
  const fs = frases(ult);
  const rabo = fs.pop();
  if (rabo.length > 600) return [ps, ''];
  const resto = fs.join(' ');
  return [resto ? [...ps.slice(0, -1), resto] : ps.slice(0, -1), rabo];
}

export function juntarRabo(rabo, ps) {
  if (!rabo) return ps;
  if (!ps.length) return [rabo];
  // o começo da página pode ser um título; junta no primeiro parágrafo que começa em minúscula
  const i = ps.slice(0, 3).findIndex(p => /^\p{Ll}/u.test(p));
  if (i < 0) return [rabo, ...ps];
  return ps.map((p, k) => k === i ? emendar(rabo, p) : p);
}

// Trechos de áudio: parágrafos inteiros quando cabem, senão grupos de frases
export function trechos(ps, max = 650) {
  const out = [];
  for (const p of ps) {
    let a = '';
    for (let f of frases(p)) {
      while (f.length > max) {
        let c = Math.max(f.lastIndexOf(', ', max), f.lastIndexOf('; ', max));
        if (c < max * 0.4) c = f.lastIndexOf(' ', max);
        if (c < 1) c = max;
        if (a) { out.push(a); a = ''; }
        out.push(f.slice(0, c + 1).trim());
        f = f.slice(c + 1).trim();
      }
      if (a && a.length + f.length > max) { out.push(a); a = f; } else a = a ? a + ' ' + f : f;
    }
    if (a) out.push(a);
  }
  return out;
}

// Só traduz o que é inglês; português (ou trecho em outra língua) é lido como está
export function ehIngles(t) {
  const ps = palavras(t);
  let en = 0, pt = 0;
  for (const p of ps) { if (PALAVRAS_EN.has(p)) en++; if (PALAVRAS_PT.has(p)) pt++; }
  if (pt > en * 1.5 && pt >= 3) return false;
  return ps.length < 25 || en / ps.length > 0.12;
}

// O tradutor não sabe que o livro é de música: "key" viraria "chave" e "horn", "chifre".
// Troca antes de traduzir; ele mantém as palavras que já chegam em português.
const SINAIS = /\b(music|musical|orchestras?|orchestral|conductors?|conducting|symphon(?:y|ies|ic)|violin(?:s|ists?)?|cell(?:o|os|ists?)|quartets?|concertos?|sonatas?|choirs?|strings|woodwinds?|rehearsals?|musicians?|composers?|composition|cadences?|melod(?:y|ies|ic)|harmon(?:y|ies|ic)|chords?|counterpoint|bass|galant|partiment[oi]|treble|minuets?|arias?|tonic|dominant)\b/gi;
const NOTA = { A: 'Lá', B: 'Si', C: 'Dó', D: 'Ré', E: 'Mi', F: 'Fá', G: 'Sol' };
const ACID = { flat: ' bemol', sharp: ' sustenido', '♭': ' bemol', '♯': ' sustenido' };
const MODO = { major: ' maior', minor: ' menor' };
const TROCAS = [
  [/\bDr\. (?=\p{Lu})/gu, 'Doctor '],
  [/\bplayer(s?)\b/gi, 'musician$1'],
  [/\bbaton(s?)\b/gi, 'batuta$1'],
  [/\b([B-G])(?:[- ]?(flat|sharp)|([♭♯]))(?:[- ](major|minor))?\b/g, (_, n, a, b, m) => NOTA[n] + ACID[a || b] + (MODO[m] || '')],
  [/\b(in|of|to|from|into|an?|the) A(?:[- ]?(flat|sharp)|([♭♯]))(?:[- ](major|minor))?\b/g, (_, p, a, b, m) => p + ' Lá' + ACID[a || b] + (MODO[m] || '')],
  [/\b([B-G])[- ](major|minor)\b/g, (_, n, m) => NOTA[n] + MODO[m]],
  [/\b(in|of|to|from|into) A[- ](major|minor)\b/g, (_, p, m) => p + ' Lá' + MODO[m]],
  [/\b(first|second|third|fourth|fifth|sixth|seventh) scale degree\b/gi, '$1 degree of the scale'],
  [/\bscale degree(s?)\b/gi, 'degree$1 of the scale'],
  [/\b(major|minor|every|each|all|other|another|home|new|same|related|different|original|distant|principal|main|tonic|relative|this|that|the) key(s?)\b(?!board| (?:to|point|figure|role|element|idea|concept|factor|question|feature|part|person|word))/gi, (_, q, s) => q + (s ? ' tonalities' : ' tonality')],
  [/\bkey (of|signature|change)\b/gi, 'tonality $1'],
  [/\b(quarter|crotchet)[- ]note(s?)\b/gi, 'semínima$2'], [/\beighth[- ]note(s?)\b/gi, 'colcheia$1'],
  [/\bsixteenth[- ]note(s?)\b/gi, 'semicolcheia$1'], [/\bhalf[- ]note(s?)\b/gi, 'mínima$1'], [/\bwhole[- ]note(s?)\b/gi, 'semibreve$1'],
  [/\bhalf[- ]step(s?)\b/gi, 'semitone$1'], [/\bwhole[- ]step(s?)\b/gi, 'whole tone$1'],
  [/\bstepwise\b/gi, 'by conjunct motion'], [/\bby step\b/gi, 'by conjunct motion'],
  [/\b(full |orchestral |musical |the |a |his |her |this |printed )score(s?)\b/gi, '$1partitura$2'],
  [/\bthorough-?bass\b/gi, 'figured bass'],
  [/\bbass clef\b/gi, 'clave de Fá'], [/\btreble clef\b/gi, 'clave de Sol'],
  [/\bdownbeat(s?)\b/gi, (_, s) => s ? 'tempos fortes' : 'tempo forte'], [/\bupbeat(s?)\b/gi, 'anacruse$1'],
  [/\b(?:bow ?strokes?|bowings?)\b/gi, 'arcada'],
  [/\bpitches\b/gi, 'notes'], [/\bstock\b/gi, 'standard'],
  [/\b(?<!royal |supreme |tennis )court(s?)\b(?! of law)/gi, 'royal court$1'],
];
const ehMusica = ps => new Set((ps.join(' ').match(SINAIS) || []).map(s => s.toLowerCase())).size >= 2;
export function vocabularioMusical(ps) {
  const l = ehMusica(ps) ? TROCAS : TROCAS.slice(0, 1);
  return ps.map(p => l.reduce((t, [de, para]) => t.replace(de, para), p));
}

// Erros que o tradutor comete sempre do mesmo jeito em texto de música, corrigidos já em português.
const FEM = { o: 'a', os: 'as', um: 'uma', do: 'da', dos: 'das', no: 'na', nos: 'nas', ao: 'à', aos: 'às', pelo: 'pela', pelos: 'pelas', num: 'numa', dois: 'duas', esse: 'essa', este: 'esta', esses: 'essas', estes: 'estas', primeiro: 'primeira', segundo: 'segunda', terceiro: 'terceira', quarto: 'quarta', último: 'última', primeiros: 'primeiras', últimos: 'últimas', cada: 'cada', outro: 'outra', outros: 'outras' };
const MASC = Object.fromEntries(Object.entries(FEM).map(([m, f]) => [f, m]));
const comoEra = (a, b) => /^\p{Lu}/u.test(a) ? b[0].toUpperCase() + b.slice(1) : b;
// "Na segunda medida" -> "No segundo compasso": troca o nome e ajusta os artigos antes dele
function nome(t, de, para, mapa) {
  const arts = Object.keys(mapa).join('|');
  return t.replace(new RegExp(`(?<!\\p{L})((?:(?:${arts}) )*)(${de})(?!\\p{L})`, 'giu'), (tudo, a, n) =>
    comoEra(tudo, a.replace(/\p{L}+/gu, x => comoEra(x, mapa[x.toLowerCase()] || x)) + (typeof para === 'function' ? para(n.toLowerCase()) : para)));
}
const GRAU = { segundo: 'segunda', terço: 'terça', terceiro: 'terça', quarto: 'quarta', quinto: 'quinta', sexto: 'sexta', sétimo: 'sétima', oitavo: 'oitava', décimo: 'décima' };
const ADJ = { maior: 'maior', menor: 'menor', perfeito: 'justa', aumentado: 'aumentada', diminuído: 'diminuta', paralelo: 'paralela' };
const S = s => s.replace(/s$/, '');
const grau = g => GRAU[S(g)] + (/s$/.test(g) ? 's' : '');
const adj = q => /^(maiores|menores)$/.test(q) ? q : ADJ[S(q)] + (/s$/.test(q) ? 's' : '');
const G = '(?:segundo|terço|terceiro|quarto|quinto|sexto|sétimo|oitavo|décimo)s?', Q = '(?:maiores|menores|maior|menor|(?:perfeito|aumentado|diminuído|paralelo)s?)';
export function corrigirMusica(originais, traduzidos) {
  if (!ehMusica(originais)) return traduzidos;
  return traduzidos.map((t, i) => {
    const en = originais[i] || '';
    if (/\b(second|third|fourth|fifth|sixth|seventh|octave|tenth)/i.test(en))
      t = nome(t, `${G}(?: (?:e|ou) ${G})? ${Q}`, n => n.split(' ').map((x, k, l) => k === l.length - 1 ? adj(x) : /^(e|ou)$/.test(x) ? x : grau(x)).join(' '), FEM);
    if (/\b(measure|bar)s?\b/i.test(en)) t = nome(nome(nome(t, 'medidas|barras', 'compassos', MASC), 'medida|barra', 'compasso', MASC), 'bar', 'compasso', {}).replace(/\bbares\b/g, 'compassos');
    if (/\bwoodwind/i.test(en)) t = nome(t, 'ventos de madeira|sopros de madeira|instrumentos de sopro de madeira', 'madeiras', FEM);
    if (/\bbrass\b/i.test(en)) t = t.replace(/(?<!\p{L})o latão/gu, 'os metais').replace(/(?<!\p{L})O latão/gu, 'Os metais').replace(/\blatão/g, 'metais');
    if (/\bhorns?\b/i.test(en)) t = nome(nome(t, 'chifres|cornos|buzinas', 'trompas', FEM), 'chifre|corno|buzina', 'trompa', FEM);
    if (/bass/i.test(en)) t = t.replace(/linha(s?) d[eo]s? (?:graves?|baixos?)/gi, 'linha$1 do baixo').replace(/(baixo|graves) figurados?/gi, 'baixo cifrado');
    if (/voice[- ]leading/i.test(en)) t = t.replace(/(liderança|condução|direção) (?:da|de|das) voz(?:es)?/gi, 'condução das vozes').replace(/vozes? (?:líder|principal)/gi, 'condução das vozes');
    if (/\bpartiment[oi]/i.test(en)) t = t.replace(/(?<!\p{L})(p)artim(?!ent[oi]s?(?!\p{L}))\p{L}+/giu, '$1artimentos');
    if (/\b(sixth|seventh|ninth|eleventh)[- ]chord/i.test(en)) t = t.replace(/(?<!\p{L})(sext|sétim|non|décim)os? (acordes?)(?!\p{L})/giu, (_, o, a) => a + ' de ' + o.toLowerCase() + 'a');
    if (/\bkeys?\b/i.test(en)) t = t.replace(/(?<!\p{L})chave(s?) (?=(remota|distante|vizinha|próxima|maior|menor|relativa|estranha|diferente)(s|es)?(?!\p{L}))/giu, 'tonalidade$1 ');
    if (/\brests?\b/i.test(en)) t = nome(nome(t, 'descansos', 'pausas', FEM), 'descanso', 'pausa', FEM);
    // o tradutor às vezes come letras dos nomes das notas
    t = t.replace(/(?<!\p{L})(Dó|Ré|Mi|Fá|Sol|Lá|Si) be\p{L}*(?= maior| menor)/gu, '$1 bemol').replace(/(?<!\p{L})(Dó|Ré|Mi|Fá|Sol|Lá|Si) su\p{L}*(?= maior| menor)/gu, '$1 sustenido');
    if (/\bplay/i.test(en)) t = t.replace(/(?<!\p{L})(jog)(a|am|ue|uem|ar|ou|aram|ando|ava|avam|ado|ada)(?!\p{L})/giu, (_, r, f) => comoEra(r, 'to' + (/^u/.test(f) ? 'qu' + f.slice(1) : 'c' + f)));
    return t;
  });
}
