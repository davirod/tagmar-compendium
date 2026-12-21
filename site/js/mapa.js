// Mapa do Mundo Conhecido: o mapa oficial em ladrilhos, com norte, régua de escala, medida de distâncias
// e os locais do grafo marcados onde o nome deles está escrito no mapa.
// Dados em data/mapa.json (gerado por pipeline/12_mapa.py): tamanho da imagem, pixels por km e os locais.
// O mapa oficial tem o norte para cima e uma régua de 400 km, de onde sai a escala.

const h = (tag, attrs = {}, ...filhos) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...filhos.flat().filter((f) => f !== null && f !== undefined && f !== false));
  return e;
};
const semAcento = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

let carregando;
export const dados = () => (carregando ||= fetch("data/mapa.json").then((r) => r.json()));
export async function localNoMapa(id) {
  const d = await dados();
  return d.locais.find((l) => l.id === id) || null;
}

const VENTOS = ["norte", "nordeste", "leste", "sudeste", "sul", "sudoeste", "oeste", "noroeste"];
export function distancia(d, a, b) {
  const km = Math.hypot(b.x - a.x, b.y - a.y) / d.px_por_km;
  const angulo = (Math.atan2(b.x - a.x, a.y - b.y) * 180) / Math.PI; // 0 = norte, 90 = leste
  return { km, rumo: VENTOS[Math.round(((angulo + 360) % 360) / 45) % 8] };
}
const kmTexto = (km) => (km >= 100 ? `${Math.round(km / 5) * 5} km` : `${Math.round(km)} km`);

