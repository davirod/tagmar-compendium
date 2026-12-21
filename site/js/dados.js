// Carrega o grafo, os livros, o índice de busca e os trechos; expõe as consultas.
import MiniSearch from "https://cdn.jsdelivr.net/npm/minisearch@7.1.0/+esm";
import { chave, termos, normalizar, OPCOES_INDICE, OPCOES_BUSCA } from "./texto.js";

const json = (caminho) =>
  fetch(caminho).then((r) => {
    if (!r.ok) throw new Error(`Falha ao carregar ${caminho} (${r.status})`);
    return r.json();
  });

export const estado = {
  livros: [],
  livroPorId: new Map(),
  tipos: {},
  entidades: [],
  porId: new Map(),
  porNome: new Map(), // chave canônica -> [entidade]
  saidas: new Map(), // id -> [{para, tipo}]
  entradas: new Map(), // id -> [{de, tipo}]
  maxPalavrasNome: 1,
};

export async function carregarBase() {
  const [livros, grafo] = await Promise.all([json("data/livros.json"), json("data/grafo.json")]);
  estado.livros = livros;
  for (const l of livros) estado.livroPorId.set(l.id, l);
  estado.tipos = grafo.tipos || {};
  estado.entidades = grafo.entidades;
  for (const e of grafo.entidades) {
    estado.porId.set(e.id, e);
    for (const nome of [e.nome, ...(e.aliases || [])]) {
      const k = chave(nome);
      if (!k) continue;
      if (!estado.porNome.has(k)) estado.porNome.set(k, []);
      if (!estado.porNome.get(k).includes(e)) estado.porNome.get(k).push(e);
      estado.maxPalavrasNome = Math.max(estado.maxPalavrasNome, k.split(" ").length);
    }
    e._busca = normalizar([e.nome, ...(e.aliases || [])].join(" | "));
  }
  for (const r of grafo.relacoes || []) {
    if (!estado.porId.has(r.de) || !estado.porId.has(r.para)) continue;
    if (!estado.saidas.has(r.de)) estado.saidas.set(r.de, []);
    if (!estado.entradas.has(r.para)) estado.entradas.set(r.para, []);
    estado.saidas.get(r.de).push(r);
    estado.entradas.get(r.para).push(r);
  }
  estado.relacoes = (grafo.relacoes || []).filter((r) => estado.porId.has(r.de) && estado.porId.has(r.para));
  return estado;
}

export const tipoInfo = (tipo) => estado.tipos[tipo] || { rotulo: tipo, cor: "#888" };
export const tituloLivro = (id) => estado.livroPorId.get(id)?.titulo || id;
export const grau = (id) => (estado.saidas.get(id)?.length || 0) + (estado.entradas.get(id)?.length || 0);

// ---------- verbetes ----------

// Verbetes citados literalmente num texto (procura n-gramas nos nomes e apelidos).
export function entidadesMencionadas(texto, limite = 6) {
  const ts = termos(texto);
  const achadas = new Map();
  for (let n = Math.min(estado.maxPalavrasNome, 5); n >= 1; n--) {
    for (let i = 0; i + n <= ts.length; i++) {
      const lista = estado.porNome.get(ts.slice(i, i + n).join(" "));
      if (!lista) continue;
      for (const e of lista) achadas.set(e.id, Math.max(achadas.get(e.id) || 0, n * 10 + Math.min(grau(e.id), 9)));
    }
  }
  // Nada bateu por nome exato: tenta nomes que começam com as palavras da pergunta ("orc" -> Orco).
  if (!achadas.size) {
    for (const t of ts.filter((t) => t.length >= 3)) {
      for (const [nome, lista] of estado.porNome) {
        if (!nome.startsWith(t) || nome.includes(" ") || nome.length > t.length + 2) continue;
        for (const e of lista) achadas.set(e.id, Math.max(achadas.get(e.id) || 0, Math.min(grau(e.id), 9)));
      }
    }
  }
  return [...achadas.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limite)
    .map(([id]) => estado.porId.get(id));
}

export function buscarEntidades(consulta, { tipo = null, limite = 12 } = {}) {
  const q = normalizar(consulta).trim();
  const ts = termos(consulta);
  const pontuadas = [];
  for (const e of estado.entidades) {
    if (tipo && e.tipo !== tipo) continue;
    let p = 0;
    if (!q) p = 1;
    else {
      const k = chave(e.nome);
      if (k === ts.join(" ")) p += 100;
      if (e._busca.includes(q)) p += 40;
      const nomeTs = new Set(termos(e._busca));
      let n = 0;
      for (const t of ts) if (nomeTs.has(t)) n++;
      p += n * 15;
      if (p === 0 && ts.length) {
        const resumo = normalizar(e.resumo || "");
        let m = 0;
        for (const t of ts) if (resumo.includes(t)) m++;
        if (m === ts.length) p += 5;
      }
    }
    if (p > 0) pontuadas.push([p + Math.min(grau(e.id), 20) / 10, e]);
  }
  pontuadas.sort((a, b) => b[0] - a[0] || a[1].nome.localeCompare(b[1].nome, "pt"));
  return pontuadas.slice(0, limite).map(([, e]) => e);
}

export function vizinhos(id) {
  const fora = (estado.saidas.get(id) || []).map((r) => ({ tipo: r.tipo, sentido: "saida", outro: estado.porId.get(r.para) }));
  const dentro = (estado.entradas.get(id) || []).map((r) => ({ tipo: r.tipo, sentido: "entrada", outro: estado.porId.get(r.de) }));
  return [...fora, ...dentro];
}

