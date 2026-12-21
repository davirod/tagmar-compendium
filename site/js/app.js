import { marked } from "https://cdn.jsdelivr.net/npm/marked@12.0.2/+esm";
import DOMPurify from "https://cdn.jsdelivr.net/npm/dompurify@3.1.6/+esm";
import {
  estado,
  carregarBase,
  buscarEntidades,
  vizinhos,
  campoReservado,
  tipoInfo,
  tituloLivro,
  grau,
  lerPaginas,
  rotuloTrecho,
} from "./dados.js";
import * as ia from "./ia.js";
import { normalizar } from "./texto.js";
import { ehNumero, porVirgulas } from "./campos.js";
import { montarFicha, blocosDeTexto, paragrafos } from "./conteudo.js";
import * as caderno from "./caderno.js";

const $ = (s, raiz = document) => raiz.querySelector(s);
const $$ = (s, raiz = document) => [...raiz.querySelectorAll(s)];
const el = (tag, attrs = {}, ...filhos) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "html") n.innerHTML = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
  }
  for (const f of filhos.flat()) if (f != null) n.append(f);
  return n;
};
const md = (texto) => DOMPurify.sanitize(marked.parse(texto, { gfm: true, breaks: false }));

// ---------- campos da ficha ----------

const celula = (v, tag = "td") => el(tag, ehNumero(v) || /^[LMP]\d+$/i.test(String(v).trim()) ? { class: "num" } : {}, v === "" || v == null ? "–" : String(v));

// "Ações Furtivas(2), Escalar(3)" vira etiquetas com o nível em destaque.
function valorComNiveis(texto) {
  const partes = porVirgulas(String(texto));
  const ms = partes.map((x) => x.match(/^(.+?)\s*\(?\s*([+-]?\d+)\s*\)?$/));
  const curtas = partes.every((x) => x.length <= 90);
  if (partes.length < 2 || !curtas || ms.filter(Boolean).length < partes.length * 0.6) return document.createTextNode(String(texto));
  return el("span", { class: "etiquetas" }, partes.map((x, i) => el("span", { class: "etiqueta" }, ms[i] ? [ms[i][1], el("b", {}, ms[i][2])] : x)));
}

function tabela({ cabecalho, linhas, classe = "" }) {
  return el("div", { class: "rolagem" }, el("table", { class: `dados ${classe}` }, [
    cabecalho ? el("thead", {}, el("tr", {}, cabecalho.map((c, i) => el("th", { scope: "col", ...(c.title ? { title: c.title } : {}), ...(i && c.num !== false ? { class: "num" } : {}) }, c.texto ?? c)))) : null,
    el("tbody", {}, linhas.map((l) => el("tr", {}, [l[0] === null ? null : el("th", { scope: "row" }, l[0] || "–"), ...l.slice(1).map((v) => (v instanceof Node ? el("td", {}, v) : celula(v)))]))),
  ]));
}

function renderSecao(s) {
  let corpo;
  if (s.tipo === "texto") corpo = el("p", {}, valorComNiveis(s.texto));
  else if (s.tipo === "lista") corpo = el("ul", {}, s.itens.map((i) => el("li", {}, i)));
  else if (s.tipo === "etiquetas") corpo = el("div", { class: "etiquetas" }, s.itens.map((i) => {
      if (typeof i === "object") return el("span", { class: "etiqueta" }, [i.texto, el("b", { class: i.sinal }, i.valor)]);
      const m = i.match(/^(.+?)\s*\(\s*([+-]?\d+)\s*\)$/);
      return el("span", { class: "etiqueta" }, m ? [m[1], el("b", {}, m[2])] : i);
    }));
  else if (s.tipo === "tabela") corpo = tabela({ linhas: s.linhas.map(([k, v]) => [k, v]), classe: "pares" });
  else if (s.tipo === "definicoes") corpo = tabela({ linhas: s.linhas.map(([k, v]) => [k, valorComNiveis(v)]), classe: "pares" });
  else if (s.tipo === "niveis") corpo = tabela({ cabecalho: [{ texto: "Nível" }, { texto: "Efeito", num: false }], linhas: s.linhas.map(([n, t]) => [n, el("span", {}, t)]), classe: "niveis" });
  else if (s.tipo === "matriz") corpo = tabela({ cabecalho: [s.linhas.some((l) => l.rotulo) ? "" : null, ...s.colunas].filter((c) => c !== null), linhas: s.linhas.map((l) => [s.linhas.some((x) => x.rotulo) ? l.rotulo : null, ...l.celulas]), classe: "matriz" });
  else if (s.tipo === "variantes") corpo = tabela({ cabecalho: ["Variante", ...s.colunas], linhas: s.linhas.map((l) => [l.rotulo, ...s.colunas.map((c) => l.celulas[c] ?? (l.nota && c === s.colunas[0] ? l.nota : ""))]) });
  return el("section", { class: `campo campo-${s.tipo}` }, el("h3", {}, s.titulo), corpo);
}

// ---------- ligações automáticas: nomes de verbetes citados no texto viram links ----------

