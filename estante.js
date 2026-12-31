// A estante da tela inicial: capa (a primeira página do PDF), título limpo e quanto já foi ouvido.

// "The Cambridge History… (Iain Fenlon, Richard Wistreich) (z-library.sk, 1lib.sk).pdf" → título e autor
export function tituloEAutor(nome) {
  let t = nome.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim(), autor = '';
  if (/ -- /.test(t)) { const p = t.split(' -- '); return { titulo: p[0].trim(), autor: /\d|press|publish/i.test(p[1]) ? '' : p[1].trim() }; }
  const site = /\s*[([][^()[\]]*(?:z-?lib|1lib|libgen|b-ok|pdfdrive|anna.?s archive)[^()[\]]*[)\]]/gi;
  if (site.test(t)) {
    t = t.replace(site, '').trim();
    const m = /^(.*\S)\s*\(([^()]+)\)$/.exec(t);
    if (m && !/\d/.test(m[2])) { autor = m[2]; t = m[1].replace(/\s*\([^()]*\)$/, ''); }
  }
  return { titulo: t || nome, autor };
}

// Página quase toda de uma cor só não serve de capa
function lisa(cv) {
  const p = document.createElement('canvas'); p.width = p.height = 24;
  const x = p.getContext('2d', { willReadFrequently: true }); x.drawImage(cv, 0, 0, 24, 24);
  const d = x.getImageData(0, 0, 24, 24).data, g = [];
  for (let i = 0; i < d.length; i += 4) g.push((d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10);
  const m = g.reduce((a, b) => a + b) / g.length;
  return g.reduce((a, b) => a + Math.abs(b - m), 0) / g.length < 1.2;
}

// abrirPdf devolve a tarefa do pdf.js; o resultado cabe em uns 50 KB
export async function fazerCapa(abrirPdf) {
  const tarefa = abrirPdf();
  tarefa.onPassword = () => tarefa.destroy();
  try {
    const pdf = await tarefa.promise, n = pdf.numPages;
    for (let p = 1; p <= Math.min(3, n); p++) {
      const pg = await pdf.getPage(p), v1 = pg.getViewport({ scale: 1 });
      // livro escaneado aberto: contracapa, lombada e capa na mesma imagem. A frente é o lado direito.
      // Slides também são deitados, mas têm texto de verdade.
      const aberto = n >= 20 && v1.width / v1.height > 1.25 && v1.width / v1.height < 1.9 && (await pg.getTextContent()).items.filter(i => i.str.trim()).length < 3;
      const v = pg.getViewport({ scale: aberto ? 700 / v1.height : 480 / Math.max(v1.width, v1.height * .6) });
      let cv = document.createElement('canvas'); cv.width = Math.round(v.width); cv.height = Math.round(v.height);
      await pg.render({ canvas: cv, viewport: v, intent: 'print' }).promise;
      if (lisa(cv)) continue;
      if (aberto) {
        const w = Math.round(Math.min(cv.width * .46, cv.height * .72)), f = document.createElement('canvas'); f.width = w; f.height = cv.height;
        f.getContext('2d').drawImage(cv, cv.width - w, 0, w, cv.height, 0, 0, w, cv.height); cv = f;
      }
      const img = cv.toDataURL('image/jpeg', .82); cv.width = cv.height = 0;
      return { img, n };
    }
    return { img: '', n };
  } finally { tarefa.destroy(); }
}

const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto) e.textContent = texto; return e; };

// Um livro na estante. Sem capa ainda, mostra uma encadernação de tecido com o título.
export function cartao(d, pos, { abrir, tirar }) {
  const { titulo, autor } = tituloEAutor(d.nome);
  const li = el('li', 'item'), b = el('button', 'livro'), capa = el('span', 'capa'), txt = el('span', 'txt');
  let h = 0; for (const c of titulo) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const pano = el('span', 'pano t' + h % 5, titulo); pano.setAttribute('aria-hidden', 'true');
  const barra = el('span', 'barra'), cheio = el('i'); barra.append(cheio); barra.hidden = true;
  const onde = el('small', 'onde', pos ? `Página ${pos.p}` : 'Ainda não ouvido');
  capa.append(pano);
  txt.append(el('span', 'ttl', titulo)); if (autor) txt.append(el('small', 'aut', autor)); txt.append(onde, barra);
  b.append(capa, txt); b.onclick = abrir;
  const x = el('button', 'tirar', '✕'); x.setAttribute('aria-label', 'Tirar da lista: ' + titulo); x.onclick = () => tirar(titulo);
  li.append(b, x);
  li.vestir = ({ img, n }) => {
    if (img) { const i = el('img'); i.alt = ''; i.onload = () => capa.replaceChildren(i); i.src = img; }
    if (n && pos) { onde.textContent = `Página ${pos.p} de ${n}`; barra.hidden = false; cheio.style.width = Math.max(2, pos.p / n * 100) + '%'; }
    else if (n) onde.textContent = `${n} ${n > 1 ? 'páginas' : 'página'}`;
  };
  return li;
}
