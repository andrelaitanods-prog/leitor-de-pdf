// Descobre a língua de cada trecho: nomes estrangeiros (para pronunciar direito) e citações (para traduzir)
const LS = ['pt', 'en', 'fr', 'it', 'de', 'es', 'la'], Q = 1 << 14, ESC = 0.023842307;
let tab = null;
export const usarTabela = b => { tab = new Int8Array(b); };

function h(s) { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; } return ((x ^ (x >>> 15)) >>> 0) % Q; }

// Nomes e termos de música que enganam o classificador
const LEXICO = {};
const por = (l, t) => { for (const w of t.trim().split(/\s+/)) LEXICO[w] = l; };
por('fr', `musique normale rameau couperin lully chopin debussy ravel berlioz bizet gounod massenet saint-saëns fauré franck choron fiocchi-choron catel cherubini-fr fétis savard bazin reber gedalge dubois colet boulanger messiaen poulenc satie dukas
 conservatoire traité traités école écoles royale maîtrise maîtrises solfège solfèges clavecin accompagnement harmonie basse chiffrée nocturne étude études prélude chanson chansons rondeau berceuse gigue courante gavotte bourrée timbre ensemble reprise
 d'alembert rousseau diderot perne langlé gossec méhul halévy gérard machaut binchois josquin dufay philidor marais charpentier boieldieu bienaimé elwart panseron isouard imbimbo-fr l'homme armé paris-fr sorbonne messe chant petit grand prix`);
por('it', `fenaroli durante cimarosa paisiello sala cotumacci leo vinci pergolesi zingarelli porpora furno insanguine tritto mattei martini corelli vivaldi scarlatti monteverdi palestrina gabrieli frescobaldi gesualdo carissimi caccini peri zarlino vicentino galilei
 rossini verdi puccini bellini donizetti clementi boccherini tartini geminiani viotti paganini busoni cherubini salieri sammartini gasparini speranza carlisi sanguinetti giulia bardi marenzio
 solfeggio solfeggi partimento partimenti regola regole ottava basso bassi continuo numerati fughe fuga-it moti moto cantabile allegro andante adagio largo presto vivace crescendo diminuendo pizzicato arco legato staccato sforzando ripieno concertino
 ritornello stretto sotto voce mezzo forte pianissimo fortissimo dolce espressivo cadenza cadenze scuola conservatorio-it gravicembalo cantus-it opera-it bel canto coda da capo dal segno tutti rubato accelerando ritardando rallentando scherzo intermezzo aria-it arioso romanesca-it follia ciaccona passacaglia`);
por('de', `bach händel haydn mozart beethoven schubert schumann brahms wagner mahler strauss bruckner mendelssohn weber hindemith schoenberg schönberg webern telemann schütz buxtehude pachelbel froberger kirnberger marpurg mattheson quantz albrechtsberger sechter riemann schenker
 koch riepel förster heinichen fux gjerdingen-de diergarten holtmeier menke luther senfl isaac walther praetorius czerny hummel moscheles kalkbrenner spohr hiller türk vogler
 hochschule musik für lied lieder kapellmeister generalbass ursatz urlinie stufen klavier gesamtausgabe leitmotiv singspiel sturm drang wohltemperierte leipzig-de freiburg nürnberg satzlehre bearbeitung schola-de basel`);
por('en', `gjerdingen byrd tallis purcell dowland morley elgar britten vaughan wistreich fenlon caustun cornysh fayrfax carver tye sheppard wright gibbons bull cambridge oxford handel-en holst walton collyweston christensen lester jeppesen galant-en swing blues`);
por('la', `kyrie eleison gloria credo sanctus benedictus agnus dei missa mass-la cantus firmus tactus mensura hexachordum gradus parnassum requiem magnificat stabat mater salve regina miserere tenebrae introitus graduale antiphonale liber usualis te deum laudamus ave-la veni creator spiritus nunc dimittis dixit dominus gaudeamus musica-la enchiriadis organum discantus et-la excelsis domini domine deus pacem nobis dona nobis filius patris`);
por('es', `victoria-es morales guerrero cabezón vihuela villancico ensalada zarzuela falla albéniz granados ortiz`);
// palavras portuguesas (ou já aportuguesadas) que não podem trocar de língua
por('pt', `maestro maestros piano pianos violino violinos viola violas cello ópera sonata sonatas fuga fugas cantata tempo acorde acordes tonalidade tônica dominante cadência baixo soprano alto tenor barítono solo solos coro orquestra ornamento música paris leipzig nápoles viena milão veneza roma londres praga berlim escola tese versão capítulo figura exemplo página livro ver veja nota notas partitura estudo regra tom modo escala mínima semínima colcheia
 de do da dos das e o a os as em no na um uma para por com que se como mais seu sua são foi ser ao à é ou entre mas já até sobre sem também dó ré mi fá sol lá si ii iii iv v vi vii viii ix x xi xii xiii xiv xv xvi xvii xviii xix xx xxi`);
