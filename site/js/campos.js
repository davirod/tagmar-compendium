// Interpreta os campos de um verbete para exibição: separa fatos curtos, tabelas por variante,
// matrizes de atributos, níveis de magia, listas e textos. Sem DOM: só devolve a estrutura.

const temDigito = (s) => /\d/.test(s);
const ehNumero = (s) => /^[+-−–]?\d+([.,]\d+)?%?$/.test(String(s).trim());
const limpar = (s) => String(s).trim().replace(/[.;,]+$/, "").trim();
const chaveRotulo = (s) => limpar(s).toLowerCase();

const ABREVIACOES = [
  [/^energia f[ií]sica\b/i, "EF"],
  [/^energia her[oó]ica\b/i, "EH"],
  [/^est[aá]gio\b/i, "Estágio"],
  [/^peso e altura\b/i, "Peso / altura"],
];
export function rotuloColuna(nome) {
  for (const [re, curto] of ABREVIACOES) if (re.test(nome)) return curto;
  return nome;
}

// Divide "Rótulo valor" procurando o primeiro termo com dígito fora de parênteses.
function rotuloEValor(seg) {
  const doisPontos = seg.match(/^([^:]{1,42}):\s*(\S[\s\S]*)$/);
  if (doisPontos && !temDigito(doisPontos[1].replace(/\(.*?\)/g, ""))) return [limpar(doisPontos[1]), limpar(doisPontos[2])];
  let nivel = 0;
  const tokens = seg.split(/(\s+)/);
  let pos = 0;
  for (const t of tokens) {
    const antes = nivel;
    for (const c of t) nivel += c === "(" ? 1 : c === ")" ? -1 : 0;
    if (antes === 0 && t.trim() && temDigito(t) && pos > 0) {
      const rotulo = limpar(seg.slice(0, pos));
      const valor = limpar(seg.slice(pos));
      return rotulo && valor ? [rotulo, valor] : null;
    }
    pos += t.length;
  }
  return null;
}

const rotuloValido = (r) => r.length <= 42 && r.split(/\s+/).length <= 6 && !/[.!?]/.test(r);

