// Quem escuta não precisa de "Pierre (1900a), 227": tira autor, ano, página, editora e link das referências
// e deixa o que tem conteúdo. O autor continua quando faz parte da frase ("Cafiero argues that…").
// Na dúvida, o texto fica.

const ANO = '(?:1[4-9]\\d\\d|20[0-4]\\d)[a-z]?';
const PAG = '(?:pp?\\.\\s*|f+\\.\\s*|fols?\\.\\s*)?\\d{1,4}(?:[rv]\\b)?(?:\\s*[-–—]\\s*\\d{1,4}[rv]?)?(?:\\s*f{1,2}\\.)?(?:\\s*n\\.?\\s*\\d+)?';
const PAGS = `${PAG}(?:\\s*(?:,|and|&|e)\\s*${PAG})*`;
const RE_ANO = new RegExp(`\\b${ANO}\\b`);

// Palavras que só aparecem quando alguém está dizendo alguma coisa
const DIZ = new Set(('is are was were be been being has have had do does did not which who whom whose that this these those they them he she it his her their its we our you your i my '
  + 'may might can could would should will must shall there here when where while because although though however thus therefore since if but if only also both many most some several very more less '
  + 'é são foi foram era eram ser está estão tem têm não que qual quais quem ele ela eles elas seu sua seus suas este esta esse essa isso isto porque embora quando onde também pode podem').split(' '));
// "also" e "more" cabem em "see also" e "for more details"
const NEUTRAS = new Set(('see also and in the of for from on to by with at an as or example instance especially esp ed eds edn trans transl vol vols no nos ch chap chaps chapter chapters section part fig figs figure figures table tables ex exs example examples '
  + 'pp fol fols ms mss forthcoming ibid idem id op cit loc et al etc cf passim note notes page pages quoted cited citing after above below this volume press university rev repr reprint facs edited translated more details detail further discussion information '
  + 'de di da do du des del della delle dei degli la le les il lo los las el un una une und der die das den dem im zu zur von van y e a o os as em no na nos nas para por com ver veja apud org orgs trad citado série series thesis diss dissertation phd').split(' '));