let nomesLigaveis = null;
let verbeteAberto = "";
function mapaDeNomes() {
  if (nomesLigaveis) return nomesLigaveis;
  nomesLigaveis = new Map();
  const por = (nome, e, proprio) => {
    const k = normalizar(nome).trim();
    if (k.length < 4) return;
    const atual = nomesLigaveis.get(k);
    if (!atual || (proprio && !atual.proprio) || (proprio === atual.proprio && grau(e.id) > grau(atual.id))) nomesLigaveis.set(k, { id: e.id, proprio });
  };
  for (const e of estado.entidades) {
    por(e.nome, e, true);
    for (const a of e.aliases || []) por(a, e, false);
  }
  return nomesLigaveis;
}

// Devolve o texto como nós do DOM, com link no primeiro uso de cada verbete citado.
function rico(texto) {
  const t = String(texto ?? "");
  const mapa = mapaDeNomes();
  const palavras = [...t.matchAll(/[A-Za-zÀ-ú0-9][A-Za-zÀ-ú0-9'’-]*/g)];
  const nos = [];
  const usados = new Set();
  let cursor = 0;
  for (let i = 0; i < palavras.length; i++) {
    const ini = palavras[i].index;
    if (ini < cursor || !/[A-ZÀ-Ú]/.test(t[ini])) continue;
    for (let n = Math.min(6, palavras.length - i); n >= 1; n--) {
      const ult = palavras[i + n - 1];
      const fim = ult.index + ult[0].length;
      const alvo = mapa.get(normalizar(t.slice(ini, fim)));
      if (!alvo || alvo.id === verbeteAberto || usados.has(alvo.id)) continue;
      // "O mestre", "A guerra": artigo + palavra comum não é citação de verbete
      if (n > 1 && !palavras.slice(i + 1, i + n).some((w) => /^[A-ZÀ-Ú0-9]/.test(w[0]))) continue;
      // palavra única só liga se for o nome próprio do verbete e não estiver abrindo a frase
      if (n === 1 && (!alvo.proprio || ult[0].length < 5 || ini === 0 || /[.!?:]\s*$|^\s*$/.test(t.slice(Math.max(0, ini - 3), ini)))) continue;
      if (ini > cursor) nos.push(t.slice(cursor, ini));
      const e = estado.porId.get(alvo.id);
      nos.push(el("a", { class: "cita", href: `#/explorar/${encodeURIComponent(e.id)}`, title: `${tipoInfo(e.tipo).rotulo}: ${e.nome}` }, t.slice(ini, fim)));
      usados.add(alvo.id);
      cursor = fim;
      i += n - 1;
      break;
    }
  }
  if (cursor < t.length) nos.push(t.slice(cursor));
  return nos;
}

const valorDeFato = (f) =>
  f.numero
    ? el("dd", { class: "contador" }, [f.numero.qualificador ? el("small", {}, f.numero.qualificador + " ") : null, el("b", {}, f.numero.numero), f.numero.unidade ? el("small", {}, " " + f.numero.unidade) : null])
    : el("dd", {}, f.valor);

// Desenha um bloco conforme o tipo que o motor de conteúdo (conteudo.js) reconheceu.
function renderBloco(b) {
  const secao = (corpo, classe = b.tipo) => el("section", { class: `campo campo-${classe}` }, b.titulo ? el("h3", {}, b.titulo) : null, corpo);
  switch (b.tipo) {
    case "subtitulo":
      return el("h2", { class: "grupo" }, b.texto);
    case "fatos":
      return el("dl", { class: "fatos" }, b.itens.map((f) => el("div", {}, el("dt", {}, f.rotulo), valorDeFato(f))));
    case "paragrafos":
      if (b.itens.length === 1) {
        const v = valorComNiveis(b.itens[0]);
        return secao(el("p", {}, v.nodeType === 3 ? rico(b.itens[0]) : v));
      }
      return secao(b.itens.map((t) => el("p", {}, rico(t))));
    case "fala":
      return el("p", { class: "fala" }, "— ", rico(b.texto));
    case "lista":
      return secao(el("ul", {}, b.itens.map((i) => el("li", {}, rico(i)))));
    case "passos":
      return secao([b.antes ? el("p", { class: "nota" }, b.antes) : null, el("ol", { class: "passos" }, b.itens.map((i) => el("li", {}, rico(i))))]);
    case "aviso":
      return el("aside", { class: "aviso" }, el("h3", {}, b.titulo), b.itens.map((t) => el("p", {}, t)));
    case "solto":
      return el("details", { class: "solto" }, el("summary", {}, `Dados de tabela neste trecho (${b.itens.length} linhas, fora de ordem no PDF)`), el("p", {}, b.itens.join(" · ")));
    case "tabela-livro":
      return secao([
        tabela({ cabecalho: b.colunas.map((c) => c || ""), linhas: b.linhas.map((l) => l.map((c) => c || "\u00a0")), classe: b.linhas.some((l) => l.some((c) => c.length > 45)) ? "do-livro com-texto" : "do-livro" }),
        el("p", { class: "nota" }, `Como está no livro: ${livroComVersao(b.l)}, p. ${b.p}.${b.nota ? ` ${b.nota}` : ""}`),
      ], "livro");
    case "variantes-juntas":
      return secao(tabela({ cabecalho: ["Variante", ...b.colunas.map((c) => ({ texto: c.curto, title: c.nome }))], linhas: b.linhas.map((l) => [l.rotulo, ...l.celulas]) }), "variantes");
    default:
      return renderSecao(b);
  }
}

const renderFicha = (e, entradas, opcoes) => montarFicha(e, entradas, opcoes).blocos.map(renderBloco);

const chipEntidade = (e) =>
  el("a", { class: "chip", href: `#/explorar/${encodeURIComponent(e.id)}`, style: `--cor:${tipoInfo(e.tipo).cor}`, title: tipoInfo(e.tipo).rotulo }, el("i"), e.nome);

// ---------- navegação ----------

const ABAS = ["perguntar", "explorar", "grafo", "mapa", "rolar", "caderno", "sobre"];
let rolarPronto = false;
function rota() {
  const [, aba = "perguntar", resto = ""] = location.hash.split("/");
  const atual = ABAS.includes(aba) ? aba : "perguntar";
  for (const a of ABAS) $(`#aba-${a}`).hidden = a !== atual;
  for (const link of $$(".abas a")) {
    if (link.dataset.aba === atual) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (atual === "explorar") mostrarExplorar(decodeURIComponent(resto));
  if (atual === "grafo") mostrarGrafo();
  if (atual === "rolar" && !rolarPronto) {
    rolarPronto = true;
    import("./rolar.js").then((m) => m.montar($("#rolar"))).catch((e) => ((rolarPronto = false), $("#rolar").replaceChildren(el("p", { class: "erro" }, `Não consegui abrir o rolador: ${e.message}`))));
  }
  if (atual === "mapa") import("./mapa.js").then((m) => m.montar($("#mapa"), decodeURIComponent(resto))).catch((e) => $("#mapa").replaceChildren(el("p", { class: "erro" }, `Não consegui abrir o mapa: ${e.message}`)));
  if (atual === "caderno") mostrarCaderno();
  if (atual === "sobre") mostrarSobre();
}

// ---------- perguntar ----------

const SUGESTOES = {
  jogador: ["O que é um orco?", "Quais são as raças jogáveis de Tagmar?", "Quem é Selimom e quem o cultua?", "Como funciona a magia para um mago?"],
  mestre: [
    "Quero ambientar uma aventura em uma cidade portuária cheia de intriga política",
    "Preciso de uma região gelada e selvagem, com poucas cidades e criaturas perigosas",
    "Uma aventura de investigação envolvendo um culto proibido: onde ambientar?",
    "Descreva Marana para uma campanha: cidades, tensões e NPCs",
  ],
};
let modo = localStorage.getItem("tagmar.modo") || "jogador";
const historico = [];
let ocupado = false;

function atualizarModo() {
  for (const b of $$(".modo button")) b.setAttribute("aria-checked", String(b.dataset.modo === modo));
  $("#campo-pergunta").placeholder =
    modo === "mestre" ? "Descreva o lugar ou a aventura que você quer ambientar…" : "Pergunte sobre o mundo, as raças, os deuses, as regras…";
  const caixa = $("#sugestoes");
  caixa.replaceChildren(
    ...SUGESTOES[modo].map((s) =>
      el("button", { type: "button", class: "chip", onclick: () => (($("#campo-pergunta").value = s), enviar()) }, s)
    )
  );
}

async function enviar() {
  const campo = $("#campo-pergunta");
  const pergunta = campo.value.trim();
  if (!pergunta || ocupado) return;
  if (!ia.chaveAtual()) {
    abrirConfig();
    return;
  }
  ocupado = true;
  $("#btn-enviar").disabled = true;
  campo.value = "";
  $("#sugestoes").hidden = true;

  const passos = el("ul", { class: "passos" });
  const corpo = el("div", { class: "corpo" });
  const cartao = el("div", { class: "msg-resposta" }, passos, corpo);
  $("#conversa").append(el("div", { class: "msg-pergunta" }, pergunta), cartao);
  cartao.scrollIntoView({ behavior: "smooth", block: "nearest" });

  const aoPasso = (texto) => {
    $$("li", passos).forEach((li) => li.classList.remove("ativo"));
    passos.append(el("li", { class: "ativo" }, texto));
  };

  try {
    const r = await ia.perguntar({ pergunta, modo, historico: historico.slice(-3), aoPasso });
    passos.remove();
    corpo.innerHTML = md(r.texto);
    const textoNorm = normalizar(r.texto);
    const citadas = r.entidades.filter((e) => e && textoNorm.includes(normalizar(e.nome)));
    const rodape = el("div", { class: "rodape-resposta" });
    if (citadas.length) rodape.append(el("h4", {}, "Verbetes relacionados"), el("div", { class: "fichas" }, citadas.slice(0, 14).map(chipEntidade)));
    const livros = [...new Set(r.trechos.map((t) => t.livro))].map(livroComVersao);
    if (livros.length) rodape.append(el("p", { class: "nota" }, `Consultado em: ${livros.join(" · ")}. Modelo: ${r.modelo}.`));
    cartao.append(rodape);
    historico.push({ pergunta, resposta: r.texto });
    const salvo = caderno.guardar({ tipo: "pergunta", titulo: pergunta, corpo: r.texto, modo });
    cartao.append(el("p", { class: "nota" }, "Guardada no seu ", el("a", { href: "#/caderno" }, "Caderno"), ". ", el("button", { type: "button", class: "link", onclick: (ev) => (caderno.apagar(salvo.id), ev.target.parentElement.remove()) }, "Não guardar")));
  } catch (e) {
    $$("li", passos).forEach((li) => li.classList.remove("ativo"));
    corpo.append(el("p", { class: "erro" }, e.message || String(e)));
  } finally {
    ocupado = false;
    $("#btn-enviar").disabled = false;
  }
}

// ---------- explorar ----------

let filtroTipo = null;
let explorarPronto = false;

function prepararExplorar() {
  if (explorarPronto) return;
  explorarPronto = true;
  const contagem = {};
  for (const e of estado.entidades) contagem[e.tipo] = (contagem[e.tipo] || 0) + 1;
  const tipos = Object.keys(contagem).sort((a, b) => contagem[b] - contagem[a]);
  $("#filtros-tipo").replaceChildren(
    ...tipos.map((t) =>
      el(
        "button",
        {
          type: "button",
          class: "chip",
          style: `--cor:${tipoInfo(t).cor}`,
          "aria-pressed": "false",
          "data-tipo": t,
          onclick: (ev) => {
            filtroTipo = filtroTipo === t ? null : t;
            $$("#filtros-tipo .chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.tipo === filtroTipo)));
            listarEntidades();
            ev.currentTarget.blur();
          },
        },
        el("i"),
        `${tipoInfo(t).rotulo} ${contagem[t]}`
      )
    )
  );
  $("#busca-entidade").addEventListener("input", listarEntidades);
  listarEntidades();
}

function listarEntidades() {
  const q = $("#busca-entidade").value.trim();
  let lista;
  if (q) lista = buscarEntidades(q, { tipo: filtroTipo, limite: 200 });
  else {
    lista = estado.entidades.filter((e) => !filtroTipo || e.tipo === filtroTipo);
    lista = [...lista].sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
  }
  const total = lista.length;
  const atual = decodeURIComponent(location.hash.split("/")[2] || "");
  $("#lista-entidades").replaceChildren(
    ...lista.slice(0, 400).map((e) =>
      el("li", {}, el("a", { href: `#/explorar/${encodeURIComponent(e.id)}`, "aria-current": e.id === atual ? "true" : null }, el("span", {}, e.nome), el("small", {}, tipoInfo(e.tipo).rotulo)))
    )
  );
  $("#contagem-entidades").textContent = total > 400 ? `${total} verbetes (mostrando 400; refine a busca)` : `${total} verbetes`;
}

function mostrarExplorar(id) {
  prepararExplorar();
  const ficha = $("#ficha");
  // No celular a lista e a ficha se alternam: com um verbete aberto, só a ficha aparece.
  $(".explorar").classList.toggle("com-ficha", Boolean(id));
  ficha.scrollTop = 0;
  $$("#lista-entidades a").forEach((a) => a.toggleAttribute("aria-current", a.getAttribute("href") === `#/explorar/${encodeURIComponent(id)}`));
  const e = estado.porId.get(id);
  if (!e) {
    if (!id) return;
    ficha.replaceChildren(el("p", { class: "vazio" }, "Verbete não encontrado."));
    return;
  }
  const info = tipoInfo(e.tipo);
  const todos = Object.entries(e.campos || {});
  const campos = todos.filter(([k]) => !campoReservado(k));
  const reservados = todos.filter(([k]) => campoReservado(k));
  // Locais que têm o nome escrito no mapa oficial ganham um mapinha com o marcador.
  const noMapa = el("div", { class: "ficha-mapa" });
  import("./mapa.js").then((m) => m.miniatura(noMapa, e.id)).then((tem) => tem && noMapa.prepend(el("h2", {}, "No mapa"))).catch(() => {});
  const grupos = new Map();
  for (const v of vizinhos(e.id)) {
    const rotulo = (v.sentido === "saida" ? "" : "← ") + v.tipo.replace(/_/g, " ");
    if (!grupos.has(rotulo)) grupos.set(rotulo, []);
    grupos.get(rotulo).push(v.outro);
  }
  const trechos = el("div", {}, el("p", { class: "nota" }, "Carregando trechos dos livros…"));
  verbeteAberto = e.id;
  const ficha0 = montarFicha(e, campos);
  const partes = [
    el("a", { class: "voltar", href: "#/explorar" }, "‹ Todos os verbetes"),
    el("div", { class: "tipo", style: `color:${info.cor}` }, [info.rotulo, ...ficha0.selos.map((x) => el("span", { class: "selo" }, x))]),
    el("h1", {}, e.nome),
    e.aliases?.length ? el("p", { class: "nota" }, `Também: ${e.aliases.join(", ")}`) : null,
    el("div", { class: "resumo" }, paragrafos(e.resumo || "", 380).map((t) => el("p", {}, rico(t)))),
    ...ficha0.blocos.map(renderBloco),
    reservados.length
      ? el("details", { class: "reservado", ...(modo === "mestre" ? { open: "" } : {}) }, [
          el("summary", {}, "Só para o mestre (pode estragar surpresas)"),
          ...renderFicha(e, reservados, { agrupar: false, tabelas: [] }),
        ])
      : null,
    el(
      "p",
      {},
      el(
        "button",
        {
          type: "button",
          class: "btn-secundario",
          onclick: () => {
            location.hash = "#/perguntar";
            $("#campo-pergunta").value = modo === "mestre" ? `Quero usar ${e.nome} em uma aventura. O que os livros dizem?` : `O que é ${e.nome}?`;
            enviar();
          },
        },
        "Perguntar ao Compendium sobre isto"
      )
    ),
    noMapa,
    el("h2", {}, "Minhas notas"),
    blocoDeNotas(e),
    grupos.size ? el("h2", {}, "Ligações") : null,
    grupos.size
      ? el("ul", { class: "relacoes" }, [...grupos.entries()].map(([rel, outros]) => el("li", {}, el("span", { class: "rel" }, rel), el("span", { class: "fichas" }, outros.map(chipEntidade)))))
      : null,
    e.fontes?.length ? el("h2", {}, "Nos livros") : null,
    e.fontes?.length ? trechos : null,
  ];
  ficha.replaceChildren(...partes.filter(Boolean));
  // índice da ficha: aparece quando há pelo menos três partes com título
  const titulos = $$("h2", ficha);
  if (titulos.length >= 3)
    $(".resumo", ficha).after(
      el("nav", { class: "indice", "aria-label": "Nesta ficha" }, el("span", {}, "Nesta ficha"), titulos.map((h) => el("button", { type: "button", onclick: () => h.scrollIntoView({ behavior: "smooth", block: "start" }) }, h.textContent)))
    );
  ficha.scrollTop = 0;
  if (e.fontes?.length) carregarTrechosDaFicha(e, trechos);
}

async function carregarTrechosDaFicha(e, alvo) {
  try {
    const blocos = [];
    let reserva = null;
    const nomes = [e.nome, ...(e.aliases || [])].map(normalizar);
    for (const f of e.fontes.slice(0, 4)) {
      const ts = (await lerPaginas(f.l, f.p, f.p)).filter((t) => !/:T\d/.test(t.id)); // tabelas já aparecem na ficha
      // prefere o trecho que mais fala do verbete; créditos e licença só em último caso
      const nota = (t) => {
        const texto = normalizar(t.t);
        const cita = nomes.reduce((n, nome) => n + (nome.length >= 4 ? texto.split(nome).length - 1 : 0), 0);
        return cita - (/creditos|licenciamento|creative commons|sumario/.test(texto.slice(0, 400)) ? 100 : 0);
      };
      const melhor = [...ts].sort((x, y) => nota(y) - nota(x))[0];
      if (!melhor || blocos.includes(melhor)) continue;
      if (nota(melhor) > 0) blocos.push(melhor); // o trecho cita o verbete pelo nome
      else if (nota(melhor) > -100) reserva ??= melhor;
    }
    if (!blocos.length && reserva) blocos.push(reserva);
    if (estado.porId.get(decodeURIComponent(location.hash.split("/")[2] || ""))?.id !== e.id) return;
    alvo.replaceChildren(
      ...blocos.map((t) => el("blockquote", { class: "trecho" }, el("cite", {}, rotuloTrecho(t), versaoCurta(t.livro) ? el("span", { class: "versao", title: "Versão do livro de onde este trecho foi tirado" }, versaoCurta(t.livro)) : null), blocosDeTexto(t.t).map((b) => (b.tipo === "subtitulo" ? el("h4", {}, b.texto) : renderBloco(b))))),
      el("p", { class: "nota" }, `Fontes: ${e.fontes.map((f) => `${livroComVersao(f.l)}, p. ${f.p}`).join("; ")}`)
    );
  } catch (erro) {
    alvo.replaceChildren(el("p", { class: "nota" }, `Fontes: ${e.fontes.map((f) => `${livroComVersao(f.l)}, p. ${f.p}`).join("; ")}`));
  }
}

// ---------- caderno: perguntas guardadas e notas do usuário ----------

const dataCurta = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }) : "");

function cartaoDeNota(n, { comVerbete = false } = {}) {
  const verbete = n.verbete && estado.porId.get(n.verbete);
  const texto = el("p", { class: "nota-texto" }, n.corpo);
  const cartao = el("div", { class: "nota-cartao" }, [
    comVerbete && verbete ? el("div", {}, chipEntidade(verbete)) : null,
    texto,
    el("div", { class: "nota-acoes" }, [
      el("span", {}, dataCurta(n.atualizado_em)),
      el("button", { type: "button", class: "link", onclick: () => editarNota(n, cartao) }, "Editar"),
      el("button", { type: "button", class: "link", onclick: () => confirm("Apagar esta nota?") && caderno.apagar(n.id) }, "Apagar"),
    ]),
  ]);
  return cartao;
}

function editarNota(n, cartao) {
  const campo = el("textarea", { rows: "4", "aria-label": "Editar nota" });
  campo.value = n.corpo;
  cartao.replaceChildren(
    campo,
    el("div", { class: "nota-acoes" }, [
      el("button", { type: "button", class: "btn-secundario", onclick: () => campo.value.trim() && caderno.guardar({ id: n.id, corpo: campo.value.trim() }) }, "Salvar"),
      el("button", { type: "button", class: "link", onclick: () => cartao.replaceWith(cartaoDeNota(n, { comVerbete: !cartao.closest(".ficha") })) }, "Cancelar"),
    ])
  );
  campo.focus();
}

function formDeNota(verbete, rotulo) {
  const campo = el("textarea", { rows: "3", placeholder: rotulo, "aria-label": rotulo });
  return el(
    "form",
    {
      class: "nota-nova",
      onsubmit: (ev) => {
        ev.preventDefault();
        const corpo = campo.value.trim();
        if (!corpo) return;
        caderno.guardar({ tipo: "nota", verbete: verbete || null, corpo });
        campo.value = "";
      },
    },
    campo,
    el("button", { type: "submit", class: "btn-secundario" }, "Guardar nota")
  );
}

// Notas do usuário sobre o verbete aberto. Redesenha sozinho quando o caderno muda.
function blocoDeNotas(e) {
  const caixa = el("div", { class: "minhas-notas", "data-verbete": e.id });
  const desenhar = () => {
    const minhas = caderno.notas(e.id);
    caixa.replaceChildren(
      ...minhas.map((n) => cartaoDeNota(n)),
      formDeNota(e.id, `Anote algo sobre ${e.nome}…`),
      el("p", { class: "nota" }, caderno.usuarioAtual() ? "Suas notas ficam na sua conta." : "Suas notas ficam só neste navegador. ", caderno.usuarioAtual() ? null : el("a", { href: "#/caderno" }, caderno.configurado() ? "Entre para levá-las a outros aparelhos." : "Veja todas no Caderno."))
    );
  };
  desenhar();
  caixa.desenhar = desenhar;
  return caixa;
}

function caixaDeConta() {
  const u = caderno.usuarioAtual();
  if (!caderno.configurado())
    return el("div", { class: "conta" }, el("p", {}, "Seu caderno fica guardado neste navegador. Para não perdê-lo, exporte uma cópia de vez em quando."));
  if (u)
    return el("div", { class: "conta" }, [
      el("p", { class: "ok" }, `Você entrou como ${u.email || "usuário"}. O caderno acompanha a sua conta em qualquer aparelho.`),
      caderno.erroDeSincronia() ? el("p", { class: "erro" }, `Não consegui sincronizar agora: ${caderno.erroDeSincronia()}. O que você escrever fica guardado neste navegador.`) : null,
      el("button", { type: "button", class: "btn-secundario", onclick: () => caderno.sair() }, "Sair"),
    ]);
  const email = el("input", { type: "email", required: "", placeholder: "seu@email.com", "aria-label": "Seu e-mail", autocomplete: "email" });
  const aviso = el("p", { class: "nota" });
  const botao = el("button", { type: "submit", class: "btn-primario" }, "Enviar link de entrada");
  return el("div", { class: "conta" }, [
    el("p", {}, "Entre para guardar suas perguntas e notas na sua conta e vê-las em qualquer aparelho. Sem senha: você recebe um link por e-mail. Sem entrar, o caderno fica só neste navegador."),
    el(
      "form",
      {
        class: "conta-form",
        onsubmit: async (ev) => {
          ev.preventDefault();
          botao.disabled = true;
          aviso.textContent = "Enviando…";
          try {
            await caderno.entrarComEmail(email.value.trim());
            aviso.textContent = "Link enviado. Abra o e-mail neste aparelho e clique nele para entrar.";
          } catch (e) {
            aviso.textContent = `Não consegui enviar: ${e.message}`;
            botao.disabled = false;
          }
        },
      },
      email,
      botao
    ),
    aviso,
  ]);
}

function mostrarCaderno() {
  const perguntas = caderno.perguntas();
  const notas = caderno.notas();
  const arquivo = el("input", { type: "file", accept: "application/json,.json", hidden: "" });
  arquivo.addEventListener("change", async () => {
    const f = arquivo.files[0];
    if (!f) return;
    try {
      alert(`${caderno.importar(await f.text())} itens importados.`);
    } catch (e) {
      alert(`Não consegui ler o arquivo: ${e.message}`);
    }
  });
  const baixar = () => {
    const a = el("a", { href: URL.createObjectURL(new Blob([caderno.exportar()], { type: "application/json" })), download: `caderno-tagmar-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $("#caderno").replaceChildren(
    el("h1", {}, "Meu caderno"),
    caixaDeConta(),
    el("h2", {}, `Notas (${notas.length})`),
    formDeNota(null, "Uma nota solta: ideia de aventura, lembrete de regra…"),
    notas.length ? el("div", { class: "notas-lista" }, notas.map((n) => cartaoDeNota(n, { comVerbete: true }))) : el("p", { class: "vazio" }, "Nenhuma nota ainda. Você também pode anotar dentro de qualquer verbete, em Explorar."),
    el("h2", {}, `Perguntas guardadas (${perguntas.length})`),
    perguntas.length
      ? el("div", { class: "perguntas-lista" }, perguntas.map((q) =>
          el("details", { class: "pergunta-guardada" }, [
            el("summary", {}, el("span", { class: "pg-titulo" }, q.titulo), el("span", { class: "pg-meta" }, `${q.modo === "mestre" ? "Mestre" : "Jogador"} · ${dataCurta(q.criado_em)}`)),
            el("div", { class: "corpo", html: md(q.corpo) }),
            el("div", { class: "nota-acoes" }, [
              el("button", { type: "button", class: "link", onclick: () => ((location.hash = "#/perguntar"), ($("#campo-pergunta").value = q.titulo), $("#campo-pergunta").focus()) }, "Perguntar de novo"),
              el("button", { type: "button", class: "link", onclick: () => confirm("Apagar esta pergunta do caderno?") && caderno.apagar(q.id) }, "Apagar"),
            ]),
          ])
        ))
      : el("p", { class: "vazio" }, "As perguntas que você fizer em Perguntar aparecem aqui, com a resposta."),
    el("h2", {}, "Cópia de segurança"),
    el("p", { class: "caderno-copia" }, [
      el("button", { type: "button", class: "btn-secundario", onclick: baixar }, "Exportar caderno"),
      el("button", { type: "button", class: "btn-secundario", onclick: () => arquivo.click() }, "Importar arquivo"),
      arquivo,
    ])
  );
}

caderno.aoMudar(() => {
  if (!$("#aba-caderno").hidden) mostrarCaderno();
  $$(".minhas-notas").forEach((c) => c.desenhar?.());
});

// ---------- grafo ----------

let grafo = null;
let limiteGrafo = 400;
const ocultos = new Set();

async function mostrarGrafo() {
  const area = $("#grafo-area");
  if (grafo) {
    grafo.width(area.clientWidth).height(area.clientHeight);
    return;
  }
  $("#grafo-info").textContent = "Montando o grafo…";
  const { default: ForceGraph } = await import("https://cdn.jsdelivr.net/npm/force-graph@1.43.5/+esm");
  const tinta = getComputedStyle(document.body).getPropertyValue("--tinta").trim();
  const linha = getComputedStyle(document.body).getPropertyValue("--linha").trim();
  const dados = () => {
    const todos = estado.entidades.filter((e) => !ocultos.has(e.tipo) && grau(e.id) > 0).map((e) => ({ id: e.id, nome: e.nome, tipo: e.tipo, g: grau(e.id) }));
    const nodes = todos.sort((a, b) => b.g - a.g).slice(0, limiteGrafo);
    const ids = new Set(nodes.map((n) => n.id));
    const links = estado.relacoes.filter((r) => ids.has(r.de) && ids.has(r.para)).map((r) => ({ source: r.de, target: r.para, tipo: r.tipo }));
    $("#grafo-info").textContent = `${nodes.length} de ${todos.length} verbetes · ${links.length} ligações · clique em um nó para abrir`;
    return { nodes, links };
  };
  grafo = ForceGraph()(area)
    .width(area.clientWidth)
    .height(area.clientHeight)
    .graphData(dados())
    .nodeId("id")
    .nodeVal((n) => 1 + Math.sqrt(n.g))
    .nodeLabel((n) => `${n.nome} (${tipoInfo(n.tipo).rotulo})`)
    .nodeColor((n) => tipoInfo(n.tipo).cor)
    .linkColor(() => linha)
    .linkLabel((l) => l.tipo.replace(/_/g, " "))
    .linkDirectionalArrowLength(2.5)
    .linkDirectionalArrowRelPos(1)
    .cooldownTime(9000)
    .nodeCanvasObjectMode(() => "after")
    .nodeCanvasObject((n, ctx, escala) => {
      if (escala < 1.6 && n.g < 14) return;
      if (escala < 3.5 && n.g < 5) return;
      const tam = Math.max(10 / escala, 2.2);
      ctx.font = `${tam}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = tinta;
      ctx.fillText(n.nome, n.x, n.y + Math.sqrt(1 + Math.sqrt(n.g)) * 4 + 1);
    })
    .onNodeClick((n) => (location.hash = `#/explorar/${encodeURIComponent(n.id)}`));
  window.addEventListener("resize", () => !$("#aba-grafo").hidden && grafo.width(area.clientWidth).height(area.clientHeight));

  const contagem = {};
  for (const e of estado.entidades) contagem[e.tipo] = (contagem[e.tipo] || 0) + 1;
  const seletor = el(
    "select",
    { "aria-label": "Quantos verbetes mostrar", onchange: (ev) => ((limiteGrafo = Number(ev.currentTarget.value)), grafo.graphData(dados())) },
    [
      [400, "400 mais ligados"],
      [1200, "1.200 mais ligados"],
      [99999, "Todos (pesado)"],
    ].map(([v, r]) => el("option", { value: v }, r))
  );
  $("#grafo-legenda").replaceChildren(
    seletor,
    ...Object.keys(contagem)
      .sort((a, b) => contagem[b] - contagem[a])
      .map((t) =>
        el(
          "button",
          {
            type: "button",
            class: "chip",
            style: `--cor:${tipoInfo(t).cor}`,
            "aria-pressed": "true",
            title: "Mostrar ou ocultar este tipo",
            onclick: (ev) => {
              ocultos.has(t) ? ocultos.delete(t) : ocultos.add(t);
              ev.currentTarget.setAttribute("aria-pressed", String(!ocultos.has(t)));
              grafo.graphData(dados());
            },
          },
          el("i"),
          tipoInfo(t).rotulo
        )
      )
  );
}

// ---------- sobre ----------

// Versão do livro em poucas palavras, para acompanhar cada citação: "versão 3.02", "revisão 4" ou "PDF de 07/2026".
function versaoCurta(livro) {
  const v = estado.livroPorId.get(livro)?.versao;
  if (!v) return "";
  if (v.versao) return `versão ${v.versao}${v.revisao ? `, revisão ${v.revisao}` : ""}`;
  if (v.revisao) return `revisão ${v.revisao}`;
  return v.pdf_data ? `PDF de ${v.pdf_data.slice(5, 7)}/${v.pdf_data.slice(0, 4)}` : "";
}
const livroComVersao = (livro) => tituloLivro(livro) + (versaoCurta(livro) ? ` (${versaoCurta(livro)})` : "");

const dataBr = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
function notaDeVersoes() {
  const datas = estado.livros.map((l) => l.versao?.conferido_em).filter(Boolean).sort();
  const baixados = estado.livros.map((l) => l.versao?.baixado_em).filter(Boolean).sort();
  if (!baixados.length) return null;
  return el("p", { class: "nota" }, `Os dados vêm dos arquivos baixados do site oficial em ${dataBr(baixados[0])}${baixados.at(-1) !== baixados[0] ? ` a ${dataBr(baixados.at(-1))}` : ""}. ${datas.length ? `Última conferência com o site oficial: ${dataBr(datas.at(-1))}, sem diferenças.` : ""} A coluna "Versão usada" mostra a versão e a revisão escritas nos créditos de cada livro, quando existem, e a data em que o PDF foi gerado.`);
}

function mostrarSobre() {
  const alvo = $("#lista-livros");
  if (alvo.childElementCount) return;
  alvo.append(
    el(
      "table",
      { class: "tabela-livros" },
      el("thead", {}, el("tr", {}, el("th", {}, "Livro"), el("th", {}, "Categoria"), el("th", {}, "Versão usada"), el("th", {}, "Páginas"))),
      el(
        "tbody",
        {},
        estado.livros.map((l) =>
          el("tr", {}, el("td", {}, l.url ? el("a", { href: l.url, target: "_blank", rel: "noopener" }, l.titulo) : l.titulo), el("td", {}, l.categoria + (l.canon === "oficial" ? "" : ` (${l.canon})`)), el("td", { title: l.versao?.sha256 ? `Impressão digital do arquivo: ${l.versao.sha256}` : null }, l.versao?.rotulo || "sem versão declarada"), el("td", {}, String(l.paginas || "")))
        )
      )
    ),
    notaDeVersoes(),
    el("p", { class: "nota" }, `${estado.entidades.length} verbetes e ${estado.relacoes.length} ligações no grafo.`)
  );
}

// ---------- configuração da IA ----------

function atualizarStatus() {
  const ligado = Boolean(ia.chaveAtual());
  $("#status-ia").classList.toggle("ligado", ligado);
  $("#config-desconectado").hidden = ligado;
  $("#config-conectado").hidden = !ligado;
  $("#nota-pergunta").textContent = ligado ? "" : "Para receber respostas, conecte uma conta OpenRouter em “IA”. Explorar e Grafo funcionam sem conectar.";
}

async function abrirConfig() {
  atualizarStatus();
  $("#dlg-config").showModal();
  const sel = $("#campo-modelo");
  if (sel.options.length) return;
  try {
    const modelos = await ia.listarModelos();
    if (!ia.modeloAtual()) ia.salvarModelo(ia.modeloPadrao(modelos));
    const grupo = (rotulo, lista) => el("optgroup", { label: rotulo }, lista.map((m) => el("option", { value: m.id }, m.nome)));
    const porNome = (a, b) => a.nome.localeCompare(b.nome);
    sel.replaceChildren(
      el("option", { value: "openrouter/auto" }, "Automático (o OpenRouter escolhe; usa créditos)"),
      grupo("Grátis", modelos.filter((m) => m.gratis && m.ferramentas).sort(porNome)),
      grupo("Pagos (usam seus créditos)", modelos.filter((m) => !m.gratis && m.ferramentas).sort(porNome))
    );
    sel.value = ia.modeloAtual();
    if (!sel.value) sel.value = "openrouter/auto";
  } catch (e) {
    $("#nota-modelo").textContent = e.message;
  }
}

function prepararConfig() {
  $("#btn-config").addEventListener("click", abrirConfig);
  $("#btn-oauth").addEventListener("click", () => ia.iniciarLogin());
  $("#btn-salvar-chave").addEventListener("click", () => {
    const c = $("#campo-chave").value.trim();
    if (!c) return;
    ia.salvarChave(c);
    $("#campo-chave").value = "";
    atualizarStatus();
  });
  $("#btn-desconectar").addEventListener("click", () => (ia.esquecerChave(), atualizarStatus()));
  $("#campo-modelo").addEventListener("change", (ev) => ia.salvarModelo(ev.target.value));
}

// ---------- início ----------

async function iniciar() {
  prepararConfig();
  for (const b of $$(".modo button"))
    b.addEventListener("click", () => {
      modo = b.dataset.modo;
      localStorage.setItem("tagmar.modo", modo);
      atualizarModo();
    });
  $("#form-pergunta").addEventListener("submit", (ev) => (ev.preventDefault(), enviar()));
  $("#campo-pergunta").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey) ev.preventDefault(), enviar();
  });
  atualizarModo();

  await caderno.iniciar(); // antes do OpenRouter: a volta do link de entrada também traz ?code=
  try {
    if (await ia.concluirLogin()) {
      const modelos = await ia.listarModelos().catch(() => []);
      if (!ia.modeloAtual() && modelos.length) ia.salvarModelo(ia.modeloPadrao(modelos));
    }
  } catch (e) {
    $("#nota-pergunta").textContent = e.message;
  }
  atualizarStatus();

  try {
    await carregarBase();
  } catch (e) {
    $("main").prepend(el("p", { class: "erro coluna" }, `Não consegui carregar a base do Compendium: ${e.message}`));
    return;
  }
  window.addEventListener("hashchange", rota);
  rota();
}

iniciar();
