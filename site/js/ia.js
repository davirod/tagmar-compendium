// Conexão com o OpenRouter (login PKCE ou chave colada) e o agente que consulta o grafo.
import {
  estado,
  entidadesMencionadas,
  buscarEntidades,
  buscarTrechos,
  lerPaginas,
  cartaoEntidade,
  formatarTrecho,
  tipoInfo,
} from "./dados.js";

const API = "https://openrouter.ai/api/v1";
const K_CHAVE = "tagmar.openrouter.chave";
const K_MODELO = "tagmar.openrouter.modelo";
const K_PKCE = "tagmar.openrouter.pkce";
const MAX_RODADAS = 6;

// ---------- credenciais ----------

export const chaveAtual = () => localStorage.getItem(K_CHAVE) || "";
export const salvarChave = (c) => localStorage.setItem(K_CHAVE, c.trim());
export const esquecerChave = () => localStorage.removeItem(K_CHAVE);
export const modeloAtual = () => localStorage.getItem(K_MODELO) || "";
export const salvarModelo = (m) => localStorage.setItem(K_MODELO, m);

const b64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function iniciarLogin() {
  const verificador = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const desafio = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verificador)));
  sessionStorage.setItem(K_PKCE, verificador);
  const retorno = location.origin + location.pathname;
  location.href =
    `https://openrouter.ai/auth?callback_url=${encodeURIComponent(retorno)}` +
    `&code_challenge=${desafio}&code_challenge_method=S256`;
}

// Se a página voltou do OpenRouter com ?code=, troca o código pela chave do usuário.
export async function concluirLogin() {
  const params = new URLSearchParams(location.search);
  const codigo = params.get("code");
  if (!codigo) return false;
  const verificador = sessionStorage.getItem(K_PKCE);
  history.replaceState(null, "", location.pathname + location.hash);
  if (!verificador) return false;
  sessionStorage.removeItem(K_PKCE);
  const r = await fetch(`${API}/auth/keys`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: codigo, code_verifier: verificador, code_challenge_method: "S256" }),
  });
  if (!r.ok) throw new Error(`O OpenRouter recusou o login (${r.status}).`);
  const { key } = await r.json();
  if (!key) throw new Error("O OpenRouter não devolveu uma chave.");
  salvarChave(key);
  return true;
}

// ---------- modelos ----------

const ROTEADOR_GRATIS = "openrouter/free";

let modelosCache = null;
export async function listarModelos() {
  if (modelosCache) return modelosCache;
  const r = await fetch(`${API}/models`);
  if (!r.ok) throw new Error(`Não consegui listar os modelos (${r.status}).`);
  const { data } = await r.json();
  modelosCache = data
    .filter((m) => (m.architecture?.output_modalities || ["text"]).includes("text"))
    .map((m) => ({
      id: m.id,
      nome: m.name || m.id,
      gratis: Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0,
      ferramentas: (m.supported_parameters || []).includes("tools"),
      contexto: m.context_length || 0,
    }))
    .filter((m) => m.contexto >= 16000);
  return modelosCache;
}

export function modeloPadrao(modelos) {
  if (modelos.some((m) => m.id === ROTEADOR_GRATIS)) return ROTEADOR_GRATIS;
  const gratis = modelos.filter((m) => m.gratis && m.ferramentas && !/^~|toolcall/i.test(m.id)).sort((a, b) => b.contexto - a.contexto);
  return gratis[0]?.id || "openrouter/auto";
}

// ---------- chamada ----------

