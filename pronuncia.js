// Prepara o texto para a voz natural: nomes estrangeiros escritos como um locutor brasileiro os diria,
// e números, séculos e abreviações por extenso.
import { trechos } from './linguas.js';

// Nomes conferidos um a um (as regras automáticas erram neles)
const NOMES = Object.fromEntries(`gjerdingen=Djérdinguen|bach=Barr|händel=Rêndel|handel=Rêndel|haydn=Ráiden|mozart=Môtsart|beethoven=Bêtôven|schubert=Chúbert|schumann=Chúman|schütz=Chits|wagner=Vágner|weber=Vêber|webern=Vêbern|brahms=Brams|mahler=Máler|strauss=Chtraus|schoenberg=Chênberg|schönberg=Chênberg|mendelssohn=Mêndelson|bruckner=Brúkner|telemann=Têleman|buxtehude=Bucsterrúde|pachelbel=Párrelbel|gluck=Gluk|hindemith=Ríndemit|schenker=Chênker|fux=Fucs|heinichen=Ráinichen|albrechtsberger=Álbrechtsbérguer|kirnberger=Quírnberguer|marpurg=Márpurk|mattheson=Máteson|riepel=Rípel|förster=Fêrster|luther=Lúter|freiburg=Fráiburk|leipzig=Láiptsig|diergarten=Dírgarten|holtmeier=Róltmáier
chopin=Chopân|debussy=Debussí|rameau=Ramô|couperin=Cuperân|lully=Lulí|ravel=Ravél|berlioz=Berliôz|bizet=Bizê|gounod=Gunô|fauré=Forê|satie=Satí|messiaen=Messiân|poulenc=Pulânc|boulanger=Bulangê|choron=Chorôn|fétis=Fetís|catel=Catél|colet=Colê|langlé=Langlê|méhul=Meúl|dourlen=Durlân|savard=Savár|bazin=Bazân|reber=Rebér|perne=Pérn|gossec=Gosséc|halévy=Alevi|dubois=Dibuá|massenet=Massenê|franck=Franc|machaut=Machô|josquin=Josquân|dufay=Difaí|binchois=Banchuá|janequin=Janecân|rousseau=Russô|diderot=Diderrô|d'alembert=Dalambér|bienaimé=Bienemê|imbimbo=Imbimbo|solfège=solféj|solfèges=solféj|maîtrise=metríz|maîtrises=metríz|traité=tretê|traités=tretê|école=ecól|écoles=ecól|étude=etíd|études=etíd|prélude=prelíd|louis=Luí|jean=Jan|jacques=Jác|pierre=Piér|françois=Françuá|henri=Anrí|charles=Charl
fenaroli=Fenaróli|durante=Durante|cimarosa=Tchimaróza|paisiello=Paiziélo|cotumacci=Cotumátchi|pergolesi=Pergolêzi|zingarelli=Tsingaréli|corelli=Coréli|vivaldi=Vivaldi|scarlatti=Scarláti|monteverdi=Montevérdi|palestrina=Palestrina|gesualdo=Djezualdo|caccini=Catchini|zarlino=Dzarlino|vicentino=Vitchentino|galilei=Galiléi|rossini=Rossini|verdi=Vérdi|puccini=Putchini|bellini=Belini|boccherini=Boquerini|geminiani=Djeminiáni|cherubini=Querubini|salieri=Saliéri|sanguinetti=Sangüinéti|carlisi=Carlízi|giulia=Djúlia|giovanni=Djiováni|giuseppe=Djuzépe|solfeggio=solfédjo|solfeggi=solfédji|partimento=partimento|partimenti=partimênti|regola=régola|regole=régole|ottava=otáva|cadenze=cadêntse|cadenza=cadêntsa|arpeggio=arpédjo|adagio=adádjo|pizzicato=pitsicáto|scherzo=squértso|crescendo=crechendo|dolce=dôltche|legato=legáto|staccato=stacáto|mezzo=médzo|concerto=concerto
kyrie=Quírie|eleison=eléison|agnus=Ânhus|dei=Déi|gloria=Glória|magnificat=Manhíficat|requiem=Réquiem|cantus=cântus|firmus=fírmus|gradus=Grádus|parnassum=Parnássum|excelsis=ekchélsis
wistreich=Uístraich|fenlon=Fênlon|byrd=Bârd|tallis=Tális|purcell=Pârcel|dowland=Dáuland|morley=Môrli|elgar=Élgar|britten=Bríten|wright=Ráit|cambridge=Quêimbridj|christensen=Crístensen|james=Djêimes|john=Djón|richard=Ríchard|george=Djórdj|joseph=Djózef|william=Uíliam|thomas=Tômas|robert=Róbert`.split(/[|\n]/).map(x => x.trim().split('=')));