// Texto compacto de um verbete para dar de contexto ao modelo.
// Campos que só o mestre deve ver (segredos e rumores de aventuras e cenários).
export const campoReservado = (nome) => /^(segredos?|rumor(es)?)\b/i.test(nome);

export function cartaoEntidade(e, { comVizinhos = true, maxVizinhos = 40, reservados = false } = {}) {
  const linhas = [`## ${e.nome} [id: ${e.id}] (${tipoInfo(e.tipo).rotulo})`];
  if (e.aliases?.length) linhas.push(`Também chamado: ${e.aliases.join(", ")}`);
  if (e.resumo) linhas.push(e.resumo);
  for (const [k, v] of Object.entries(e.campos || {})) {
    if (!reservados && campoReservado(k)) continue;
    linhas.push(`- ${k}: ${Array.isArray(v) ? v.join(", ") : v}`);
  }
  for (const t of e.tabelas || []) {
    const linha = (l) => `| ${l.join(" | ")} |`;
    linhas.push(`\n${t.titulo || "Tabela"} (${tituloLivro(t.l)}, p. ${t.p}):`, linha(t.colunas), `|${"---|".repeat(t.colunas.length)}`, ...t.linhas.slice(0, 60).map(linha), "");
  }
  if (comVizinhos) {
    const vs = vizinhos(e.id);
    if (vs.length) {
      linhas.push("Ligações no grafo:");
      for (const v of vs.slice(0, maxVizinhos)) {
        const rel = v.tipo.replace(/_/g, " ");
        linhas.push(
          v.sentido === "saida"
            ? `- ${e.nome} —${rel}→ ${v.outro.nome} [id: ${v.outro.id}] (${tipoInfo(v.outro.tipo).rotulo})`
            : `- ${v.outro.nome} [id: ${v.outro.id}] (${tipoInfo(v.outro.tipo).rotulo}) —${rel}→ ${e.nome}`
        );
      }
      if (vs.length > maxVizinhos) linhas.push(`- … e mais ${vs.length - maxVizinhos} ligações`);
    }
  }
  if (e.fontes?.length) linhas.push(`Fontes: ${e.fontes.map((f) => `${tituloLivro(f.l)}, p. ${f.p}`).join("; ")}`);
  return linhas.join("\n");
}

// ---------- trechos dos livros ----------

let indicePromessa = null;
const trechosPorLivro = new Map(); // livro -> Promise<Map<id, trecho>>

function carregarIndice() {
  indicePromessa ??= fetch("data/indice.json")
    .then((r) => {
      if (!r.ok) throw new Error(`Falha ao carregar o índice de busca (${r.status})`);
      return r.text();
    })
    .then((txt) => MiniSearch.loadJSON(txt, OPCOES_INDICE));
  return indicePromessa;
}

function carregarTrechos(livro) {
  if (!trechosPorLivro.has(livro)) {
    trechosPorLivro.set(
      livro,
      json(`data/trechos/${livro}.json`).then((lista) => new Map(lista.map((t) => [t.id, { ...t, livro }])))
    );
  }
  return trechosPorLivro.get(livro);
}

const livroDoTrecho = (id) => id.split(":")[0];
const PESO_CANON = { oficial: 1, aventura: 0.8, informativo: 0.7, literatura: 0.6, extraoficial: 0.6 };

export async function buscarTrechos(consulta, { livro = null, limite = 6 } = {}) {
  const indice = await carregarIndice();
  let hits = indice.search(consulta, OPCOES_BUSCA);
  if (!hits.length) hits = indice.search(consulta, { ...OPCOES_BUSCA, prefix: true, fuzzy: 0.25 });
  if (livro) hits = hits.filter((h) => livroDoTrecho(h.id) === livro);
  // Livros oficiais pesam mais que aventuras, contos e material extraoficial.
  hits = hits
    .slice(0, limite * 8)
    .map((h) => ({ id: h.id, score: h.score * (PESO_CANON[estado.livroPorId.get(livroDoTrecho(h.id))?.canon] ?? 1) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, limite);
  const saida = [];
  for (const h of hits) {
    const mapa = await carregarTrechos(livroDoTrecho(h.id));
    const t = mapa.get(h.id);
    if (t) saida.push(t);
  }
  return saida;
}

export async function lerPaginas(livro, ini, fim) {
  const mapa = await carregarTrechos(livro);
  return [...mapa.values()].filter((t) => (t.p[1] ?? t.p[0]) >= ini && t.p[0] <= fim);
}

// Trechos de tabela trazem uma página só ([10]); os de texto, o intervalo ([2, 4]).
const paginasDe = (t) => (t.p.length < 2 || t.p[0] === t.p[1] ? `p. ${t.p[0]}` : `p. ${t.p[0]}–${t.p[1]}`);

export function formatarTrecho(t) {
  const pag = paginasDe(t);
  return `[${tituloLivro(t.livro)}, ${pag}${t.s ? ` — ${t.s}` : ""}] (livro: ${t.livro})\n${t.t}`;
}

export function rotuloTrecho(t) {
  const pag = paginasDe(t);
  return `${tituloLivro(t.livro)}, ${pag}${t.s ? ` · ${t.s}` : ""}`;
}