// "Comum 18; Fêmea 10" | "Jovem: A. Adulto: B" | "16 (Jovem), 25 (Adulto)"  ->  [[rótulo, valor], ...]
export function pares(v) {
  if (typeof v !== "string") return null;
  const texto = v.trim().replace(/\.$/, "");
  // valor (Rótulo), valor (Rótulo)
  const porVirgula = texto.split(/\s*[,;]\s*|\s+e\s+(?=\S+\s*\()/).filter(Boolean);
  if (porVirgula.length >= 2) {
    const ms = porVirgula.map((p) => p.match(/^([^()]*\d[^()]*?)\s*\(([^()\d]{2,30})\)$/));
    if (ms.every(Boolean)) return ms.map((m) => [limpar(m[2]), limpar(m[1])]);
  }
  let segs = texto.split(/\s*;\s*/).filter(Boolean);
  if (segs.length < 2) segs = texto.split(/\.\s+(?=[A-ZÀ-Ú][^.:]{0,40}:)/).filter(Boolean);
  if (segs.length < 2) return null;
  const saida = segs.map(rotuloEValor);
  if (!saida.every((p) => p && rotuloValido(p[0]))) return null;
  if (new Set(saida.map((p) => chaveRotulo(p[0]))).size !== saida.length) return null;
  return saida;
}

// "INT(3), AUR(3), CAR(-1)"  ->  [["INT","3"], ...]
export function atributos(v) {
  if (typeof v !== "string") return null;
  const itens = [...v.matchAll(RE_ATR)];
  if (itens.length < 3) return null;
  const resto = v.replace(RE_ATR, "").replace(/[\s,;.]/g, "");
  return resto ? null : itens.map((m) => [m[1].toUpperCase(), m[2].trim()]);
}

// ["Lobo Jovem (Est 1, EF 13, EH 8, M1)", ...]  ->  tabela
function tabelaDeVariantes(lista) {
  if (!Array.isArray(lista) || lista.length < 2) return null;
  const colunas = [];
  const linhas = [];
  for (const item of lista) {
    const m = String(item).match(/^(.+?)\s*\(([^()]+)\)\s*$/);
    if (!m) return null;
    const celulas = {};
    let chaves = 0;
    for (const parte of m[2].split(/\s*,\s*/)) {
      let par = parte.match(/^([A-Za-zÀ-ú.]{1,10})\s+(\S.*)$/);
      if (!par && /^[LMP]\d+$/i.test(parte)) par = [null, "Defesa", parte];
      if (!par) continue;
      const col = par[1] === "Est" ? "Estágio" : par[1] === "Def" ? "Defesa" : par[1];
      if (!colunas.includes(col)) colunas.push(col);
      celulas[col] = par[2];
      chaves++;
    }
    linhas.push({ rotulo: m[1], celulas, nota: chaves ? "" : m[2] });
  }
  if (linhas.filter((l) => !l.nota).length < 2 || colunas.length < 2) return null;
  return { colunas, linhas };
}

// ["Abrigo 1: texto", "Abrigo 3: texto"]  ->  [[1, texto], [3, texto]]
function niveis(lista) {
  if (!Array.isArray(lista) || lista.length < 2) return null;
  const ms = lista.map((s) => String(s).match(/^(.{0,60}?)\s*(\d{1,2})\s*[:–-]\s*(\S[\s\S]*)$/));
  if (!ms.every(Boolean)) return null;
  if (new Set(ms.map((m) => m[1].toLowerCase())).size > 1) return null;
  return ms.map((m) => [m[2], m[3]]);
}

const RE_ATR = /([A-Za-zÀ-ú]{2,5})\s*\(\s*([^()]{1,6})\s*\)/g;

// "Jovem INT(i) AUR(0); Adulto FIS(2) AGI(2)"  ->  [[rótulo, [[INT,i],...]], ...]
function atributosPorVariante(v) {
  const segs = v.split(/\s*;\s*|\.\s+(?=[A-ZÀ-Ú])/).filter(Boolean);
  if (segs.length < 2) return null;
  const saida = [];
  for (const seg of segs) {
    const ini = seg.search(RE_ATR);
    RE_ATR.lastIndex = 0;
    if (ini < 1) return null;
    const a = atributos(seg.slice(ini));
    const rotulo = limpar(seg.slice(0, ini).replace(/:\s*$/, ""));
    if (!a && [...seg.slice(ini).matchAll(RE_ATR)].length < 2) return null;
    saida.push([rotulo, a || [...seg.slice(ini).matchAll(RE_ATR)].map((m) => [m[1].toUpperCase(), m[2].trim()])]);
  }
  return saida;
}

// Separa por vírgulas que não estão dentro de parênteses.
export function porVirgulas(v) {
  const partes = [];
  let nivel = 0;
  let atual = "";
  for (const c of v) {
    if (c === "(") nivel++;
    if (c === ")") nivel--;
    if (c === "," && nivel === 0) partes.push(atual), (atual = "");
    else atual += c;
  }
  partes.push(atual);
  return partes.map((x) => x.trim()).filter(Boolean);
}

// "Lança leve, Punhal, Mordida"  ->  etiquetas
function etiquetasDeTexto(v) {
  if (/[;:.]/.test(v.replace(/\.$/, ""))) return null;
  const partes = porVirgulas(v.replace(/\.$/, ""));
  return partes.length >= 3 && partes.every((x) => x.length <= 36) ? partes : null;
}

function listaDeTexto(v) {
  if (typeof v !== "string") return null;
  const partes = v.split(/\s*;\s+/).map((s) => s.trim()).filter(Boolean);
  if (partes.length < 3) return null;
  const media = partes.reduce((n, p) => n + p.length, 0) / partes.length;
  return media <= 140 ? partes.map((p) => p.replace(/\.$/, "")) : null;
}

export function analisarCampos(entradas) {
  const fatos = [];
  const secoes = [];
  const candidatos = []; // campos "rótulo valor" de valores curtos: podem formar uma tabela única
  const resto = [];

  for (const [nome, v] of entradas) {
    const ps = pares(v);
    if (ps && ps.every(([, val]) => val.length <= 34)) candidatos.push({ nome, ps });
    else resto.push([nome, v, ps]);
  }

  // Agrupa os campos que falam das mesmas variantes (Comum, Fêmea, Rei...) numa só tabela.
  let grupo = [];
  if (candidatos.length) {
    const base = [...candidatos].sort((a, b) => b.ps.length - a.ps.length)[0];
    const rotulos = new Set(base.ps.map(([r]) => chaveRotulo(r)));
    grupo = candidatos.filter((c) => c === base || c.ps.filter(([r]) => rotulos.has(chaveRotulo(r))).length >= Math.ceil(c.ps.length / 2));
    grupo.forEach((c) => c.ps.forEach(([r]) => rotulos.add(chaveRotulo(r))));
  }
  let tabelaVariantes = null;
  if (grupo.length >= 2) {
    const ordem = [];
    const nomes = new Map();
    for (const c of grupo) for (const [r] of c.ps) if (!nomes.has(chaveRotulo(r))) nomes.set(chaveRotulo(r), r), ordem.push(chaveRotulo(r));
    tabelaVariantes = {
      colunas: grupo.map((c) => ({ nome: c.nome, curto: rotuloColuna(c.nome) })),
      linhas: ordem.map((k) => ({
        rotulo: nomes.get(k),
        celulas: grupo.map((c) => (c.ps.find(([r]) => chaveRotulo(r) === k) || [])[1] ?? ""),
      })),
    };
  } else grupo = [];

  for (const c of candidatos) {
    if (grupo.includes(c)) continue;
    secoes.push({ titulo: c.nome, tipo: "tabela", cabecalho: null, linhas: c.ps });
  }

  for (const [nome, v, ps] of resto) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      secoes.push({ titulo: nome, tipo: "tabela", cabecalho: null, linhas: Object.entries(v).map(([k, x]) => [k, Array.isArray(x) ? x.join(", ") : String(x)]) });
      continue;
    }
    if (Array.isArray(v)) {
      const tv = tabelaDeVariantes(v);
      if (tv) {
        secoes.push({ titulo: nome, tipo: "variantes", ...tv });
        continue;
      }
      const nv = niveis(v);
      if (nv) {
        secoes.push({ titulo: nome, tipo: "niveis", linhas: nv });
        continue;
      }
      const itens = v.map(String);
      secoes.push({ titulo: nome, tipo: itens.every((i) => i.length <= 32) ? "etiquetas" : "lista", itens });
      continue;
    }
    const texto = String(v);
    // Atributos: uma linha, ou uma linha por variante
    const unico = atributos(texto);
    if (unico) {
      secoes.push({ titulo: nome, tipo: "matriz", colunas: unico.map(([k]) => k), linhas: [{ rotulo: "", celulas: unico.map(([, x]) => x) }] });
      continue;
    }
    const apv = /atribut/i.test(nome) ? atributosPorVariante(texto) : null;
    if (ps || apv) {
      const porVariante = apv || ps.map(([r, val]) => [r, atributos(val)]);
      if (porVariante.every(([, a]) => a)) {
        const colunas = [...new Set(porVariante.flatMap(([, a]) => a.map(([k]) => k)))];
        secoes.push({
          titulo: nome,
          tipo: "matriz",
          colunas,
          linhas: porVariante.map(([r, a]) => ({ rotulo: r, celulas: colunas.map((k) => (a.find(([x]) => x === k) || [])[1] ?? "") })),
        });
        continue;
      }
      secoes.push({ titulo: nome, tipo: "definicoes", linhas: ps });
      continue;
    }
    // "Alfa: Ações Furtivas(7), Seguir Trilhas(7)" -> uma linha rotulada
    const um = texto.match(/^([^:.;]{1,30}):\s*(\S.*)$/);
    if (um && porVirgulas(um[2]).length >= 2 && porVirgulas(um[2]).every((x) => /\(\s*[+-]?\d+\s*\)$/.test(x))) {
      secoes.push({ titulo: nome, tipo: "definicoes", linhas: [[um[1], um[2]]] });
      continue;
    }
    const etiquetas = etiquetasDeTexto(texto);
    if (etiquetas) {
      secoes.push({ titulo: nome, tipo: "etiquetas", itens: etiquetas });
      continue;
    }
    const lista = listaDeTexto(texto);
    if (lista) {
      secoes.push({ titulo: nome, tipo: "lista", itens: lista });
      continue;
    }
    if (texto.length <= 64) fatos.push([nome, texto]);
    else secoes.push({ titulo: nome, tipo: "texto", texto });
  }
  // A lista de nomes das variantes repete o que a tabela já mostra.
  const semRepeticao = tabelaVariantes || secoes.some((x) => x.tipo === "variantes") ? secoes.filter((x) => !(x.tipo === "etiquetas" && /^variantes$/i.test(x.titulo))) : secoes;
  // "Níveis: 1, 3, 5" repete a primeira coluna da tabela de efeitos por nível.
  const temNiveis = secoes.some((x) => x.tipo === "niveis");
  const fatosFinais = temNiveis ? fatos.filter(([k]) => !/^n[ií]veis$/i.test(k)) : fatos;
  const secoesFinais = temNiveis ? semRepeticao.filter((x) => !(x.tipo === "etiquetas" && /^n[ií]veis$/i.test(x.titulo))) : semRepeticao;
  return { fatos: fatosFinais, tabelaVariantes, secoes: secoesFinais };
}

export { ehNumero };