// ---------- o visor: ladrilhos, arrastar e zoom ----------
function visor(caixa, d, { interativo = true, aoClicar = null } = {}) {
  const { largura: W, altura: H, ladrilho: T, niveis } = d.imagem;
  const camada = h("div", { class: "mapa-camada" });
  const sobre = h("div", { class: "mapa-sobre" });
  caixa.append(camada, sobre);
  let s = 0.05, ox = 0, oy = 0;
  const pecas = new Map();
  const aoDesenhar = [];
  const ESCALA_MAX = 0.9;
  const escalaMin = () => Math.min(caixa.clientWidth / W, caixa.clientHeight / H) * 0.9;

  function desenhar() {
    const lw = caixa.clientWidth, lh = caixa.clientHeight;
    if (!lw || !lh) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let z = niveis.findIndex((n) => n.l / W >= s * dpr);
    if (z < 0) z = niveis.length - 1;
    const quero = new Set();
    for (const nz of new Set([0, z])) {
      const n = niveis[nz], f = W / n.l;
      const passo = T * f * s;
      const x0 = Math.max(0, Math.floor(-ox / passo)), x1 = Math.min(Math.ceil(n.l / T) - 1, Math.floor((lw - ox) / passo));
      const y0 = Math.max(0, Math.floor(-oy / passo)), y1 = Math.min(Math.ceil(n.a / T) - 1, Math.floor((lh - oy) / passo));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const chave = `${nz}/${x}_${y}`;
          quero.add(chave);
          let p = pecas.get(chave);
          if (!p) {
            p = h("img", { src: `mapa/${chave}.webp`, alt: "", draggable: "false" });
            pecas.set(chave, p);
            camada.append(p);
          }
          p.style.cssText = `left:${ox + x * passo}px;top:${oy + y * passo}px;width:${Math.min(T, n.l - x * T) * f * s + 0.6}px;height:${Math.min(T, n.a - y * T) * f * s + 0.6}px;z-index:${nz}`;
        }
    }
    for (const [k, p] of pecas) if (!quero.has(k)) (p.remove(), pecas.delete(k));
    for (const f of aoDesenhar) f();
  }
  const naTela = (x, y) => [ox + x * s, oy + y * s];
  const noMapa = (px, py) => ({ x: (px - ox) / s, y: (py - oy) / s });
  function zoomEm(fator, px = caixa.clientWidth / 2, py = caixa.clientHeight / 2) {
    const novo = Math.min(ESCALA_MAX, Math.max(escalaMin(), s * fator));
    ox = px - ((px - ox) / s) * novo;
    oy = py - ((py - oy) / s) * novo;
    s = novo;
    desenhar();
  }
  function centrar(x, y, escala = s) {
    s = Math.min(ESCALA_MAX, Math.max(escalaMin(), escala));
    ox = caixa.clientWidth / 2 - x * s;
    oy = caixa.clientHeight / 2 - y * s;
    desenhar();
  }
  const verTudo = () => centrar(W / 2, H / 2, escalaMin());

  if (interativo) {
    const dedos = new Map();
    let moveu = 0;
    const local = (e) => {
      const r = caixa.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    caixa.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, a, .mapa-pino")) return;
      caixa.setPointerCapture(e.pointerId);
      dedos.set(e.pointerId, local(e));
      if (dedos.size === 1) moveu = 0;
    });
    caixa.addEventListener("pointermove", (e) => {
      if (!dedos.has(e.pointerId)) return;
      const antes = dedos.get(e.pointerId), agora = local(e);
      if (dedos.size === 1) {
        ox += agora[0] - antes[0];
        oy += agora[1] - antes[1];
        moveu += Math.abs(agora[0] - antes[0]) + Math.abs(agora[1] - antes[1]);
      } else if (dedos.size === 2) {
        const outro = [...dedos.entries()].find(([id]) => id !== e.pointerId)[1];
        const d0 = Math.hypot(antes[0] - outro[0], antes[1] - outro[1]) || 1, d1 = Math.hypot(agora[0] - outro[0], agora[1] - outro[1]) || 1;
        dedos.set(e.pointerId, agora);
        moveu = 99;
        return zoomEm(d1 / d0, (agora[0] + outro[0]) / 2, (agora[1] + outro[1]) / 2);
      }
      dedos.set(e.pointerId, agora);
      desenhar();
    });
    const soltar = (e) => {
      if (!dedos.has(e.pointerId)) return;
      const p = dedos.get(e.pointerId);
      dedos.delete(e.pointerId);
      if (e.type === "pointerup" && moveu < 6 && aoClicar) aoClicar(noMapa(p[0], p[1]));
    };
    caixa.addEventListener("pointerup", soltar);
    caixa.addEventListener("pointercancel", soltar);
    caixa.addEventListener("wheel", (e) => (e.preventDefault(), zoomEm(e.deltaY < 0 ? 1.3 : 1 / 1.3, ...local(e))), { passive: false });
    new ResizeObserver(() => desenhar()).observe(caixa);
  }
  return { sobre, desenhar, naTela, noMapa, zoomEm, centrar, verTudo, aoDesenhar, escala: () => s, W, H };
}

const pino = (rotulo, classe = "") => h("div", { class: `mapa-pino ${classe}` }, h("i"), rotulo ? h("span", {}, rotulo) : null);

// ---------- miniatura para a ficha de um local ----------
export async function miniatura(caixa, id) {
  const d = await dados();
  const l = d.locais.find((x) => x.id === id);
  if (!l) return false;
  const quadro = h("a", { class: "mapa-visor mapa-mini", href: `#/mapa/${encodeURIComponent(id)}`, "aria-label": `Ver ${l.nome} no mapa` });
  caixa.replaceChildren(quadro, h("p", { class: "nota" }, "Onde o nome aparece no mapa oficial do Mundo Conhecido. Toque para abrir o mapa."));
  const v = visor(quadro, d, { interativo: false });
  const marca = pino(l.nome, "escolhido");
  v.sobre.append(marca);
  v.aoDesenhar.push(() => {
    const [x, y] = v.naTela(l.x, l.y);
    marca.style.transform = `translate(${x}px, ${y}px)`;
  });
  const por = () => v.centrar(l.x, l.y, 0.11);
  new ResizeObserver(por).observe(quadro);
  por();
  return true;
}

