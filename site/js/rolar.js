// Rolador: joga 1d20 na Tabela de Resolução de Ações e mostra onde o resultado caiu.
// A tabela vem de data/resolucao.json, tirada do PDF oficial "Tabelas de Resolução" (cores incluídas).
// Regras usadas (Livro de Regras 3ª Edição Revisada):
//   - Habilidade: sucesso se o d20 cair na cor da dificuldade ou acima; verde é sempre Falha (p. 38-39).
//   - Ataque: a cor dá a fração do dano máximo; cinza é Crítico, verde é Falha (p. 99).
//   - Coluna abaixo de -7: usa a -7 (exemplo da p. 108).
//   - Coluna acima de 20: tira 20 e soma dois níveis de dano (+50%) a cada 20 tiradas (p. 105).

const h = (tag, attrs = {}, ...filhos) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...filhos.flat().filter((f) => f !== null && f !== undefined && f !== false));
  return e;
};

// ordem das cores, da pior para a melhor
const CORES = {
  V: { nome: "Verde", ordem: 0, ataque: "Falha", dano: null },
  B: { nome: "Branco", ordem: 1, ataque: "Errou", dano: 0 },
  A: { nome: "Amarelo", ordem: 2, ataque: "Acertou", dano: 25 },
  L: { nome: "Laranja", ordem: 3, ataque: "Acertou", dano: 50 },
  R: { nome: "Vermelho", ordem: 4, ataque: "Acertou", dano: 75 },
  Z: { nome: "Azul claro", ordem: 5, ataque: "Acertou", dano: 100 },
  E: { nome: "Azul escuro", ordem: 6, ataque: "Acertou", dano: 125 },
  C: { nome: "Cinza", ordem: 7, ataque: "Crítico", dano: null },
};
const DIFICULDADES = [
  { id: "B", nome: "Rotineiro", cor: "branco" },
  { id: "A", nome: "Fácil", cor: "amarelo" },
  { id: "L", nome: "Médio", cor: "laranja" },
  { id: "R", nome: "Difícil", cor: "vermelho" },
  { id: "Z", nome: "Muito difícil", cor: "azul" },
];

// Coluna pedida -> coluna da tabela e níveis de dano a mais (só para colunas acima de 20).
export function resolverColuna(coluna) {
  if (coluna < -7) return { coluna: -7, niveis: 0, piso: true }; // p. 108: a coluna -3 com ajuste de -10 "passa a atacar na coluna -7"
  let c = coluna;
  let niveis = 0;
  while (c > 20) {
    c -= 20;
    niveis += 2;
  }
  return { coluna: c, niveis };
}

// Menor número do d20 que dá sucesso numa habilidade: o primeiro da cor da dificuldade ou de cor melhor.
export function minimoParaSucesso(faixa, dificuldade) {
  const alvo = CORES[dificuldade].ordem;
  for (let i = 0; i < 20; i++) if (faixa[i] !== "V" && CORES[faixa[i]].ordem >= alvo) return i + 1;
  return null;
}

export function resultado(tabela, { modo, coluna, dado, dificuldade, dano100, bonus }) {
  const r = resolverColuna(coluna);
  if (r.fora) return { fora: true };
  const faixa = tabela.colunas[String(r.coluna)];
  const letra = faixa[dado - 1];
  const cor = CORES[letra];
  const base = { coluna: r.coluna, niveis: r.niveis, dado, letra, cor: cor.nome };
  if (modo === "habilidade") {
    const minimo = minimoParaSucesso(faixa, dificuldade);
    const sucesso = letra !== "V" && cor.ordem >= CORES[dificuldade].ordem;
    return { ...base, minimo, sucesso, falha: letra === "V", critico: letra === "C" };
  }
  // ataque
  if (letra === "V") return { ...base, titulo: "Falha", falha: true };
  if (letra === "C") return { ...base, titulo: "Crítico", critico: true };
  const pct = cor.dano + r.niveis * 25;
  const pontos = pct > 0 && dano100 > 0 ? Math.round((dano100 * pct) / 100) + (bonus || 0) : null;
  return { ...base, titulo: pct > 0 ? `${pct}% de dano` : "Errou", pct, pontos, errou: pct === 0 };
}

const inteiro = (campo, padrao = 0) => {
  const n = parseInt(campo.value, 10);
  return Number.isFinite(n) ? n : padrao;
};

