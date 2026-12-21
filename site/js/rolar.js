// Rolador: joga 1d20 na Tabela de Resolução de Ações e mostra onde o resultado caiu.
// A tabela vem de data/resolucao.json, tirada do PDF oficial "Tabelas de Resolução" (cores incluídas).
// Regras usadas (Livro de Regras 3ª Edição Revisada):
//   - Habilidade: sucesso se o d20 cair na cor da dificuldade ou acima; verde é sempre Falha (p. 38-39).
//   - Ataque: a cor dá a fração do dano máximo; cinza é Crítico, verde é Falha (p. 99).
//   - Coluna abaixo de -7: usa a -7 (exemplo da p. 108).
//   - Crítico e Falha: joga de novo 1d20 na mesma coluna; a cor dá a linha da Tabela de Críticos, pelo
//     tipo da arma, ou da tabela de Falha (p. 100-102). O dano do Crítico vai na EF e ignora a armadura.
//   - Resistência: cruza a Força do Ataque com a Força de Defesa (RF, RM ou o Total, no Teste Resistido);
//     resiste quem tira no d20 o número da tabela ou mais (p. 34 e 40). Tabela em data/resistencia.json.
//   - Iniciativa: 1d10 para cada um, maior age primeiro; empate se resolve com novo dado (p. 97).
//   - Queda: 1 de dano na EF a cada 2 m; pulo de propósito conta 2 m a menos (8 m na água); armadura média
//     e pesada somam dano que não conta para o crítico; Acrobacias atenua pela cor (p. 41-42). data/queda.json.
//   - Tabelas de Críticos Opcionais (leve, médio, pesado): só as tabelas, do PDF oficial, p. 3.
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
  const [tabela, efeitos, resistencia, queda] = await Promise.all(
    ["data/resolucao.json", "data/criticos.json", "data/resistencia.json", "data/queda.json"].map((u) => fetch(u).then((r) => r.json()))
  );
  const colunas = Object.keys(tabela.colunas).map(Number).sort((a, b) => a - b);
  const MODOS = [
    { id: "ataque", nome: "Ataque", dica: "arma, garra ou magia" },
    { id: "habilidade", nome: "Habilidade", dica: "teste com dificuldade" },
    { id: "resistencia", nome: "Resistência", dica: "veneno, doença, magia" },
    { id: "queda", nome: "Queda", dica: "dano e crítico" },
    { id: "iniciativa", nome: "Iniciativa", dica: "quem age primeiro" },
  ];
  let modo = localStorage.getItem("tagmar.rolar.modo");
  if (!MODOS.some((m) => m.id === modo)) modo = "ataque";
  const historico = [];
  let marca = null; // { coluna, dado, dado2 } da última rolagem na Tabela de Resolução
  const d20 = () => 1 + Math.floor(Math.random() * 20);

  // ---------- campos ----------
  const numero = (id, rotulo, valor, dica) => {
    const campo = h("input", { type: "number", id, value: valor, inputmode: "numeric", step: "1" });
    campo.addEventListener("input", atualizar);
    return { campo, bloco: h("label", { class: "rolar-campo", for: id }, h("span", {}, rotulo), campo, dica ? h("small", {}, dica) : null) };
  };
  const escolha = (id, rotulo, opcoes, valor, dica) => {
    const campo = h("select", { id }, opcoes.map(([v, t]) => h("option", { value: v }, t)));
    campo.value = valor;
    campo.addEventListener("change", atualizar);
    return { campo, bloco: h("label", { class: "rolar-campo", for: id }, h("span", {}, rotulo), campo, dica ? h("small", {}, dica) : null) };
  };
  const campos = (...c) => h("div", { class: "rolar-campos" }, c.map((x) => x.bloco));
  const opcionais = (titulo, ...c) => h("details", { class: "rolar-mais" }, h("summary", {}, titulo), campos(...c));

  const arma = numero("rolar-arma", "Sua coluna na arma", "5", "o número da arma contra L, M ou P");
  const defesa = numero("rolar-defesa", "Defesa do oponente", "0", "o número depois da letra: L2 → 2");
  const ajusteA = numero("rolar-ajuste-a", "Ajustes de coluna", "0", "bônus e penalidades");
  const dano = numero("rolar-dano", "Dano 100% da arma", "", "para calcular os pontos");
  const bonus = numero("rolar-bonus", "Força + mágico", "0", "somado ao dano");
  const total = numero("rolar-total", "Total na habilidade", "5", "é a sua coluna");
  const dificuldade = escolha("rolar-dif", "Dificuldade", DIFICULDADES.map((d) => [d.id, `${d.nome} (${d.cor})`]), "L", "quem diz é o Mestre");
  const ajusteH = numero("rolar-ajuste-h", "Ajustes de coluna", "0", "bônus e penalidades");
  const fa = numero("rolar-fa", "Força do Ataque (FA)", "5", "do veneno, doença, magia ou do oponente");
  const fd = numero("rolar-fd", "Sua defesa (FD)", "5", "sua RF, sua RM ou seu Total no teste resistido");
  const altura = numero("rolar-altura", "Altura da queda (metros)", "6", null);
  const tipoQueda = escolha("rolar-tipo-queda", "Como caiu", [["0", "Caiu sem querer"], ["2", "Pulou de propósito (-2 m)"], ["8", "Pulou de propósito na água (-8 m)"]], "0", null);
  const armadura = escolha("rolar-armadura", "Armadura", [["0", "Nenhuma ou leve"], ["1", "Média (+1 por 2 m)"], ["2", "Pesada (+2 por 2 m)"]], "0", "o dano a mais não conta para o crítico");
  const acrob = numero("rolar-acrob", "Total em Acrobacias", "", "deixe vazio se não tem; rola 1d20 para atenuar");
  const nomes = h("textarea", { rows: "5", "aria-label": "Quem está no combate, um por linha", placeholder: "Um nome por linha:\nGuerreiro\nMaga\nOrco 1\nOrco 2" });
  nomes.value = localStorage.getItem("tagmar.rolar.nomes") || "";

  const paineis = {
    ataque: h("div", {}, campos(arma, defesa), opcionais("Ajustes e dano (opcional)", ajusteA, dano, bonus)),
    habilidade: h("div", {}, campos(total, dificuldade), opcionais("Ajustes (opcional)", ajusteH)),
    resistencia: h("div", {}, campos(fa, fd)),
    queda: h("div", {}, campos(altura, tipoQueda), opcionais("Armadura e Acrobacias (opcional)", armadura, acrob)),
    iniciativa: h("div", {}, nomes),
  };

  const botoesModo = MODOS.map((m) =>
    h("button", { type: "button", role: "radio", "data-modo": m.id, onclick: () => ((modo = m.id), localStorage.setItem("tagmar.rolar.modo", modo), atualizar()) }, h("strong", {}, m.nome), h("small", {}, m.dica))
  );
  const resumo = h("p", { class: "rolar-resumo", "aria-live": "polite" });
  const botao = h("button", { type: "button", class: "btn-primario rolar-botao", onclick: () => rolar() });
  const dadoManual = h("input", { type: "number", min: "1", max: "20", placeholder: "1–20", "aria-label": "Resultado do seu dado", inputmode: "numeric" });
  const manual = h("form", { class: "rolar-manual", onsubmit: (ev) => (ev.preventDefault(), inteiro(dadoManual, 0) >= 1 && inteiro(dadoManual, 0) <= 20 && rolar(inteiro(dadoManual))) }, h("span", {}, "ou rolei na mesa:"), dadoManual, h("button", { type: "submit", class: "btn-secundario" }, "Usar"));
  const saida = h("div", { class: "rolar-saida", "aria-live": "assertive" });
  const visual = h("div", {});
  const grade = h("div", { class: "rolar-grade-rolo" });
  const tabelaInteira = h("details", { class: "rolar-mais", ontoggle: () => desenharTabelaInteira() }, h("summary", {}, "Ver a tabela inteira"), grade);
  const lista = h("ol", { class: "rolar-historico" });
  const contagem = h("span", {});
  const ultimas = h("details", { class: "rolar-mais", hidden: true }, h("summary", {}, "Últimas rolagens ", contagem), lista);

  function registrar(texto) {
    historico.unshift(texto);
    lista.replaceChildren(...historico.slice(0, 10).map((t) => h("li", {}, t)));
    contagem.textContent = `(${Math.min(historico.length, 10)})`;
    ultimas.hidden = false;
  }

  // ---------- a coluna em uso, como uma faixa de 1 a 20 ----------
  const significado = (letra, paraAtaque) => {
    const c = CORES[letra];
    if (!paraAtaque) return letra === "V" ? "Falha" : (DIFICULDADES.find((d) => d.id === letra) || {}).nome || c.nome;
    return c.dano === null ? c.ataque : c.dano ? `${c.dano}%` : "erra";
  };
  function faixa(coluna, { dado = null, dado2 = null, minimo = null, rotulos = "ataque" } = {}) {
    const linha = tabela.colunas[String(coluna)];
    const trechos = [];
    for (let i = 0; i < 20; i++) {
      const u = trechos[trechos.length - 1];
      if (u && u.letra === linha[i]) u.ate = i + 1;
      else trechos.push({ letra: linha[i], de: i + 1, ate: i + 1 });
    }
    const rotulo = (letra) => (rotulos === "queda" ? `${queda.atenuacao[letra] > 0 ? "+" : ""}${queda.atenuacao[letra]} m` : significado(letra, rotulos === "ataque"));
    return h("div", { class: "rolar-coluna" }, [
      h("div", { class: "rolar-faixa", role: "img", "aria-label": `Coluna ${coluna} da Tabela de Resolução` }, [...linha].map((letra, i) =>
        h("span", { class: [`cor-${letra}`, minimo && i + 1 < minimo ? "fora" : "", i + 1 === dado ? "caiu" : "", i + 1 === dado2 ? "caiu2" : ""].filter(Boolean).join(" ") }, String(i + 1))
      )),
      h("p", { class: "rolar-legenda" }, trechos.map((t) => h("span", {}, h("i", { class: `cor-${t.letra}` }), `${t.de === t.ate ? t.de : `${t.de}–${t.ate}`} `, h("b", {}, rotulo(t.letra))))),
    ]);
  }

  function desenharTabelaInteira() {
    if (!tabelaInteira.open) return;
    const t = h("table", { class: `resolucao${modo === "resistencia" ? " resistencia" : ""}` });
    if (modo === "resistencia") {
      const m = minimoResistencia();
      t.append(h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "FD \\ FA"), resistencia.ataque.map((a) => h("th", { scope: "col", class: a === m.a && !m.fora ? "ativa" : null }, String(a))))));
      const corpo = h("tbody");
      for (const [d, linha] of Object.entries(resistencia.defesa).sort((x, y) => x[0] - y[0]))
        corpo.append(h("tr", { class: Number(d) === m.d && !m.fora ? "linha-ativa" : null }, h("th", { scope: "row" }, d), linha.map((v, i) => h("td", { class: [!m.fora && (Number(d) === m.d || i + 1 === m.a) ? "ativa" : "", !m.fora && Number(d) === m.d && i + 1 === m.a ? "caiu" : ""].filter(Boolean).join(" ") || null }, String(v)))));
      t.append(corpo);
    } else {
      const ativa = colunaEmUso();
      t.append(h("thead", {}, h("tr", {}, colunas.map((c) => h("th", { scope: "col", class: c === ativa ? "ativa" : null }, String(c))))));
      const corpo = h("tbody");
      for (let n = 1; n <= 20; n++)
        corpo.append(h("tr", {}, colunas.map((c) => h("td", { class: [`cor-${tabela.colunas[String(c)][n - 1]}`, c === ativa ? "ativa" : "", c === ativa && marca && n === marca.dado ? "caiu" : "", c === ativa && marca && n === marca.dado2 ? "caiu2" : ""].filter(Boolean).join(" ") }, String(n)))));
      t.append(corpo);
    }
    grade.replaceChildren(t);
    const alvo = grade.querySelector(".caiu, th.ativa");
    if (alvo) grade.scrollLeft = alvo.offsetLeft - grade.clientWidth / 2;
  }

  // ---------- contas de cada modo ----------
  const colunaPedida = () => (modo === "ataque" ? inteiro(arma.campo) - inteiro(defesa.campo) + inteiro(ajusteA.campo) : inteiro(total.campo) + inteiro(ajusteH.campo));
  const dadosQueda = () => {
    const temAcro = acrob.campo.value.trim() !== "";
    return { alt: Math.max(0, inteiro(altura.campo)), red: Number(tipoQueda.campo.value), arm: Number(armadura.campo.value), temAcro, coluna: temAcro ? resolverColuna(inteiro(acrob.campo)).coluna : null };
  };
  const colunaEmUso = () => (modo === "queda" ? dadosQueda().coluna : modo === "ataque" || modo === "habilidade" ? resolverColuna(colunaPedida()).coluna : null);
  const minimoResistencia = () => {
    const a = inteiro(fa.campo), d = inteiro(fd.campo);
    const linha = resistencia.defesa[String(d)];
    return linha && a >= 1 && a <= 20 ? { a, d, minimo: linha[a - 1] } : { a, d, fora: true };
  };
  const forte = (antes, destaque, depois = "") => [antes, h("strong", {}, destaque), depois];

  function desenharVisual() {
    const coluna = colunaEmUso();
    if (coluna === null) return visual.replaceChildren();
    const m = marca && marca.coluna === coluna ? marca : {};
    visual.replaceChildren(faixa(coluna, { dado: m.dado, dado2: m.dado2, minimo: modo === "habilidade" ? minimoParaSucesso(tabela.colunas[String(coluna)], dificuldade.campo.value) : null, rotulos: modo }));
  }

  function atualizar() {
    for (const b of botoesModo) b.setAttribute("aria-checked", String(b.dataset.modo === modo));
    for (const [id, p] of Object.entries(paineis)) p.hidden = id !== modo;
    marca = null;
    saida.replaceChildren();
    const q = dadosQueda();
    const semDado = modo === "iniciativa" || (modo === "queda" && !q.temAcro);
    botao.textContent = modo === "iniciativa" ? "Rolar iniciativa" : modo === "queda" && !q.temAcro ? "Calcular a queda" : modo === "queda" ? "Rolar Acrobacias" : "Rolar 1d20";
    manual.hidden = semDado;
    tabelaInteira.hidden = semDado;
    if (modo === "iniciativa") resumo.replaceChildren("Cada um rola 1d10 e quem tira mais age primeiro. Empates são desempatados com um novo dado.");
    else if (modo === "resistencia") {
      const m = minimoResistencia();
      resumo.replaceChildren(...(m.fora ? [`A tabela vai de FA 1 a 20 e de defesa -2 a 20. FA ${m.a} contra defesa ${m.d} fica fora dela: pergunte ao Mestre.`] : forte(`FA ${m.a} contra defesa ${m.d}: precisa de `, `${m.minimo} ou mais`, " no d20 para resistir.")));
    } else if (modo === "queda") {
      const conta = Math.max(0, q.alt - q.red);
      resumo.replaceChildren(...forte(`Queda de ${q.alt} m${q.red ? `, que conta como ${conta} m` : ""}. `, q.temAcro ? `Acrobacias na coluna ${q.coluna}` : `${Math.floor(conta / 2) * (1 + q.arm)} de dano na EF`, q.temAcro ? ": a cor do dado tira ou põe metros." : "."));
    } else {
      const pedida = colunaPedida();
      const r = resolverColuna(pedida);
      const ajuste = r.niveis ? ` (${pedida} menos 20${modo === "ataque" ? `, com +${r.niveis * 25}% de dano` : ""})` : r.piso ? ` (${pedida} fica abaixo da tabela, que começa em -7)` : "";
      const minimo = modo === "habilidade" ? minimoParaSucesso(tabela.colunas[String(r.coluna)], dificuldade.campo.value) : null;
      resumo.replaceChildren(...forte("Você rola na ", `coluna ${r.coluna}`, `${ajuste}.`), ...(minimo ? forte(" Precisa de ", `${minimo} ou mais`, " no d20.") : []));
    }
    desenharVisual();
    desenharTabelaInteira();
  }

  const cartao = (tom, dadoTexto, letra, titulo, linha, detalhe) =>
    h("div", { class: `rolar-resultado tom-${tom}` }, [
      h("span", { class: `rolar-dado cor-${letra}${String(dadoTexto).length > 2 ? " longo" : ""}` }, String(dadoTexto)),
      h("div", {}, h("strong", {}, titulo), h("span", { class: "rolar-cor" }, linha), h("p", {}, detalhe)),
    ]);

  // ---------- Crítico ou Falha: segunda jogada na mesma coluna ----------
  const NOMES_PESO = { leve: "arma leve", medio: "arma média", pesado: "arma pesada" };
  const tipoCritico = h("select", { "aria-label": "Tabela de Críticos" }, [
    h("optgroup", { label: "Tabela padrão" }, Object.keys(efeitos.criticos).map((t) => h("option", { value: t }, t))),
    h("optgroup", { label: "Tabelas opcionais" }, Object.keys(efeitos.opcionais).flatMap((t) => Object.keys(NOMES_PESO).map((p) => h("option", { value: `${t}|${p}` }, `${t}, ${NOMES_PESO[p]}`)))),
  ]);
  tipoCritico.value = localStorage.getItem("tagmar.rolar.critico") || "Corte";
  if (!tipoCritico.value) tipoCritico.value = "Corte";
  tipoCritico.addEventListener("change", () => localStorage.setItem("tagmar.rolar.critico", tipoCritico.value));

  function segundaRolagem(r) {
    const campo = h("input", { type: "number", min: "1", max: "20", placeholder: "1–20", "aria-label": "Resultado do seu segundo dado", inputmode: "numeric" });
    const efeito = h("div", { "aria-live": "assertive" });
    const jogar = (valor) => {
      const dado2 = valor ?? d20();
      const letra = tabela.colunas[String(r.coluna)][dado2 - 1];
      const [tipo, peso] = tipoCritico.value.split("|");
      const nomeTabela = !r.critico ? "Falha" : peso ? `${tipo}, ${NOMES_PESO[peso]} (opcional)` : tipo;
      const texto = (!r.critico ? efeitos.falha : peso ? efeitos.opcionais[tipo][peso] : efeitos.criticos[tipo])[letra];
      const pct = r.critico ? parseInt((texto.match(/^(\d+)\s*%/) || [])[1], 10) : NaN;
      const d100 = inteiro(dano.campo);
      const extra = [];
      if (r.critico && Number.isFinite(pct)) {
        extra.push(d100 > 0 ? `${Math.round((d100 * pct) / 100) + inteiro(bonus.campo)} pontos de dano direto na EF (${pct}% de ${d100}${inteiro(bonus.campo) ? `, mais ${inteiro(bonus.campo)}` : ""}); armadura, elmo e escudo não absorvem.` : `O dano de ${pct}% vai direto na EF; armadura, elmo e escudo não absorvem.`);
        if (r.niveis) extra.push(`Como a coluna passou de 20, os +${r.niveis * 25}% de bônus${d100 > 0 ? ` (${Math.round((d100 * r.niveis * 25) / 100) + inteiro(bonus.campo)} pontos, como no exemplo da p. 105)` : ""} vão na EH do oponente, ou na EF se a EH estiver zerada.`);
      }
      extra.push(r.critico ? "Se o efeito não for possível contra esse oponente, só o dano se aplica; o Mestre decide." : "Se o efeito não for possível, a Falha não tem efeito.");
      efeito.replaceChildren(cartao(r.critico ? "otimo" : "ruim", dado2, letra, texto, `${nomeTabela} · ${CORES[letra].nome} · coluna ${r.coluna} · d20 = ${dado2}${valor ? " (seu dado)" : ""}`, extra.join(" ")));
      marca = { coluna: r.coluna, dado: r.dado, dado2 };
      desenharVisual();
      desenharTabelaInteira();
      registrar(`${r.critico ? `Crítico (${nomeTabela})` : "Falha"}, coluna ${r.coluna}: d20 ${dado2} → ${CORES[letra].nome}: ${texto}`);
    };
    return h("div", { class: "rolar-segunda" }, [
      h("p", {}, h("strong", {}, "Role de novo"), r.critico ? " na mesma coluna para ver o efeito do Crítico. Tabela: " : " na mesma coluna para ver o que a Falha causa.", r.critico ? tipoCritico : null),
      h("div", { class: "rolar-acoes" }, [
        h("button", { type: "button", class: "btn-primario rolar-botao", onclick: () => jogar() }, "Rolar de novo"),
        h("form", { class: "rolar-manual", onsubmit: (ev) => (ev.preventDefault(), inteiro(campo, 0) >= 1 && inteiro(campo, 0) <= 20 && jogar(inteiro(campo))) }, h("span", {}, "ou rolei na mesa:"), campo, h("button", { type: "submit", class: "btn-secundario" }, "Usar")),
      ]),
      efeito,
    ]);
  }

  // ---------- iniciativa ----------
  function sortearOrdem(grupo, nivel = 0) {
    const jogadas = grupo.map((g) => ({ ...g, dados: [...g.dados, 1 + Math.floor(Math.random() * 10)] }));
    const porValor = new Map();
    for (const j of jogadas) porValor.set(j.dados[nivel], [...(porValor.get(j.dados[nivel]) || []), j]);
    return [...porValor.keys()].sort((x, y) => y - x).flatMap((v) => (porValor.get(v).length > 1 ? sortearOrdem(porValor.get(v), nivel + 1) : porValor.get(v)));
  }
  function rolarIniciativa() {
    const quem = nomes.value.split("\n").map((n) => n.trim()).filter(Boolean);
    localStorage.setItem("tagmar.rolar.nomes", nomes.value);
    if (!quem.length) return saida.replaceChildren(h("p", { class: "nota" }, "Escreva pelo menos um nome, um por linha."));
    const ordem = sortearOrdem(quem.map((nome) => ({ nome, dados: [] })));
    saida.replaceChildren(h("ol", { class: "rolar-ordem" }, ordem.map((o) => h("li", {}, h("span", { class: "rolar-dado-pequeno" }, String(o.dados[0])), h("strong", {}, o.nome), o.dados.length > 1 ? h("small", {}, ` desempate: ${o.dados.slice(1).join(", ")}`) : null))));
    registrar(`Iniciativa: ${ordem.map((o) => `${o.nome} (${o.dados[0]})`).join(", ")}`);
  }

  // ---------- queda ----------
  function rolarQueda(valor) {
    const q = dadosQueda();
    let dado = null, letra = "B", mod = 0;
    if (q.temAcro) {
      dado = valor ?? d20();
      letra = tabela.colunas[String(q.coluna)][dado - 1];
      mod = queda.atenuacao[letra];
    }
    const conta = Math.max(0, q.alt - q.red + mod);
    const base = Math.floor(conta / 2);
    const extra = base * q.arm;
    const critico = [...queda.criticos].reverse().find(([min]) => conta >= min)[1];
    const passos = [`${q.alt} m`, q.red ? `-${q.red} m por pular de propósito` : null, q.temAcro ? `${mod > 0 ? "+" : ""}${mod} m da Acrobacias (d20 = ${dado}${valor ? ", seu dado" : ""}, ${CORES[letra].nome.toLowerCase()})` : null].filter(Boolean).join(", ");
    saida.replaceChildren(cartao(conta >= 4 ? "ruim" : "neutro", `${conta} m`, letra, `${base + extra} de dano na EF`, `${passos} → conta como ${conta} m`, `${critico}${extra ? ` Do dano, ${extra} vêm da armadura.` : ""} A EH não protege em quedas.`));
    marca = q.temAcro ? { coluna: q.coluna, dado } : null;
    desenharVisual();
    desenharTabelaInteira();
    registrar(`Queda de ${q.alt} m (conta ${conta} m): ${base + extra} de dano na EF. ${critico}`);
  }

  function rolar(valor) {
    if (modo === "iniciativa") return rolarIniciativa();
    if (modo === "queda") return rolarQueda(valor);
    const dado = valor ?? d20();
    const seu = valor ? " (seu dado)" : "";
    if (modo === "resistencia") {
      const m = minimoResistencia();
      if (m.fora) return;
      const ok = dado >= m.minimo;
      saida.replaceChildren(cartao(ok ? "bom" : "ruim", dado, "B", ok ? "Resistiu" : "Não resistiu", `FA ${m.a} contra defesa ${m.d} · precisava de ${m.minimo} · d20 = ${dado}${seu}`, ok ? "Resistir nem sempre anula tudo: veja o que a magia, o veneno ou a doença diz para quem resiste." : "Você recebe todos os efeitos."));
      return registrar(`Resistência, FA ${m.a} × defesa ${m.d}: d20 ${dado}, precisava de ${m.minimo} → ${ok ? "resistiu" : "não resistiu"}`);
    }
    const r = resultado(tabela, { modo, coluna: colunaPedida(), dado, dificuldade: dificuldade.campo.value, dano100: inteiro(dano.campo), bonus: inteiro(bonus.campo) });
    let titulo, detalhe, tom;
    if (modo === "habilidade") {
      titulo = r.falha ? "Falha" : r.sucesso ? "Sucesso" : "Não conseguiu";
      tom = r.falha ? "ruim" : r.sucesso ? "bom" : "neutro";
      detalhe = r.falha ? "Caiu no verde: falha sempre, e o Mestre pode decidir que algo deu muito errado." : `Precisava de ${r.minimo} ou mais.${r.sucesso && r.critico ? " Caiu no cinza: em habilidades físicas, isso é um Crítico." : ""}`;
    } else {
      titulo = r.titulo;
      tom = r.falha ? "ruim" : r.critico ? "otimo" : r.errou ? "neutro" : "bom";
      detalhe = r.falha
        ? "O golpe foi péssimo."
        : r.critico
          ? "Penetrou as defesas."
          : r.errou
            ? "O golpe não acertou o adversário."
            : r.pontos !== null
              ? `${r.pontos} pontos de dano (${r.pct}% de ${inteiro(dano.campo)}${inteiro(bonus.campo) ? `, mais ${inteiro(bonus.campo)}` : ""}). Confira com a tabela da sua arma.`
              : `Você causa ${r.pct}% do seu dano máximo.${r.niveis ? ` (${r.pct - r.niveis * 25}% da cor, +${r.niveis * 25}% da coluna alta)` : ""}`;
    }
    saida.replaceChildren(cartao(tom, dado, r.letra, titulo, `${r.cor} · coluna ${r.coluna} · d20 = ${dado}${seu}`, detalhe), ...(modo === "ataque" && (r.critico || r.falha) ? [segundaRolagem(r)] : []));
    marca = { coluna: r.coluna, dado };
    desenharVisual();
    desenharTabelaInteira();
    registrar(`${modo === "ataque" ? "Ataque" : "Habilidade"}, coluna ${r.coluna}: d20 ${dado} → ${r.cor}, ${titulo.toLowerCase()}`);
  }

  raiz.replaceChildren(
    h("h1", {}, "Rolar dados"),
    h("p", { class: "nota" }, "Escolha o que quer rolar e use os números da sua ficha."),
    h("div", { class: "rolar-modos", role: "radiogroup", "aria-label": "O que rolar" }, botoesModo),
    ...Object.values(paineis),
    resumo,
    h("div", { class: "rolar-acoes" }, botao, manual),
    saida,
    visual,
    tabelaInteira,
    ultimas,
    h("p", { class: "nota rolar-fonte" }, "Tabelas tiradas do PDF oficial Tabelas de Resolução; regras do Livro de Regras 3ª Edição Revisada (p. 34, 38–42, 97, 99–102 e 105).")
  );
  atualizar();
}