const COMUNS = /^(écoles?|traités?|études?|préludes?|solfèges?|maîtrises?)$/;
const V = 'aeiouáéíóúâêôãõ';
// Do alfabeto fonético para a escrita do português
export function aportuguesar(ipa) {
  let s = ipa.normalize('NFD').replace(/\u0327/g, '\u0327').normalize('NFC').replace(/[ːˌ\-‿]/g, '').replace(/ʀ/g, 'ʁ').trim();
  const T = [['tʃ', 'tch'], ['dʒ', 'dj'], ['ts', 'ts'], ['dz', 'dz'], ['pf', 'f'], ['ɔ̃', 'ON'], ['ɑ̃', 'AN'], ['ɛ̃', 'EN'], ['œ̃', 'EN'], ['aɪ', 'AI'], ['aʊ', 'AU'], ['ɔø', 'OI'], ['ɔʏ', 'OI'], ['ɔɪ', 'OI'], ['wa', 'uA'], ['ʃ', 'ch'], ['ʒ', 'j'], ['x', 'rr'], ['χ', 'rr'], ['ç', 'ch'], ['ʁ', 'R'], ['ɾ', 'r'], ['ɲ', 'nh'], ['ʎ', 'lh'], ['ŋ', 'n'], ['ɡ', 'g'], ['j', 'I'], ['w', 'u'], ['h', 'H'],
    ['ɑ', 'a'], ['ɐ', 'a'], ['æ', 'E'], ['ɛ', 'E'], ['ɪ', 'i'], ['ɔ', 'O'], ['ʊ', 'u'], ['ʏ', 'i'], ['y', 'i'], ['ø', 'e'], ['œ', 'e'], ['ə', 'e'], ['ɜ', 'er'], ['ʌ', 'a']];
  let o = '', tonica = false;
  for (let i = 0; i < s.length;) {
    if (s[i] === 'ˈ') { tonica = true; i++; continue; }
    const t = T.find(([k]) => s.startsWith(k, i)); let x = t ? t[1] : s[i];
    i += t ? t[0].length : 1;
    if (tonica && /^u?[aeiouAEO]/.test(x)) {
      x = x.replace(/[aeiouAEO]/g, (c, k) => k === (x[0] === 'u' && x.length > 1 ? 1 : 0) ? ({ a: 'á', e: 'ê', i: 'í', o: 'ô', u: 'ú', A: x === 'AN' ? 'â' : 'á', E: x === 'EN' ? 'ê' : 'é', O: x === 'ON' ? 'ô' : 'ó' })[c] : c);
      tonica = false;
    }
    o += x;
  }
  o = o.replace(/A/g, 'a').replace(/E/g, 'e').replace(/O/g, 'o').replace(/N/g, 'n').replace(/U/g, 'u').replace(/I/g, 'i');
  const vo = `[${V}]`;
  return o.replace(/(.)\1(?=.)/g, (m, c) => /[rs]/.test(c) ? m : c)
    .replace(new RegExp(`(?<=${vo})R(?=${vo})`, 'g'), 'rr').replace(/[RH]/g, 'r')
    .replace(new RegExp(`(?<=${vo})s(?=${vo})`, 'g'), 'ss')
    .replace(/k(?=[eiêéíẽ])/g, 'qu').replace(/k(?=[aouáâóôú])/g, 'c').replace(/g(?=[eiêéí])/g, 'gu')
    .replace(/[^\p{L} ]/gu, '');
}