export async function montar(raiz) {
  const tabela = await (await fetch("data/resolucao.json")).json();
  const colunas = Object.keys(tabela.colunas).map(Number).sort((a, b) => a - b);
  let modo = localStorage.getItem("tagmar.rolar.modo") || "ataque";
  const historico = [];

  const numero = (id, rotulo, valor, dica) => {
    const campo = h("input", { type: "number", id, value: valor, inputmode: "numeric", step: "1" });
    campo.addEventListener("input", atualizar);
    return { campo, bloco: h("label", { class: "rolar-campo", for: id }, h("span", {}, rotulo), campo, dica ? h("small", {}, dica) : null) };
  };

  // ataque
  const arma = numero("rolar-arma", "Sua coluna na arma", "5", "o número da arma contra L, M ou P");
  const defesa = numero("rolar-defesa", "Defesa do oponente", "0", "o número depois da letra: L2 → 2");
  const ajusteA = numero("rolar-ajuste-a", "Ajustes", "0", "bônus e penalidades de coluna");
  const dano = numero("rolar-dano", "Dano 100% da arma", "", "opcional, para calcular os pontos");
  const bonus = numero("rolar-bonus", "Força + mágico", "0", "somado ao dano");
  // habilidade
  const total = numero("rolar-total", "Total na habilidade", "5", "é a sua coluna");
  const ajusteH = numero("rolar-ajuste-h", "Ajustes", "0", "bônus e penalidades de coluna");
  const dificuldade = h("select", { id: "rolar-dif" }, DIFICULDADES.map((d) => h("option", { value: d.id }, `${d.nome} (${d.cor})`)));
  dificuldade.value = "L";
  dificuldade.addEventListener("change", atualizar);

  const dadoManual = h("input", { type: "number", min: "1", max: "20", placeholder: "1–20", "aria-label": "Resultado do seu dado", inputmode: "numeric" });
  const botoesModo = ["ataque", "habilidade"].map((m) =>
    h("button", { type: "button", role: "radio", "data-modo": m, onclick: () => ((modo = m), localStorage.setItem("tagmar.rolar.modo", m), (ultimo = null), atualizar()) }, m === "ataque" ? "Ataque" : "Habilidade")
  );
  const camposAtaque = h("div", { class: "rolar-campos" }, arma.bloco, defesa.bloco, ajusteA.bloco, dano.bloco, bonus.bloco);
  const camposHab = h("div", { class: "rolar-campos" }, total.bloco, ajusteH.bloco, h("label", { class: "rolar-campo", for: "rolar-dif" }, h("span", {}, "Dificuldade"), dificuldade, h("small", {}, "quem diz é o Mestre")));
  const resumo = h("p", { class: "rolar-resumo", "aria-live": "polite" });
  const saida = h("div", { class: "rolar-saida", "aria-live": "assertive" });
  const grade = h("div", { class: "rolar-grade-rolo" });
  const lista = h("ol", { class: "rolar-historico" });
  let ultimo = null;

  const colunaPedida = () => (modo === "ataque" ? inteiro(arma.campo) - inteiro(defesa.campo) + inteiro(ajusteA.campo) : inteiro(total.campo) + inteiro(ajusteH.campo));

  function desenharTabela(colunaAtiva, dado) {
    const t = h("table", { class: "resolucao" });
    t.append(h("thead", {}, h("tr", {}, colunas.map((c) => h("th", { scope: "col", class: c === colunaAtiva ? "ativa" : null }, String(c))))));
    const corpo = h("tbody");
    for (let n = 1; n <= 20; n++)
      corpo.append(
        h("tr", {}, colunas.map((c) => {
          const letra = tabela.colunas[String(c)][n - 1];
          const classes = [`cor-${letra}`, c === colunaAtiva ? "ativa" : "", c === colunaAtiva && n === dado ? "caiu" : ""].filter(Boolean).join(" ");
          return h("td", { class: classes }, String(n));
        }))
      );
    t.append(corpo);
    grade.replaceChildren(t);
    grade.querySelector(".caiu, th.ativa")?.scrollIntoView({ block: "nearest", inline: "center" });
  }

  function atualizar() {
    for (const b of botoesModo) b.setAttribute("aria-checked", String(b.dataset.modo === modo));
    camposAtaque.hidden = modo !== "ataque";
    camposHab.hidden = modo !== "habilidade";
    const pedida = colunaPedida();
    const r = resolverColuna(pedida);
    const faixa = tabela.colunas[String(r.coluna)];
    if (modo === "ataque") {
      resumo.textContent = r.niveis
        ? `Coluna ${pedida}: acima de 20, então você rola na coluna ${r.coluna} com +${r.niveis * 25}% de dano.`
        : r.piso
          ? `Coluna ${pedida}: a tabela começa em -7, então você rola na coluna -7.`
          : `Você rola na coluna ${r.coluna}.`;
    } else {
      const minimo = minimoParaSucesso(faixa, dificuldade.value);
      const nome = DIFICULDADES.find((d) => d.id === dificuldade.value).nome;
      resumo.textContent = `Você rola na coluna ${r.coluna}${r.niveis ? ` (coluna ${pedida}, menos 20)` : r.piso ? ` (coluna ${pedida}; a tabela começa em -7)` : ""}. ${nome}: precisa de ${minimo} ou mais no d20.`;
    }
    if (ultimo && ultimo.coluna !== r.coluna) ultimo = null;
    if (!ultimo) saida.replaceChildren();
    desenharTabela(r.coluna, ultimo?.dado ?? null);
  }

  function rolar(valor) {
    const pedida = colunaPedida();
    if (resolverColuna(pedida).fora) return;
    const dado = valor ?? 1 + Math.floor(Math.random() * 20);
    const r = resultado(tabela, { modo, coluna: pedida, dado, dificuldade: dificuldade.value, dano100: inteiro(dano.campo), bonus: inteiro(bonus.campo) });
    ultimo = r;
    let titulo, detalhe, tom;
    if (modo === "habilidade") {
      titulo = r.falha ? "Falha" : r.sucesso ? "Sucesso" : "Não conseguiu";
      tom = r.falha ? "ruim" : r.sucesso ? "bom" : "neutro";
      detalhe = r.falha
        ? "Caiu no verde: falha sempre, e o Mestre pode decidir que algo deu muito errado."
        : r.sucesso
          ? `Precisava de ${r.minimo} ou mais.${r.critico ? " Caiu no cinza: em habilidades físicas, isso é um Crítico." : ""}`
          : `Precisava de ${r.minimo} ou mais.`;
    } else {
      titulo = r.titulo;
      tom = r.falha ? "ruim" : r.critico ? "otimo" : r.errou ? "neutro" : "bom";
      detalhe = r.falha
        ? "O golpe foi péssimo. Role na tabela de Falha para ver o que acontece."
        : r.critico
          ? "Penetrou as defesas. Role de novo na Tabela de Críticos para ver o efeito."
          : r.errou
            ? "O golpe não acertou o adversário."
            : r.pontos !== null
              ? `${r.pontos} pontos de dano (${r.pct}% de ${inteiro(dano.campo)}${inteiro(bonus.campo) ? `, mais ${inteiro(bonus.campo)}` : ""}). Confira com a tabela da sua arma.`
              : `Você causa ${r.pct}% do seu dano máximo.${r.niveis ? ` (${r.pct - r.niveis * 25}% da cor, +${r.niveis * 25}% da coluna alta)` : ""}`;
    }
    saida.replaceChildren(
      h("div", { class: `rolar-resultado tom-${tom}` }, [
        h("span", { class: `rolar-dado cor-${r.letra}` }, String(dado)),
        h("div", {}, h("strong", {}, titulo), h("span", { class: "rolar-cor" }, `${r.cor} · coluna ${r.coluna} · d20 = ${dado}${valor ? " (seu dado)" : ""}`), h("p", {}, detalhe)),
      ])
    );
    desenharTabela(r.coluna, dado);
    historico.unshift(`${modo === "ataque" ? "Ataque" : "Habilidade"}, coluna ${r.coluna}: d20 ${dado} → ${r.cor}, ${titulo.toLowerCase()}`);
    lista.replaceChildren(...historico.slice(0, 8).map((t) => h("li", {}, t)));
  }

  raiz.replaceChildren(
    h("h1", {}, "Rolar na tabela"),
    h("p", { class: "nota" }, "Joga 1d20 na Tabela de Resolução de Ações e mostra onde caiu. Monte a coluna com os números da sua ficha."),
    h("div", { class: "modo rolar-modo", role: "radiogroup", "aria-label": "Tipo de rolagem" }, botoesModo),
    camposAtaque,
    camposHab,
    resumo,
    h("div", { class: "rolar-acoes" }, [
      h("button", { type: "button", class: "btn-primario", onclick: () => rolar() }, "Rolar 1d20"),
      h("form", { class: "rolar-manual", onsubmit: (ev) => (ev.preventDefault(), inteiro(dadoManual, 0) >= 1 && inteiro(dadoManual, 0) <= 20 && rolar(inteiro(dadoManual))) }, h("span", {}, "ou rolei na mesa:"), dadoManual, h("button", { type: "submit", class: "btn-secundario" }, "Ver na tabela")),
    ]),
    saida,
    grade,
    h("p", { class: "rolar-legenda" }, Object.entries(CORES).map(([k, c]) => h("span", {}, h("i", { class: `cor-${k}` }), modo && `${c.nome}: ${c.dano === null ? c.ataque : c.dano ? `${c.dano}%` : "erra"}`))),
    h("p", { class: "nota" }, "Legenda para ataques. Em habilidades: branco Rotineiro, amarelo Fácil, laranja Médio, vermelho Difícil, azul Muito difícil. Fonte: Tabelas de Resolução e Livro de Regras 3ª Edição Revisada, p. 38–39, 99 e 105."),
    h("h2", {}, "Últimas rolagens"),
    lista
  );
  atualizar();
}
