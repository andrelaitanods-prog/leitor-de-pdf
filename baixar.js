// Baixa arquivos grandes em pedaços de 2 MB guardados no aparelho.
// Se a internet cair ou o app fechar, continua de onde parou. Usado pela voz e pelo tradutor.
self.baixarGrande = async function (url, total, aviso) {
  const PED = 2 * 1024 * 1024, n = Math.ceil(total / PED), partes = new Array(n);
  let cache = null;
  try { cache = await caches.open('vozes-v1'); } catch {} // aba privada: baixa sem guardar
  const guardado = cache && await caches.match(url).catch(() => null); // versões antigas guardavam inteiro
  if (guardado) { const b = await guardado.arrayBuffer(); if (b.byteLength === total) return b; }
  const espera = ms => new Promise(r => setTimeout(r, ms));
  let feitos = 0, prox = 0, inteiro = null, final = null;
  const contar = () => { feitos++; aviso && aviso(feitos / n); };

  async function receberTudo(r) {
    const tudo = new Uint8Array(total), l = r.body.getReader(); let n2 = 0;
    for (;;) {
      const { done, value } = await l.read();
      if (done) break;
      if (n2 + value.length > total) throw new Error('arquivo maior que o esperado');
      tudo.set(value, n2); n2 += value.length;
      aviso && aviso(n2 / total);
    }
    if (n2 !== total) throw new Error('arquivo incompleto');
    if (cache) await cache.put(url, new Response(tudo.slice().buffer)).catch(() => {});
    inteiro = tudo.buffer;
  }

  async function pedaco(i) {
    const chave = `${url}?parte=${i}`, ini = i * PED, tam = Math.min(PED, total - ini);
    if (cache) {
      const g = await cache.match(chave).catch(() => null);
      if (g) { const b = await g.arrayBuffer(); if (b.byteLength === tam) { partes[i] = b; return contar(); } }
    }
    for (let k = 0; ; k++) {
      try {
        const parar = new AbortController(), relogio = setTimeout(() => parar.abort(), 90000);
        const pedir = u => fetch(u, { headers: { Range: `bytes=${ini}-${ini + tam - 1}` }, signal: parar.signal });
        let r = await pedir(final || url);
        // O Safari perde o "só este pedaço" quando o servidor redireciona: pede de novo, direto no endereço final
        if (r.status === 200 && r.redirected && !final) { final = r.url; r.body?.cancel().catch(() => {}); r = await pedir(final); }
        if (r.status === 200) { // servidor que só manda o arquivo todo
          clearTimeout(relogio);
          await receberTudo(r); return;
        }
        if (r.status !== 206) { final = null; throw new Error('resposta ' + r.status); } // o endereço final vence depois de um tempo
        const b = await r.arrayBuffer();
        clearTimeout(relogio);
        if (b.byteLength !== tam) throw new Error('pedaço incompleto');
        partes[i] = b;
        if (cache) await cache.put(chave, new Response(b.slice(0))).catch(() => {});
        return contar();
      } catch (e) {
        if (k >= 6) throw new Error(`o download parou em ${Math.round(feitos / n * 100)}% (${e.message}). Aperte ▶ para continuar de onde parou.`);
        await espera(Math.min(15000, 1000 * 2 ** k));
      }
    }
  }
  const fila = async () => { while (prox < n && !inteiro) await pedaco(prox++); };
  await pedaco(prox++); // o primeiro sozinho descobre como o servidor responde
  if (!inteiro) await Promise.all([fila(), fila(), fila()]);
  if (inteiro) return inteiro;
  const out = new Uint8Array(total);
  partes.forEach((b, i) => out.set(new Uint8Array(b), i * PED));
  return out.buffer;
};