// ---------- a aba Mapa ----------
let api = null, montando = null;
export async function montar(raiz, focoInicial) {
  if (api) return focoInicial ? api.focar(focoInicial) : undefined;
  if (montando) return montando.then(() => focoInicial && api.focar(focoInicial));
  let pronto;
  montando = new Promise((r) => (pronto = r));
  const d = await dados();
  const locais = [...d.locais].sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
  const porNome = new Map(locais.map((l) => [semAcento(l.nome), l]));
  let escolhido = null, medindo = false, pontos = [], mostrarTodos = false;

  const busca = h("input", { type: "search", list: "mapa-nomes", placeholder: `Achar um local (${locais.length} no mapa)…`, "aria-label": "Achar um local no mapa" });
  const nomes = h("datalist", { id: "mapa-nomes" }, locais.map((l) => h("option", { value: l.nome })));
  const btnMedir = h("button", { type: "button", class: "btn-secundario", "aria-pressed": "false", onclick: () => medir(!medindo) }, "Medir distância");
  const btnTodos = h("button", { type: "button", class: "btn-secundario", "aria-pressed": "false", onclick: () => ((mostrarTodos = !mostrarTodos), btnTodos.setAttribute("aria-pressed", String(mostrarTodos)), pintar()) }, "Mostrar locais");
  const info = h("p", { class: "mapa-info", "aria-live": "polite" });
  const quadro = h("div", { class: "mapa-visor", tabindex: "0", "aria-label": "Mapa do Mundo Conhecido. Arraste para mover; use os botões para aproximar." });
  const regua = h("div", { class: "mapa-regua" }, h("i"), h("span"));
  const v = visor(quadro, d, { aoClicar: clicou });
  const linha = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  linha.setAttribute("class", "mapa-linha");
  const pinos = h("div", {});
  v.sobre.append(linha, pinos);
  quadro.append(
    h("div", { class: "mapa-norte", title: "O norte fica para cima" }, h("b", {}, "N"), h("i", {}, "↑")),
    h("div", { class: "mapa-zoom" }, [
      h("button", { type: "button", "aria-label": "Aproximar", onclick: () => v.zoomEm(1.6) }, "+"),
      h("button", { type: "button", "aria-label": "Afastar", onclick: () => v.zoomEm(1 / 1.6) }, "−"),
      h("button", { type: "button", "aria-label": "Ver o mapa inteiro", title: "Ver o mapa inteiro", onclick: () => v.verTudo() }, "⤢"),
    ]),
    regua
  );

  const perto = (p, raioTela = 34) => {
    let melhor = null, dist = raioTela / v.escala();
    for (const l of locais) {
      const q = Math.hypot(l.x - p.x, l.y - p.y);
      if (q < dist) (melhor = l), (dist = q);
    }
    return melhor;
  };

  function pintar() {
    const itens = [];
    if (mostrarTodos) for (const l of locais) if (l !== escolhido) itens.push({ p: l, el: pino(null, "ponto"), local: l });
    if (escolhido) itens.push({ p: escolhido, el: pino(escolhido.nome, "escolhido") });
    pontos.forEach((p, i) => itens.push({ p, el: pino(p.nome || (i ? "B" : "A"), "medida") }));
    for (const it of itens) {
      if (it.local) (it.el.title = it.local.nome), it.el.addEventListener("click", () => (medindo ? clicou(it.local) : escolher(it.local, false)));
    }
    pinos.replaceChildren(...itens.map((i) => i.el));
    pintar.itens = itens;
    posicionar();
  }
  function posicionar() {
    for (const it of pintar.itens || []) {
      const [x, y] = v.naTela(it.p.x, it.p.y);
      it.el.style.transform = `translate(${x}px, ${y}px)`;
    }
    if (pontos.length === 2) {
      const [a, b] = pontos.map((p) => v.naTela(p.x, p.y));
      linha.innerHTML = `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`;
    } else linha.innerHTML = "";
    // régua: um comprimento redondo que caiba entre 60 e 150 px
    const pxKm = d.px_por_km * v.escala();
    const km = [5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((k) => k * pxKm >= 60) || 2000;
    regua.firstChild.style.width = `${km * pxKm}px`;
    regua.lastChild.textContent = `${km} km`;
  }
  v.aoDesenhar.push(posicionar);

  function dizer() {
    if (medindo) {
      if (pontos.length === 2) {
        const r = distancia(d, pontos[0], pontos[1]);
        const nome = (p, i) => p.nome || (i ? "ponto B" : "ponto A");
        info.replaceChildren(`De ${nome(pontos[0], 0)} até ${nome(pontos[1], 1)}: `, h("strong", {}, kmTexto(r.km)), ` em linha reta, para ${r.rumo}. Toque em outro ponto para medir de novo.`);
      } else info.replaceChildren(pontos.length ? `Saindo de ${pontos[0].nome || "ponto A"}. Agora toque no destino.` : "Toque no ponto de partida. Tocar perto de um nome usa aquele local.");
    } else if (escolhido) {
      info.replaceChildren(h("strong", {}, escolhido.nome), ` · ${escolhido.rotulo} · `, h("a", { href: `#/explorar/${encodeURIComponent(escolhido.id)}` }, "abrir o verbete"), ". O marcador fica onde o nome está escrito no mapa.");
    } else info.replaceChildren("Arraste para mover e use + e − (ou a roda do mouse, ou dois dedos) para aproximar. O norte fica para cima.");
  }

  function clicou(p) {
    if (!medindo) {
      const l = perto(p);
      if (l) escolher(l, false);
      return;
    }
    const l = p.id ? p : perto(p);
    const ponto = l ? { x: l.x, y: l.y, nome: l.nome } : { x: p.x, y: p.y };
    pontos = pontos.length >= 2 ? [ponto] : [...pontos, ponto];
    pintar();
    dizer();
  }
  function medir(ligar) {
    medindo = ligar;
    btnMedir.setAttribute("aria-pressed", String(ligar));
    btnMedir.textContent = ligar ? "Parar de medir" : "Medir distância";
    pontos = ligar && escolhido ? [{ x: escolhido.x, y: escolhido.y, nome: escolhido.nome }] : [];
    quadro.classList.toggle("medindo", ligar);
    pintar();
    dizer();
  }
  function escolher(l, centrar = true) {
    escolhido = l;
    busca.value = l.nome;
    if (centrar) v.centrar(l.x, l.y, Math.max(v.escala(), 0.22));
    history.replaceState(null, "", `#/mapa/${encodeURIComponent(l.id)}`);
    pintar();
    dizer();
  }
  const procurar = () => {
    const q = semAcento(busca.value);
    if (!q) return;
    const l = porNome.get(q) || locais.find((x) => semAcento(x.nome).startsWith(q)) || locais.find((x) => semAcento(x.nome).includes(q));
    if (l) escolher(l);
    else info.replaceChildren(`Não achei "${busca.value}" entre os nomes escritos no mapa.`);
  };
  busca.addEventListener("change", procurar);
  busca.addEventListener("keydown", (e) => e.key === "Enter" && procurar());

  raiz.replaceChildren(
    h("div", { class: "mapa-barra" }, busca, nomes, btnMedir, btnTodos),
    info,
    quadro,
    h("p", { class: "nota mapa-fonte" }, `${d.fonte} A régua do mapa (400 km) dá a escala; distâncias são em linha reta.`)
  );
  api = {
    focar(id) {
      const l = d.locais.find((x) => x.id === id);
      if (l && l !== escolhido) escolher(l);
    },
  };
  requestAnimationFrame(() => {
    v.verTudo();
    pintar();
    dizer();
    if (focoInicial) api.focar(focoInicial);
    pronto();
  });
}