// ---------- Números e abreviações ----------
const U = 'zero um dois três quatro cinco seis sete oito nove dez onze doze treze catorze quinze dezesseis dezessete dezoito dezenove'.split(' ');
const D = '  vinte trinta quarenta cinquenta sessenta setenta oitenta noventa'.split(' '), C = ' cento duzentos trezentos quatrocentos quinhentos seiscentos setecentos oitocentos novecentos'.split(' ');
export function extenso(n) {
  if (n < 20) return U[n];
  if (n < 100) return D[Math.floor(n / 10)] + (n % 10 ? ' e ' + U[n % 10] : '');
  if (n === 100) return 'cem';
  if (n < 1000) return C[Math.floor(n / 100)] + (n % 100 ? ' e ' + extenso(n % 100) : '');
  if (n < 1e6) { const m = Math.floor(n / 1000), r = n % 1000; return (m === 1 ? 'mil' : extenso(m) + ' mil') + (r ? (r < 100 || r % 100 === 0 ? ' e ' : ' ') + extenso(r) : ''); }
  return String(n);
}
const ORD = ['', 'primeiro', 'segundo', 'terceiro', 'quarto', 'quinto', 'sexto', 'sétimo', 'oitavo', 'nono', 'décimo'];
const romano = r => { const v = { I: 1, V: 5, X: 10, L: 50, C: 100 }; let n = 0; for (let i = 0; i < r.length; i++) n += v[r[i]] < (v[r[i + 1]] || 0) ? -v[r[i]] : v[r[i]]; return n; };
export function normalizar(t) {
  return t
    .replace(/\bpp\.\s*(?=\d)/g, 'páginas ').replace(/\bp\.\s*(?=\d)/g, 'página ').replace(/\b[Oo]p\.\s*(?=\d)/g, 'opus ').replace(/\b(?:n[ºo°]\.?|n\.|No\.)\s*(?=\d)/g, 'número ').replace(/\bcap\.\s*(?=\d)/gi, 'capítulo ').replace(/\bvol\.\s*(?=\d|[IVX])/gi, 'volume ').replace(/\bfig\.\s*(?=\d)/gi, 'figura ')
    .replace(/\bDr\./g, 'Doutor').replace(/\bDra\./g, 'Doutora').replace(/\bSr\./g, 'Senhor').replace(/\bSra\./g, 'Senhora').replace(/\bProf\./g, 'Professor').replace(/\bed\.(?=[\s,])/g, 'editor').replace(/\bet al\./g, 'e outros').replace(/\betc\./g, 'etcétera.').replace(/\bc\.\s*(?=1\d\d\d)/g, 'cerca de ').replace(/\bs[ée]c\.\s*/gi, 'século ')
    .replace(/(\d)\s*%/g, '$1 por cento')
    // graus da escala: "V grau", "grau ii"
    .replace(/(?<!\p{L})([IViv]{1,3})(?= graus?(?!\p{L}))/gu, (_, x) => ORD[romano(x.toUpperCase())] || x)
    .replace(/(?<=graus? )([IViv]{1,3})(?!\p{L})/gu, (_, x) => extenso(romano(x.toUpperCase())))
    .replace(/(\d)s(?!\p{L})/gu, '$1')
    .replace(/(séculos? )([IVXL]+)( e | a |-|–)?([IVXL]+(?!\p{L}))?/gu, (_, a, x, m, y) => a + extenso(romano(x)) + (y ? (m === '-' || m === '–' ? ' a ' : m) + extenso(romano(y)) : m || ''))
    // reis e papas: "James IV" = quarto; do 11 em diante, "Luís XIV" = catorze
    .replace(/(\p{Lu}\p{Ll}+ )([IVX]{1,5})(?![\p{L}.])/gu, (m, a, x) => { const n = romano(x); return /^(Capítulo|Parte|Livro|Volume|Figura|Tomo|Ato) $/.test(a) || n > 10 ? a + extenso(n) : a + ORD[n]; })
    .replace(/(?<![\p{L}\d])(II|III|IV|VI{1,3}|IX|XI{0,3}|XI?[VX]I{0,3})(?![\p{L}\d])/gu, (m, x) => extenso(romano(x)))
    .replace(/(\d+)\s*[ºo°](?!\p{L})/gu, (m, n) => ORD[n] || m).replace(/(\d+)ª/g, (m, n) => ORD[n] ? ORD[n].replace(/o$/, 'a') : m)
    .replace(/(\d+)\s*[–-]\s*(\d+)/g, '$1 a $2').replace(/(\d{1,3})\.(\d{3})(?!\d)/g, '$1$2')
    .replace(/(\d+),(\d+)(?!\d)/g, (_, a, b) => extenso(+a) + ' vírgula ' + extenso(+b)).replace(/(\d+)\.(\d+)/g, (_, a, b) => extenso(+a) + ' ponto ' + extenso(+b))
    .replace(/(\d{1,6})(?:([a-z])(?!\p{L}))?/gu, (m, n, l) => extenso(+n) + (l ? ' ' + l : ''))
    .replace(/♭/g, ' bemol').replace(/♯/g, ' sustenido').replace(/\s*&\s*/g, ' e ').replace(/\[(?:…|\.\.\.)\]/g, '…')
    .replace(/\s+/g, ' ').trim();
}

const memo = new Map();
// fon(texto, língua) devolve o alfabeto fonético; só é chamada quando aparece um nome fora da lista
export async function paraFalar(texto, fon) {
  const cap = (de, r) => /^\p{Lu}/u.test(de) ? r[0].toUpperCase() + r.slice(1) : r;
  let o = '', k = 0;
  for (const t of trechos(texto, 'pt')) {
    const bruto = texto.slice(t.i, t.f); let r = bruto;
    // francês com várias palavras a voz já lê bem como está escrito
    const frase = t.l === 'fr' && t.n >= 3;
    {
      const ps = bruto.split(/([\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)?)/u);
      for (let i = 1; i < ps.length; i += 2) {
        const w = ps[i].toLowerCase().replace('’', "'");
        if (frase && COMUNS.test(w)) continue;
        if (NOMES[w] && (t.l !== 'pt' || /^\p{Lu}/u.test(ps[i]))) { ps[i] = NOMES[w]; continue; }
        if (frase || !['fr', 'it', 'de', 'la'].includes(t.l) || w.length < 3) continue;
        const ch = t.l + w;
        if (!memo.has(ch)) { try { memo.set(ch, aportuguesar(await fon(w, t.l))); } catch { memo.set(ch, ''); } }
        if (memo.get(ch)) ps[i] = cap(ps[i], memo.get(ch));
      }
      r = ps.join('');
    }
    o += texto.slice(k, t.i) + r; k = t.f;
  }
  return normalizar(o + texto.slice(k));
}