// funções gramaticais: ligam trechos inteiros numa língua
const FUNC = {
  fr: new Set("le la les de du des et un une est dans que qui pour sur pas au aux avec ce cette il elle on en par plus ne se sont mais ou où comme leur ses son sa nous vous je tout toute être fait été dont ces lui si à d l qu n s c".split(' ')),
  de: new Set('der die das und ist nicht ein eine einer einem einen zu den dem des im in mit von auf für sich als auch es an wie aus bei nach nur noch wenn wird werden sind war oder aber man durch über so daß dass ich er sie wir zum zur vom'.split(' ')),
  it: new Set("il lo la i gli le di del della dei delle degli e è un una uno che non per con si nel nella da dal dalla al alla come più sono ma o se anche questo questa quello suo sua ha essere deve l d dell all nell".split(' ')),
  es: new Set('el la los las de del y en un una que es no por con para se su al lo como más pero sus o este esta son ha fue cuando muy sin sobre también'.split(' ')),
  la: new Set('et in est non ad cum quod qui quae ut sed ex per de aut vel sunt esse ab enim autem nec si hoc pro super nobis eius'.split(' ')),
  en: new Set('the of and to in a is that for it as was with be by on not he his but at are this have from or had an they which one you were all her she there would their we him been has when who will no more if out so up said what its about than into them can only other time'.split(' ')),
  pt: new Set('de do da dos das e o a os as em no na nos nas um uma para por com que se como mais seu sua são foi ser ao à é ou entre mas não isso este esta'.split(' ')),
};

const memo = new Map();
// log-probabilidade de a palavra ser de cada língua
function notas(w) {
  let r = memo.get(w);
  if (r) return r;
  const t = '^' + w + '$', vis = new Set([h('=' + w)]);
  for (const n of [2, 3, 4]) for (let i = 0; i + n <= t.length; i++) vis.add(h(t.slice(i, i + n)));
  const z = [0, 0, 0, 0, 0, 0];
  if (tab) for (const k of vis) for (let l = 0; l < 6; l++) z[l] += tab[k * 6 + l] * ESC;
  const m = Math.max(...z), s = Math.log(z.reduce((a, x) => a + Math.exp(x - m), 0)) + m;
  r = z.map(x => Math.max(-7, x - s)); r.push(-6);
  for (let l = 0; l < 7; l++) if (FUNC[LS[l]]?.has(w)) r[l] = Math.max(r[l], -1.2);
  const lx = LEXICO[w];
  // palavra portuguesa que também existe em outra língua ("de", "piano") não quebra um trecho estrangeiro
  if (lx) r = LS.map((l, k) => l === lx ? 0 : lx === 'pt' ? Math.max(-3.5, FUNC[l].has(w) ? -0.7 : r[k]) : -8);
  if (memo.size > 20000) memo.clear();
  memo.set(w, r);
  return r;
}

const PAL = /[\p{L}\p{M}]+/gu;
// Caminho mais provável de línguas, palavra por palavra (Viterbi). principal = língua do texto
export function linguasPorPalavra(texto, principal, citacao) {
  const ps = [...texto.matchAll(PAL)].map(m => ({ w: m[0], i: m.index, f: m.index + m[0].length }));
  if (!ps.length) return [];
  const B = LS.indexOf(principal), volta = [];
  let ant = LS.map((_, l) => l === B ? 0 : -3), proib = principal === 'pt' ? -1 : 0;
  ps.forEach((p, k) => {
    const w = p.w.toLowerCase(), n = notas(w), maiuscula = p.w !== w;
    const meio = k ? texto.slice(ps[k - 1].f, p.i) : ' ';
    const troca = /[.;:“”"«»()\[\]]/.test(meio) ? 1.6 : 2.6, v = [], cur = LS.map((_, l) => {
      let mb = -1e9, mi = 0;
      for (let a = 0; a < 7; a++) { const c = ant[a] - (a === l ? 0 : troca + (l !== B && a !== B ? 1.5 : 0)); if (c > mb) { mb = c; mi = a; } }
      v.push(mi);
      // fora de um trecho estrangeiro, palavra minúscula quase sempre é da língua do texto
      return mb + n[l] + (l === B ? (LEXICO[w] ? 0 : citacao ? 0.3 : maiuscula ? 1.2 : 2.2) : l === proib ? -4 : 0) + (p.w.length === 1 && l !== B ? -0.5 : 0);
    });
    volta.push(v); ant = cur;
  });
  let l = ant.indexOf(Math.max(...ant));
  for (let k = ps.length - 1; k >= 0; k--) { ps[k].l = LS[l]; l = volta[k][l]; }
  return ps;
}