const MES = /^(?:(?:early|late|mid|\d{1,2})[\s-]+)?(?:January|February|March|April|May|June|July|August|September|October|November|December|janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/i;
const APONTA = /^(?:see|see also|cf\.?|compare|ver|veja|vide|cfr\.?|ibid\b\.?|ibidem|idem|id\.|apud|quoted (?:in|from|after)|cited (?:in|from|after)|citado em|for (?:more|further|a (?:discussion|description|detailed)))\b/i;
const VIDA = new RegExp(`^(?:(?:b|d|c|ca|fl|r|n|m)\\.|born|died|reigned|nascid|mort)|^\\D{0,12}${ANO}\\s*[-–—]\\s*(?:c\\.\\s*|ca\\.\\s*)?(?:${ANO}|\\d\\d?|\\?)?$`, 'i');

const semAspas = s => s.replace(/“[^”]*”|‘[^’]*(?:’\w[^’]*)*’(?!\w)|"[^"]*"/g, ' “T” ');
function pesar(s) {
  const ws = semAspas(s).match(/\p{L}+(?:[’']\p{L}+)?/gu) || [];
  const baixas = ws.filter(w => /^\p{Ll}/u.test(w));
  return {
    n: ws.length,
    diz: baixas.filter(w => DIZ.has(w) && !(w === 'this' && /\bin this volume/.test(s)) && !(/^(?:also|more|para|not)$/.test(w) && APONTA.test(s))).length,
    baixas: baixas.filter(w => w.length > 2 && !NEUTRAS.has(w) && !DIZ.has(w)).length,
  };
}

// O miolo de um parêntese é só referência?
function miolo(s) {
  s = s.trim();
  if (!s || VIDA.test(s)) return false;
  if (new RegExp(`^${ANO}$`).test(s)) return parseInt(s) >= 1950 || /[a-z]$/.test(s); // data antiga é história; recente é a edição citada
  const { diz, baixas } = pesar(s);
  if (diz || baixas > 2) return false;
  if (/^(?:see|cf\.|ver|veja|vide|ibid|idem|pp?\.\s*\d|figs?\.|figures?\s+\d|exs?\.\s*\d|examples?\s+\d|tables?\s+\d|ch(?:ap)?s?\.\s*\d|chapters?\s+\d|vols?\.\s*\d|figuras?\s+\d|tabelas?\s+\d)/i.test(s)) return true;
  const anos = (s.match(new RegExp(`\\b${ANO}\\b`, 'g')) || []).map(a => parseInt(a));
  if (anos.some(a => a >= 1950) && /^[\p{Lu}‘“"\d]/u.test(s) && !MES.test(s)) return true;
  return /^[\p{Lu}‘“"]/u.test(s) && !MES.test(s) && new RegExp(`(?:,|:)\\s*${PAGS}\\.?$`, 'u').test(s) && !new RegExp(`(?:,|:)\\s*${ANO}\\.?$`).test(s);
}

const ABREV = /(?:^|[\s(“‘"])(?:\p{Lu}|eds?|edn|trans|vols?|nos?|chs?|chaps?|pp?|figs?|exs?|al|cf|ca|c|ff?|fols?|Mr|Mrs|Dr|Prof|St|Sr|Jr|op|cit|esp|ibid|repr|rev|MS|n|org|Univ|b|d|fl)\.$/u;
function frases(t) {
  const r = []; let a = 0;
  for (const m of t.matchAll(/[.!?]['’”")\]]*\s+(?=[\p{Lu}‘“"(\[\d])/gu)) {
    const f = m.index + m[0].length;
    if (m[0][0] === '.' && ABREV.test(t.slice(a, m.index + 1)) && !/^\p{Lu}\p{Ll}+ \[?\(?\d{4}/u.test(t.slice(f))) continue;
    r.push(t.slice(a, f)); a = f;
  }
  if (a < t.length) r.push(t.slice(a));
  return r;
}

// Frase que é só referência. Em nota de rodapé basta um sinal; no corpo do texto ele precisa ser inconfundível.
function ehReferencia(f, nota) {
  const s = f.trim().replace(/^[\s,;.]+/, '');
  if (!s) return true;
  if (/^(?:Ibid|Idem|Op\. cit)\b/i.test(s) && pesar(s).diz === 0) return true;
  // notas que só mandam ler outro livro: "On the rule of the octave, see Christensen (1992)."
  if (nota && s.length < 420 && !/ who | which /.test(s) && /^(?:For|On|About|Regarding|Concerning|Sobre|Para|A respeito)\b[^;:]*?,?\s(?:see|cf\.|consult|ver|veja)\s+(?:also |among others |for example,? |também )?[\p{Lu}‘“"]/u.test(s)) return true;
  if (nota && /^[^.;]{0,45}\b(?:quoted|cited|reproduced|citado) (?:in|from|after|em) \p{Lu}/u.test(s) && s.length < 160) return true;
  if (/^(?:See|Ver|Veja) (?:also )?(?:Chapters?|Section|Cap[ií]tulos?|Figures?|Figuras?)\b/.test(s) && s.length < 110) return true;
  const { n, diz, baixas } = pesar(s);
  if (diz) return false;
  const obra = new RegExp(`[(\\[]\\s*(?:c\\.\\s*)?${ANO}\\s*[)\\]]\\s*[,:]\\s*${PAGS}`).test(s);
  const entrada = /^\p{Lu}[\p{L}’'-]+(?: \p{Lu}[\p{L}’'-]+)?, (?:\p{Lu}[\p{L}’'.-]*[ ,.]*){1,4}/u.test(s) && RE_ANO.test(s) && /\p{Lu}[\p{L} .&-]+: \p{Lu}|\d\s*[-–:]\s*\d|[“‘"]/u.test(s);
  if (entrada && n > 5) return true;
  if (APONTA.test(s)) return baixas <= 3 || (nota && s.length < 260);
  if (obra) return baixas <= 2;
  if (!nota || MES.test(s)) return false;
  // "Fenlon, Giaches de Wert." ou "Hall and Cooper, The Sensuous…": autor e título
  if (/^(?:\p{Lu}[\p{L}’'-]+)(?: (?:and|&|e|et|\p{Lu}[\p{L}’'-]+)){0,3}(?: et al\.)?, [\p{Lu}‘“"]/u.test(s) && baixas <= 3 && n < 25) return true;
  const sinal = RE_ANO.test(s) || new RegExp(`,\\s*${PAGS}\\.?\\s*$`).test(s) || /[‘“]/.test(s) || /\b(?:MSS?|fols?|vols?|chs?|eds?|trans|pp?)\b\.?/.test(s) || /\(forthcoming\)|in preparation/.test(s);
  return sinal && (baixas <= 2 || baixas / n < .2);
}

function miudos(t, nota) {
  // "Berton (1815a), 114" → "Berton"
  t = t.replace(new RegExp(`\\s*[(\\[]\\s*(?:c\\.\\s*)?${ANO}\\s*[)\\]]\\s*[,:]\\s*${PAGS}(?=\\s*(?:[.,;:)]|$))`, 'g'), '');
  // referência numérica: [12], [3, 5–7]
  t = t.replace(/\s*\[\d{1,3}(?:\s*[-–,;]\s*\d{1,3})*\]/g, '');
  t = t.replace(/\s*[(\[]([^()\[\]]{1,220})[)\]]/g, (m, s) => miolo(s) ? '' : m);
  // "…; see Smith, Music, 45."
  t = t.replace(/[;,]\s+((?:see|cf\.|ver)\s[^;]{3,200}?)(?=[.;]?\s*$)/gi, (m, s) => ehReferencia(s, true) ? '' : m);
  if (nota) t = t.replace(/,\s*\d{1,4}\s*[-–]\s*\d{1,4}(?=\.?\s*$)/, '');
  return t;
}

const arrumar = t => t.replace(/\s+([,.;:!?])/g, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1').replace(/[,;:]\s*\./g, '.').replace(/(?<!\.)\.\s*\.(?!\.)(?=\s|$)/g, '.').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim();
const vazio = t => !/\p{L}{2}/u.test(t) || /^(?:Figs?\.?|Figures?|Exs?\.?|Examples?|Tables?|Figura|Tabela)\s*[\d.]*[a-z]?\.?$/i.test(t);

const semLink = t => t.replace(/\b(?:https?:\/\/|www\.|doi\.org\/|doi:\s*)\S+(?:\s\S*[/=]\S*)*(?:\s(?:tem|em)(?:\.\w+)*(?=\s|$))?/gi, ' ');
// Item de bibliografia: "Gjerdingen, Robert O. Music in the Galant Style. New York: Oxford University Press, 2007."
const LIVRO = new RegExp(`^(?:\\p{Lu}[\\p{L}’'-]+(?: [\\p{L}’'-]+){0,2}, (?:\\p{Lu}|[A-Z]\\.)|[-–—_]{2,}[.,])`, 'u');
const itemDeLivro = t => LIVRO.test(t.trim()) && t.length < 700 && RE_ANO.test(t) && /: \p{Lu}[^.]*\d{4}|[“‘"][^”’"]+[”’"]|\d\s*[-–:(]\s*\d|\p{Lu}\p{L}+, \d{4}[a-z]?\.?\s*$/u.test(t) && pesar(t).diz === 0;
// Pedaço de bibliografia com vários itens colados: "Kempers, … (1929), 126–51 Kendrick, …, Oxford, 1991 …"
function bibliografia(t) {
  const itens = (t.match(new RegExp(`,\\s*${ANO}(?=[\\s.;]|$)|\\(${ANO}\\),\\s*\\d+|Grove Music Online|(?:University )?Press\\b`, 'g')) || []).length;
  if (itens < 2) return false;
  const { n, diz, baixas } = pesar(t);
  return n / itens < 32 && diz / n < .025 && baixas / n < .4;
}

function corpo(t, nota) {
  t = semLink(t);
  // nota que transcreve um trecho: fica o trecho, sai de onde ele veio
  const q = nota && /^\s*([‘“"][^”"]{60,}?[’”"])(?=[:;,.\s]|$)/.exec(t);
  if (q && (q[1].match(/\b\p{Ll}{3,}/gu) || []).length > 7) { const r = corpo(t.slice(q[0].length).replace(/^[:;,.\s]+/, ''), true); return arrumar(q[1] + (/[.!?][’”"]$/.test(q[1]) ? ' ' : '. ') + r); }
  if (itemDeLivro(t) || bibliografia(t)) return '';
  const fs = frases(t).filter(f => !ehReferencia(f, nota)).map(f => miudos(f, nota)).filter(f => /[\p{L}\d]/u.test(f));
  const r = arrumar(fs.map(f => f.trim()).join(' '));
  // de uma nota só sobrou um nome: era a referência
  if (nota && r !== arrumar(t) && !MES.test(r)) { const { n, diz, baixas } = pesar(r); if (n <= 5 && !diz && !baixas) return ''; }
  return vazio(r) && !vazio(t.trim()) ? '' : r;
}

// Onde começam as notas de rodapé: números em sequência (51, 52, 53…), cada um abrindo uma frase
function notas(t) {
  const c = [...t.matchAll(/(^\s*|[.!?:;”’")\]]\s+|\d\s+)(\d{1,4})\.?\s+(?=[\p{Lu}‘“"(\[])/gu)].map(m => ({ i: m.index + m[1].length, f: m.index + m[0].length, n: +m[2] }));
  let melhor = [];
  for (let a = 0; a < c.length; a++) {
    const s = [c[a]];
    for (let b = a + 1; b < c.length; b++) if (c[b].n === s[s.length - 1].n + 1) s.push(c[b]);
    if (s.length > melhor.length) melhor = s;
  }
  return melhor.length > 1 || (melhor[0] && melhor[0].i <= 1) ? melhor : [];
}

export function semReferencias(t, rotulo = 'Note') {
  const ns = notas(t);
  if (!ns.length) return corpo(t, false);
  const partes = [corpo(t.slice(0, ns[0].i), ns[0].i < 400)];
  ns.forEach((x, k) => {
    const cru = t.slice(x.f, ns[k + 1]?.i ?? t.length), r = corpo(cru, true);
    // sem nada tirado e sozinho, pode ser um título numerado: fica como estava
    if (r) partes.push(ns.length > 1 ? rotulo + ': ' + r : t.slice(x.i, x.f) + r);
  });
  return partes.filter(Boolean).join(' ');
}
