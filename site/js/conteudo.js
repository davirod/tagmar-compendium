// Motor de conteúdo: olha para cada pedaço de um verbete (ou de um trecho de livro) e diz o que ele é.
// A tela não decide nada: só desenha o tipo de bloco que este módulo devolve. Sem DOM.
//
// Tipos de bloco:
//   subtitulo   { texto }                         título de um grupo de seções
//   paragrafos  { titulo?, itens: [texto] }       texto corrido, já quebrado em parágrafos
//   lista       { titulo?, itens: [texto] }       itens soltos
//   passos      { titulo?, itens: [texto] }       sequência numerada (1) … 2) …)
//   fatos       { itens: [{ rotulo, valor, numero? }] }   pares curtos; com `numero` vira contador
//   etiquetas   { titulo?, itens: [texto | { texto, valor, sinal }] }
//   tabela, definicoes, niveis, matriz, variantes  (ver campos.js)
//   tabela-livro { titulo, colunas, linhas, l, p, nota? }  tabela copiada do PDF
//   aviso       { titulo, itens: [texto] }        nota editorial
//   fala        { texto }                         fala de personagem num conto
//   solto       { itens: [texto] }                colunas de tabela ou ficha que o PDF entrega fora de ordem

import { analisarCampos } from "./campos.js";

const limpar = (s) => String(s).trim();

// ---------- contador: "5 minutos", "Cerca de 6.000", "344 D.C.", "mais de 70 anos" ----------

const QUALIFICADOR = /^(cerca de|mais de|menos de|pouco mais de|pouco menos de|quase|até|no máximo|no mínimo|aprox\.?|~)\s*/i;
const NUMERO = /^([+\-−]?\d[\d.,]*(?:\s?(?:a|–|-|\/|x)\s?\d[\d.,]*)?\s?(?:%|º|°|mil\b|milhões\b|milhão\b)?)\s*(.*)$/i;

export function contador(v) {
  if (typeof v !== "string") return null;
  let texto = limpar(v).replace(/\.$/, "");
  if (!texto || texto.length > 30 || /[;:]/.test(texto)) return null;
  const q = texto.match(QUALIFICADOR);
  if (q) texto = texto.slice(q[0].length);
  const m = texto.match(NUMERO);
  if (!m) return null;
  const unidade = limpar(m[2]);
  if (/\d/.test(unidade) || unidade.split(/\s+/).filter(Boolean).length > 3 || /,/.test(unidade)) return null;
  if (/^[A-Za-z](\.[A-Za-z])+$/.test(unidade)) return { qualificador: q ? limpar(q[1]) : "", numero: limpar(m[1]), unidade: unidade + "." };
  return { qualificador: q ? limpar(q[1]) : "", numero: limpar(m[1]).replace(/-/g, "−").replace(/(\d)\s?−\s?(\d)/, "$1–$2"), unidade };
}

// ---------- ajustes: "+1 Agilidade, +1 Carisma" | "Carisma -2, Físico +1 (demais 0)" ----------

export function ajustes(v) {
  if (typeof v !== "string") return null;
  const texto = limpar(v).replace(/\.$/, "").replace(/\s*\([^()]*\)\s*$/, "");
  const partes = texto.split(/\s*,\s*|\s+e\s+(?=[+\-−]?\d|\S+\s+[+\-−]\d)/).filter(Boolean);
  if (partes.length < 2) return null;
  const itens = [];
  for (const p of partes) {
    const m = p.match(/^([+\-−]\d+)\s+(\D{2,28})$/) || p.match(/^(\D{2,28}?)\s*([+\-−]\d+)$/);
    if (!m) return null;
    const [valor, nome] = /\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
    itens.push({ texto: limpar(nome), valor: valor.replace("-", "−"), sinal: /^[-−]/.test(valor) ? "neg" : "pos" });
  }
  return itens;
}

// ---------- passos: "1) Fulano define. 2) Beltrano joga. 3) …" ----------

export function passos(v) {
  if (typeof v !== "string") return null;
  const marcas = [...v.matchAll(/(?:^|\s)\(?(\d{1,2})\)\s+/g)];
  if (marcas.length < 3 || marcas.some((m, i) => Number(m[1]) !== i + 1) || marcas[0].index > 60) return null;
  const itens = marcas.map((m, i) => limpar(v.slice(m.index + m[0].length, marcas[i + 1]?.index ?? v.length)).replace(/[;.]$/, ""));
  const antes = limpar(v.slice(0, marcas[0].index)).replace(/:$/, "");
  return { antes, itens };
}