// Junta palavras vizinhas da mesma língua: [{ l, i, f, n }]
export function trechos(texto, principal, citacao) {
  const out = [];
  for (const p of linguasPorPalavra(texto, principal, citacao)) {
    const u = out.at(-1);
    if (u && u.l === p.l) { u.f = p.f; u.n++; u.ps.push(p.w.toLowerCase()); } else out.push({ l: p.l, i: p.i, f: p.f, n: 1, ps: [p.w.toLowerCase()] });
  }
  return out;
}

// Língua principal de um texto, pelas palavras gramaticais
export function linguaDoTexto(texto) {
  const ps = (texto.toLowerCase().match(PAL) || []).slice(0, 600), c = {};
  for (const p of ps) for (const l of LS) if (FUNC[l].has(p)) c[l] = (c[l] || 0) + 1;
  const r = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
  return r && r[1] >= Math.max(3, ps.length * 0.18) ? r[0] : null;
}

export const TRADUZIVEIS = new Set(['fr', 'de', 'it', 'es']);
// Citações e frases inteiras em outra língua dentro do texto. Títulos de obras e nomes ficam como estão.
export function citacoes(texto, principal) {
  const out = [], ps = linguasPorPalavra(texto, principal, true), B = LS.indexOf(principal);
  for (let k = 0; k < ps.length; k++) {
    const l = ps[k].l;
    if (l === principal || !(TRADUZIVEIS.has(l) || (l === 'en' && principal === 'pt'))) continue;
    let a = k, b = k; const L = LS.indexOf(l);
    for (;;) {
      while (b + 1 < ps.length && ps[b + 1].l === l) b++;
      // um parêntese ou um nome no meio não divide a citação: "Fenaroli (Naples, 1795) comme l'exposé"
      let j = b + 2; while (j <= b + 4 && ps[j]?.l !== l) j++;
      if (j > b + 4 || ![1, 2, 3].every(d => ps[j + d]?.l === l) || /[.!?”"»;]\s/.test(texto.slice(ps[b].f, ps[j].i)) || ps.slice(b + 1, j).some(p => FUNC[LS[B]].has(p.w.toLowerCase()) && !FUNC[l].has(p.w.toLowerCase()))) break;
      b = j;
    }
    // as pontas costumam ter palavras curtas que existem nas duas línguas ("a", "la", "me")
    const cabe = p => { const w = p.w.toLowerCase(), n = notas(w); return FUNC[l].has(w) && w.length < 5 || (n[L] > n[B] + 0.5 && n[L] > -2.5); };
    const limite = s => /[.!?:“”"«»;]|\s[‘(]/.test(s);
    while (a > 0 && !limite(texto.slice(ps[a - 1].f, ps[a].i)) && cabe(ps[a - 1])) a--;
    while (b + 1 < ps.length && !limite(texto.slice(ps[b].f, ps[b + 1].i)) && cabe(ps[b + 1])) b++;
    k = b;
    const n = b - a + 1, t = ps.slice(a, b + 1).map(p => p.w.toLowerCase());
    let i = ps[a].i, f = ps[b].f;
    const trecho = texto.slice(i, f), antes = texto.slice(Math.max(0, i - 40), i), depois = texto.slice(f, f + 45);
    const func = t.filter(w => FUNC[l].has(w)).length;
    if (n < 7 || func < 2 || func / n < 0.2 || /[a-z][’']s\s/.test(trecho)) continue;
    // referência bibliográfica: "Autor. 1803. Título. Paris: Editora", "Autor, Título, 24" ou "Título (1803)"
    const corrido = n >= 14 && func / n > 0.3; // prosa de verdade, mesmo com um ano entre parênteses
    if (!corrido && (/\b(1[4-9]|20)\d\d[a-z]?\s*[.,:)\]]\s*[“"'‘«]?$/.test(antes) || /\bed\.|\bpp?\.\s*\d|See also|\b(1[4-9]|20)\d\d[a-z]?[.,)]/.test(trecho))) continue;
    const frase = /[.!?;][”"'’»)]*$|[;!?]/.test(texto.slice(i, f + 2)) || n > 24;
    if (!frase && (/^(trait|méthode|école|annonce|cours|principes|la musi|le musi|l[’']art|il libro|libro|storia|dictionnaire|regol)/i.test(trecho) || /^[”"'’»]?[\s,.]*[([]?(?:[^.;]{0,35}[\s,(])?(1[4-9]|20)\d\d/.test(depois) || /^[”"'’»]*,\s*(\d+|\p{Lu})/u.test(depois))) continue;
    if ((trecho.match(/(?<!\p{L})\p{Lu}\p{Ll}{3,}/gu) || []).length / n > 0.35) continue;
    while (f < texto.length && /[.!?…]/.test(texto[f])) f++;
    out.push({ l, i, f });
  }
  return out;
}