async function conversar({ modelo, mensagens, ferramentas, sinal }) {
  const corpo = { model: modelo, messages: mensagens, temperature: 0.3 };
  if (ferramentas) corpo.tools = ferramentas;
  const r = await fetch(`${API}/chat/completions`, {
    method: "POST",
    signal: sinal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${chaveAtual()}`,
      "HTTP-Referer": location.origin + location.pathname,
      "X-Title": "Compendium de Tagmar",
    },
    body: JSON.stringify(corpo),
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok || dados.error) {
    const erro = new Error(traduzirErro(r.status, dados.error));
    erro.status = r.status;
    erro.bruto = `${dados.error?.message || ""} ${dados.error?.metadata?.raw || ""}`;
    throw erro;
  }
  const msg = dados.choices?.[0]?.message;
  if (!msg) throw new Error("O modelo não devolveu resposta. Tente de novo ou troque de modelo.");
  return msg;
}

function traduzirErro(status, erro) {
  const detalhe = erro?.metadata?.raw || erro?.message || "";
  if (status === 401) return "Chave do OpenRouter inválida ou expirada. Reconecte em “IA”.";
  if (status === 402) return "Sua conta OpenRouter está sem créditos para este modelo. Escolha um modelo grátis em “IA”.";
  if (status === 429) return "Limite de uso do modelo atingido. Espere um pouco ou troque de modelo em “IA”.";
  if (status === 404) return `Este modelo não está disponível agora. Troque de modelo em “IA”. ${detalhe}`;
  return `Erro do OpenRouter (${status}). ${detalhe}`.trim();
}

// ---------- ferramentas do agente ----------

const FERRAMENTAS = [
  {
    type: "function",
    function: {
      name: "buscar_verbetes",
      description:
        "Procura verbetes do grafo de Tagmar pelo nome ou assunto (raças, criaturas, reinos, cidades, regiões, deuses, magias, itens, personagens, organizações, regras). Devolve nome, id, tipo e resumo.",
      parameters: {
        type: "object",
        properties: {
          consulta: { type: "string", description: "Nome ou palavras-chave. Vazio lista os mais conectados do tipo." },
          tipo: { type: "string", description: "Opcional: restringe a um tipo de verbete.", enum: [] },
        },
        required: ["consulta"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "abrir_verbete",
      description:
        "Abre um verbete pelo id: resumo, campos estruturados e TODAS as ligações no grafo (onde fica, quem habita, vizinhos, governantes, deuses cultuados etc.). Use para percorrer o grafo.",
      parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    },
  },
  {
    type: "function",
    function: {
      name: "buscar_trechos",
      description:
        "Busca por palavras-chave no texto integral dos livros oficiais de Tagmar. Devolve trechos com livro e página. Use para detalhes, regras, números e para confirmar o que o grafo resume.",
      parameters: {
        type: "object",
        properties: {
          consulta: { type: "string", description: "Palavras-chave em português, como apareceriam no livro." },
          livro: { type: "string", description: "Opcional: id de um livro para restringir a busca." },
        },
        required: ["consulta"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ler_paginas",
      description: "Lê páginas seguidas de um livro (no máximo 4 por vez), para continuar um trecho que foi cortado.",
      parameters: {
        type: "object",
        properties: {
          livro: { type: "string", description: "id do livro" },
          pagina_inicial: { type: "integer" },
          pagina_final: { type: "integer" },
        },
        required: ["livro", "pagina_inicial"],
      },
    },
  },
];

function ferramentasComTipos() {
  const copia = structuredClone(FERRAMENTAS);
  copia[0].function.parameters.properties.tipo.enum = Object.keys(estado.tipos);
  return copia;
}

async function executar(nome, args, uso) {
  if (nome === "buscar_verbetes") {
    const achados = buscarEntidades(args.consulta || "", { tipo: args.tipo || null, limite: 12 });
    if (!achados.length) return "Nenhum verbete encontrado. Tente outro nome ou use buscar_trechos.";
    return achados
      .map((e) => `- ${e.nome} [id: ${e.id}] (${tipoInfo(e.tipo).rotulo}): ${(e.resumo || "").slice(0, 220)}`)
      .join("\n");
  }
  if (nome === "abrir_verbete") {
    const e = estado.porId.get(args.id) || buscarEntidades(args.id || "", { limite: 1 })[0];
    if (!e) return "Verbete não encontrado.";
    uso.entidades.add(e.id);
    return cartaoEntidade(e, { maxVizinhos: 80, reservados: modoAtual === "mestre" });
  }
  if (nome === "buscar_trechos") {
    const ts = await buscarTrechos(args.consulta || "", { livro: args.livro || null, limite: 6 });
    if (!ts.length) return "Nenhum trecho encontrado para essa busca.";
    ts.forEach((t) => uso.trechos.set(t.id, t));
    return ts.map(formatarTrecho).join("\n\n---\n\n");
  }
  if (nome === "ler_paginas") {
    const ini = Number(args.pagina_inicial) || 1;
    const fim = Math.min(Number(args.pagina_final) || ini, ini + 3);
    const ts = await lerPaginas(args.livro, ini, fim);
    if (!ts.length) return "Não há texto nessas páginas (confira o id do livro).";
    ts.forEach((t) => uso.trechos.set(t.id, t));
    return ts.map(formatarTrecho).join("\n\n---\n\n");
  }
  return `Ferramenta desconhecida: ${nome}`;
}

const descreverPasso = (nome, args) =>
  ({
    buscar_verbetes: `Procurando verbetes: “${args.consulta || args.tipo || ""}”`,
    abrir_verbete: `Abrindo verbete: ${estado.porId.get(args.id)?.nome || args.id}`,
    buscar_trechos: `Buscando nos livros: “${args.consulta || ""}”`,
    ler_paginas: `Lendo ${estado.livroPorId.get(args.livro)?.titulo || args.livro}, p. ${args.pagina_inicial}`,
  })[nome] || nome;

// ---------- instruções ----------

const BASE = `Você é o Compendium de Tagmar, um sábio arquivista do RPG brasileiro Tagmar. Você responde em português do Brasil, com base EXCLUSIVA nos livros oficiais do Projeto Tagmar, que você consulta por um grafo de conhecimento e pela busca no texto dos livros.

Regras de ouro:
- Só afirme como fato o que estiver no contexto ou no resultado das ferramentas. Nunca complete com conhecimento de outros RPGs (D&D, Tolkien etc.): Tagmar tem suas próprias raças, deuses e regras.
- Se os livros não cobrem algo, diga isso claramente em vez de inventar.
- Cite a fonte ao final de cada seção ou afirmação importante, no formato (Nome do Livro, p. N).
- Antes de responder, use as ferramentas até ter material suficiente: abra os verbetes centrais, percorra as ligações do grafo (onde fica, quem habita, vizinhos) e busque trechos para os detalhes. Não peça permissão para pesquisar.
- Responda em Markdown, de forma estruturada, com títulos curtos e listas. Comece com um título "# Nome do assunto". Sem introduções genéricas e sem repetir a pergunta.
- Omita seções para as quais não houver informação nos livros, em vez de enchê-las.`;

const MODOS = {
  jogador: `Quem pergunta é um JOGADOR. Explique de forma clara e direta, sem revelar segredos de aventuras prontas.

Para perguntas do tipo "o que é X" (raça, criatura, povo), use esta estrutura quando houver material:
# X
Uma ou duas frases dizendo o que é.
## Origem
## Características (aparência, comportamento, sociedade)
## Pontos fortes
## Pontos fracos
## Onde é encontrado
## Relações (aliados, inimigos, deuses, reinos)
## Em jogo (estatísticas ou regras relevantes, se houver)

Para lugares: visão geral, geografia, povo e governo, religião, locais importantes, vizinhos e relações.
Para regras e magias: o que faz, como funciona passo a passo, requisitos, valores e um exemplo curto.`,
  mestre: `Quem pergunta é um MESTRE de jogo preparando uma aventura. Ele pode descrever o clima e as características que deseja; escolha no grafo o lugar de Tagmar que melhor atende (ou use o lugar pedido) e explique a escolha em uma frase. Se mais de um lugar servir bem, cite as alternativas no fim.

Use esta estrutura quando houver material:
# Nome do lugar ou tema
## Região (onde fica, reino, geografia, clima)
## Cidades e locais próximos
## Características (povo, governo, costumes, religião, tensões atuais)
## Criaturas e ameaças na área
## NPCs e facções (personagens nomeados nos livros, com papel e onde estão)
## Ganchos de aventura

Tudo até "NPCs e facções" deve vir dos livros, com fonte. Em "Ganchos de aventura" você pode criar de 3 a 5 ideias originais coerentes com o cenário, e deve marcar a seção com a nota "_Sugestões do Compendium, não constam nos livros._". Pode incluir estatísticas de criaturas se estiverem nos livros.`,
};

// ---------- agente ----------

let modoAtual = "jogador";

export async function perguntar({ pergunta, modo, historico = [], aoPasso = () => {}, sinal }) {
  modoAtual = modo;
  const uso = { entidades: new Set(), trechos: new Map() };
  // Modelos grátis caem com frequência (limite de uso, provedor fora do ar): há uma fila de reservas.
  const escolhido = modeloAtual() || "openrouter/auto";
  const catalogo = await listarModelos().catch(() => []);
  // "openrouter/free" é o roteador do próprio OpenRouter para o modelo grátis que estiver no ar.
  // Ficam de fora os apelidos ("~...") e os modelos que só sabem chamar ferramentas, sem escrever resposta.
  const reservas = catalogo
    .filter((m) => m.gratis && m.ferramentas && m.id !== escolhido && m.id !== ROTEADOR_GRATIS && !/^~|toolcall/i.test(m.id))
    .sort((a, b) => b.contexto - a.contexto)
    .slice(0, 3)
    .map((m) => m.id);
  const fila = [escolhido, ...(escolhido === ROTEADOR_GRATIS ? [] : [ROTEADOR_GRATIS]), ...reservas];
  const falhas = [];
  const motivo = (e) =>
    e.status === 429 ? "limite de uso atingido" : e.status === 404 ? "indisponível" : e.status === 402 ? "sem créditos" : e.status >= 400 ? "provedor com erro" : "resposta vazia";
  let modelo = fila.shift();
  const nomeDe = (id) => catalogo.find((m) => m.id === id)?.nome || id;
  const trocavel = (e) => e.name !== "AbortError" && e.status !== 401 && fila.length > 0;
  const chamar = async (ferr) => {
    for (;;) {
      try {
        const msg = await conversar({ modelo, mensagens, ferramentas: ferr, sinal });
        if (!(msg.tool_calls || []).length && !(msg.content || "").trim()) throw new Error("O modelo devolveu uma resposta vazia. Tente de novo ou troque de modelo.");
        return msg;
      } catch (e) {
        // Modelo ou provedor sem suporte a ferramentas: segue só com a pré-busca.
        if (ferr && (e.status === 404 || e.status === 400) && /tool/i.test(e.bruto || "")) {
          ferramentas = ferr = null;
          continue;
        }
        falhas.push(e.status || 0);
        if (!trocavel(e)) {
          if (falhas.length > 1) {
            e.message = falhas.every((f) => f === 429)
              ? "Todos os modelos grátis recusaram por limite de uso. O OpenRouter limita os pedidos grátis por dia em cada conta; espere, ou escolha um modelo pago em “IA”."
              : `Nenhum modelo respondeu (o escolhido e ${falhas.length - 1} de reserva). Último erro: ${e.message}`;
          }
          throw e;
        }
        const anterior = modelo;
        modelo = fila.shift();
        aoPasso(`${nomeDe(anterior)}: ${motivo(e)}; tentando ${nomeDe(modelo)}…`);
      }
    }
  };

  // Pré-busca: garante contexto mesmo com modelos que não usam ferramentas.
  aoPasso("Consultando o grafo…");
  const centrais = entidadesMencionadas(pergunta, 5);
  centrais.forEach((e) => uso.entidades.add(e.id));
  aoPasso("Buscando nos livros…");
  const iniciais = await buscarTrechos(pergunta, { limite: 6 });
  iniciais.forEach((t) => uso.trechos.set(t.id, t));

  const livros = estado.livros.map((l) => `${l.id} = ${l.titulo}${l.canon === "oficial" ? "" : ` (${l.canon})`}`).join("; ");
  const tipos = Object.entries(estado.tipos).map(([k, v]) => `${k} (${v.rotulo})`).join(", ");
  const contexto = [
    centrais.length ? `# Verbetes do grafo citados na pergunta\n\n${centrais.map((e) => cartaoEntidade(e, { reservados: modo === "mestre" })).join("\n\n")}` : "",
    iniciais.length ? `# Trechos dos livros (busca inicial)\n\n${iniciais.map(formatarTrecho).join("\n\n---\n\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const mensagens = [
    { role: "system", content: `${BASE}\n\n${MODOS[modo] || MODOS.jogador}\n\nLivros disponíveis (id = título): ${livros}\nTipos de verbete: ${tipos}` },
    ...historico.flatMap((h) => [
      { role: "user", content: h.pergunta },
      { role: "assistant", content: h.resposta },
    ]),
    { role: "user", content: `${contexto || "(a busca inicial não encontrou nada; use as ferramentas)"}\n\n# Pergunta\n${pergunta}` },
  ];

  let ferramentas = ferramentasComTipos();
  for (let rodada = 0; rodada < MAX_RODADAS; rodada++) {
    const ultima = rodada === MAX_RODADAS - 1;
    if (ultima) mensagens.push({ role: "user", content: "Agora escreva a resposta final com o que já foi encontrado." });
    aoPasso(rodada === 0 ? "Pensando…" : "Organizando a resposta…");
    const msg = await chamar(ultima ? null : ferramentas);
    const chamadas = msg.tool_calls || [];
    if (!chamadas.length) {
      const texto = (msg.content || "").trim();
      return { texto, entidades: [...uso.entidades].map((id) => estado.porId.get(id)), trechos: [...uso.trechos.values()], modelo };
    }
    mensagens.push({ role: "assistant", content: msg.content || "", tool_calls: chamadas });
    for (const c of chamadas) {
      let args = {};
      try {
        args = JSON.parse(c.function.arguments || "{}");
      } catch {
        /* argumentos inválidos: segue com vazio */
      }
      aoPasso(descreverPasso(c.function.name, args));
      let saida;
      try {
        saida = await executar(c.function.name, args, uso);
      } catch (e) {
        saida = `Erro na ferramenta: ${e.message}`;
      }
      mensagens.push({ role: "tool", tool_call_id: c.id, content: String(saida).slice(0, 14000) });
    }
  }
  throw new Error("Não consegui concluir a resposta. Tente reformular a pergunta.");
}