// ---------- parágrafos: quebra texto longo em blocos de duas ou três frases ----------

const FIM_DE_FRASE = /(?<=[a-zà-ú\d)\]"”'’]{2}[.!?]["”’)]?)\s+(?=["“(]?[A-ZÀ-Ú])/;

export function paragrafos(texto, alvo = 320) {
  const t = limpar(texto);
  if (t.length <= alvo * 1.5) return t ? [t] : [];
  const saida = [];
  let atual = "";
  for (const frase of t.split(FIM_DE_FRASE)) {
    if (atual && atual.length + frase.length > alvo * 1.35 && atual.length >= alvo * 0.5) saida.push(atual), (atual = "");
    atual = atual ? `${atual} ${frase}` : frase;
  }
  if (atual) atual.length < 90 && saida.length ? (saida[saida.length - 1] += ` ${atual}`) : saida.push(atual);
  return saida;
}

// ---------- grupos de seções (viram subtítulos quando a ficha é grande) ----------

const GRUPOS = [
  ["Em combate", /^(ficha de combate|ataques?( especiais)?|t[eé]cnicas de combate|defesa|armas?( preferidas)?|armamento|for[cç]a de ataque|velocidade( base.*)?|movimento|atributos( principais)?|ajustes de atributo|habilidades.*|n[uú]meros por variante|est[aá]gio|energia.*|ex[eé]rcito|guarni[cç][aã]o|equipamento( inicial)?)$/i],
  ["Poderes e magia", /^(magias?.*|poderes( especiais)?|maldi[cç][oõ]es|efeitos por n[ií]vel|n[ií]veis|lista de magia|resist[eê]ncia [aà] magia|evoca[cç][aã]o|alcance|dura[cç][aã]o|dom[ií]nios|itens sagrados|rel[ií]quias)$/i],
  ["Como funciona", /^(valores|como funciona|mec[aâ]nica|regras?|penalidades|custo.*|requisitos?.*|restri[cç].*|aprimoramento|especializa[cç].*|exemplo|limite|varia[cç][oõ]es|f[oó]rmula|manuten[cç][aã]o|m[eé]todo de aplica[cç][aã]o|benef[ií]cio.*|entrada|foco|teste sem n[ií]vel|profiss[oõ]es( permitidas| proibidas)?|ra[cç]as permitidas)$/i],
  ["Aparência e hábitos", /^(apar[eê]ncia|descri[cç][aã]o|comportamento|temperamento|personalidade|costumes|habitat|organiza[cç][aã]o|peso e altura|expectativa de vida|idade( inicial)?|pontos fortes|pontos fracos|tesouro|vestimenta|s[ií]mbolo|cor(es)?|sauda[cç][aã]o|juramento|estilo)$/i],
  ["Lugar e sociedade", /^(governo|governante|capital|economia|religi[aã]o|ra[cç]as?|popula[cç][aã]o|terreno|clima|idiomas?|l[ií]ngua|habitantes|cidades|reinos?|sede|sedes|l[ií]der|membros|hierarquia|fam[ií]lias?|classes sociais|aliados|inimigos|rela[cç].*|seguidores|templo|locais sagrados|festas|dist[aâ]ncias|[aá]reas|fun[cç][aã]o|conhecida por|onde .*|falantes|dialetos|justi[cç]a|situa[cç][aã]o|recursos|doutrinas?.*|objetivos?|mestres)$/i],
  ["História", /^(hist[oó]ria|origem|quando|onde|consequ[eê]ncias|descendentes|parentesco|ciclo|sinopse|autor(es)?|ganchos|onde se passa)$/i],
  ["Para a aventura", /^(perigos|caracteriza[cç][oõ]es de origem|est[aá]gio recomendado|pontos de experi[eê]ncia|experi[eê]ncia)$/i],
];
const grupoDe = (titulo) => (GRUPOS.find(([, re]) => re.test(limpar(titulo))) || [""])[0];

// Fatos que abrem a ficha, por categoria, na ordem em que um leitor procura.
const DESTAQUE = {
  personagem: ["Cargo", "Raça", "Profissão", "Onde está", "Estágio", "Idade"],
  magia: ["Evocação", "Alcance", "Duração", "Resistência à Magia", "Tipo", "Lista de Magia"],
  criatura: ["Categoria", "Habitat", "Organização", "Peso e altura", "Velocidade"],
  item: ["Tipo", "Raridade", "Origem", "Onde está"],
  regra: ["Tipo", "Grupo", "Atributo base", "Atributo", "Custo-base", "Mecânica"],
  cidade: ["Reino", "Governante", "População", "Conhecida por"],
  reino: ["Capital", "Governo", "Governante", "Idioma"],
  regiao: ["Reino", "Capital", "Governante", "Terreno", "Clima"],
  local: ["Onde fica", "Função"],
  evento: ["Quando", "Onde"],
  organizacao: ["Sede", "Líder"],
  povo: ["Raça", "Onde vive", "Língua", "Líder"],
  divindade: ["Domínios", "Símbolo", "Cor", "Alinhamento"],
  raca: ["Onde vive", "Expectativa de vida", "Idade inicial", "Velocidade Base"],
  profissao: ["Foco", "Atributos principais", "Especialização de"],
  obra: ["Autor", "Onde se passa", "Estágio recomendado"],
};

// ---------- ficha de um verbete ----------

export function montarFicha(e, entradas = Object.entries(e.campos || {}), { agrupar = true, tabelas = e.tabelas || [] } = {}) {
  const selos = [];
  const avisos = [];
  const fatos = [];
  const proprios = []; // blocos que este módulo reconhece sozinho
  const resto = [];
  const umLivro = new Set((e.fontes || []).map((f) => f.l)).size <= 1;

  entradas.forEach(([nome, v], ordem) => {
    // "conto", "extraoficial": só vale como selo quando o verbete inteiro vem de um livro só
    if (/^fonte$/i.test(nome) && typeof v === "string" && v.length <= 40) return void (umLivro && selos.push(v));
    if (/^notas?$/i.test(nome)) return void avisos.push(...(Array.isArray(v) ? v.map(String) : [String(v)]));
    const c = contador(v);
    if (c && !/^n[ií]veis$/i.test(nome)) return void fatos.push({ rotulo: nome, valor: String(v), numero: c, ordem });
    const aj = /ajuste|atribut|b[oô]nus/i.test(nome) ? ajustes(v) : null;
    if (aj) return void proprios.push({ tipo: "etiquetas", titulo: nome, itens: aj, ordem });
    const ps = passos(v);
    if (ps) return void proprios.push({ tipo: "passos", titulo: nome, antes: ps.antes, itens: ps.itens, ordem });
    resto.push([nome, v, ordem]);
  });

  const ordemDe = new Map(resto.map(([nome, , ordem]) => [nome, ordem]));
  const analise = analisarCampos(resto.map(([nome, v]) => [nome, v]));
  for (const [rotulo, valor] of analise.fatos) fatos.push({ rotulo, valor, ordem: ordemDe.get(rotulo) ?? 0 });

  const destaque = DESTAQUE[e.tipo] || [];
  const peso = (f) => {
    const i = destaque.findIndex((d) => d.toLowerCase() === f.rotulo.toLowerCase());
    return i < 0 ? 100 + f.ordem : i;
  };
  fatos.sort((a, b) => peso(a) - peso(b));

  const secoes = [
    ...tabelas.map((t, i) => ({ tipo: "tabela-livro", ...t, titulo: t.titulo || "Tabela", ordem: -100 + i })),
    ...(analise.tabelaVariantes ? [{ tipo: "variantes-juntas", titulo: "Números por variante", ...analise.tabelaVariantes, ordem: -50 }] : []),
    ...proprios,
    ...analise.secoes.map((s) => {
      const ordem = ordemDe.get(s.titulo) ?? 0;
      return s.tipo === "texto" ? { tipo: "paragrafos", titulo: s.titulo, itens: paragrafos(s.texto), ordem } : { ...s, ordem };
    }),
  ].sort((a, b) => a.ordem - b.ordem);

  const blocos = [];
  if (fatos.length) blocos.push({ tipo: "fatos", itens: fatos });

  const grupos = new Map();
  for (const s of secoes) {
    const g = grupoDe(s.titulo);
    if (!grupos.has(g)) grupos.set(g, []);
    grupos.get(g).push(s);
  }
  const nomeados = [...grupos.keys()].filter(Boolean);
  if (agrupar && secoes.length >= 5 && nomeados.length >= 2) {
    blocos.push(...(grupos.get("") || []));
    for (const [nome] of GRUPOS) {
      if (!grupos.has(nome)) continue;
      blocos.push({ tipo: "subtitulo", texto: nome }, ...grupos.get(nome));
    }
  } else blocos.push(...secoes);

  if (avisos.length) blocos.push({ tipo: "aviso", titulo: "Nota do Compendium", itens: avisos });
  return { selos, blocos };
}

// ---------- texto corrido de livro: parágrafos, subtítulos, listas e restos de tabela ----------

// O pipeline (pipeline/estrutura.py) já entrega o texto marcado: "## título", "• item", "1) passo", "— fala".
const ehMarcador = (l) => /^•\s+/.test(l);
const ehNumerado = (l) => /^\d{1,2}\)\s+\S/.test(l);
function ehResto(l) {
  if (/^(## |• |— )/.test(l)) return false;
  const ts = l.split(/\s+/).filter(Boolean);
  if (ts.length < 4) return false;
  const secos = ts.filter((t) => /^[+\-−(]?\d[\d.,%()/]*$/.test(t) || /^[A-ZÀ-Ú]{1,3}\d*$/.test(t) || t === "/").length;
  return secos / ts.length >= 0.5 && !/[a-zà-ú]{4,}\s+[a-zà-ú]{4,}\s+[a-zà-ú]{4,}/.test(l);
}

export function blocosDeTexto(texto) {
  const linhas = String(texto || "").split(/\n+/).map(limpar).filter(Boolean);
  const classes = linhas.map((l) => (ehResto(l) ? "resto" : ehMarcador(l) ? "item" : ehNumerado(l) ? "passo" : "texto"));
  // palavras soltas grudadas em restos de tabela ("Ataque", "Chifre") também são resto
  for (let mudou = true; mudou; ) {
    mudou = false;
    linhas.forEach((l, i) => {
      if (classes[i] === "texto" && l.split(/\s+/).length <= 3 && l.length <= 28 && (classes[i - 1] === "resto" || classes[i + 1] === "resto") && !(classes[i + 1] === "item"))
        (classes[i] = "resto"), (mudou = true);
    });
  }
  // três ou mais linhas curtas seguidas, sem pontuação: colunas de tabela ou de ficha fora de ordem
  const curta = (i) => classes[i] === "resto" || (classes[i] === "texto" && linhas[i].length <= 34 && !/[.!?:;,]$/.test(linhas[i]));
  for (let i = 0; i < linhas.length; ) {
    let j = i;
    while (j < linhas.length && curta(j)) j++;
    if (j - i >= 3) for (let k = i; k < j; k++) classes[k] = "resto";
    i = Math.max(j, i + 1);
  }
  linhas.forEach((l, i) => {
    if (l.startsWith("## ")) classes[i] = classes[i + 1] === "resto" && l.length < 30 ? "resto" : "subtitulo";
  });

  const blocos = [];
  const ultimo = () => blocos[blocos.length - 1];
  linhas.forEach((l, i) => {
    const c = classes[i];
    if (c === "resto") ultimo()?.tipo === "solto" ? ultimo().itens.push(l.replace(/^## /, "")) : blocos.push({ tipo: "solto", itens: [l.replace(/^## /, "")] });
    else if (c === "item" || c === "passo") {
      const tipo = c === "item" ? "lista" : "passos";
      const item = l.replace(c === "item" ? /^•\s+/ : /^\d{1,2}\)\s+/, "");
      ultimo()?.tipo === tipo && !ultimo().titulo ? ultimo().itens.push(item) : blocos.push({ tipo, itens: [item] });
    } else if (c === "subtitulo") blocos.push({ tipo: "subtitulo", texto: l.slice(3) });
    else if (l.startsWith("— ")) blocos.push({ tipo: "fala", texto: l.slice(2) });
    else ultimo()?.tipo === "paragrafos" ? ultimo().itens.push(...paragrafos(l, 420)) : blocos.push({ tipo: "paragrafos", itens: paragrafos(l, 420) });
  });

  // "Atributos" + "INT(2), AUR(4)…" ou "Peso/Altura" + "• 676 Kg / 1,8 m": subtítulo com um valor curto é um campo.
  const saida = [];
  for (let i = 0; i < blocos.length; i++) {
    const b = blocos[i];
    const prox = blocos[i + 1];
    const valor = prox && (prox.tipo === "lista" || prox.tipo === "paragrafos") && prox.itens.length === 1 && prox.itens[0].length <= 260 ? prox.itens[0] : null;
    if (b.tipo === "subtitulo" && valor && blocos[i + 2]?.tipo !== "paragrafos") {
      const { blocos: campo } = montarFicha({ tipo: "" }, [[b.texto, valor]], { agrupar: false, tabelas: [] });
      saida.push(...campo.map((x) => (x.tipo === "fatos" ? x : { ...x, titulo: b.texto })));
      i++;
    } else saida.push(b);
  }
  return saida;
}
