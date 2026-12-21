// Normalização de texto em português, compartilhada entre o site e o pipeline (Node).

const PARADAS = new Set(
  `a o as os um uma uns umas de do da dos das dum duma em no na nos nas num numa por para pra pelo pela pelos pelas
   com sem sob sobre entre ate apos ante desde e ou mas nem que se como quando onde quem qual quais quanto porque pois
   ser sao foi era eram sera estar esta estao estava ter tem tinha ha havia haver seu sua seus suas meu minha teu tua
   ele ela eles elas isso isto aquilo esse essa esses essas este esta estes estas aquele aquela lhe lhes me te nos vos
   ao aos à às ja nao sim mais menos muito muita muitos muitas tambem so apenas mesmo cada todo toda todos todas outro
   outra outros outras tal tais the of eh é`.split(/\s+/).filter(Boolean)
);

export function normalizar(s) {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// Radicalização leve: só junta singular/plural, sem mexer em nomes próprios curtos.
export function radical(t) {
  if (t.length <= 3) return t;
  if (t.endsWith("oes") || t.endsWith("aes")) return t.slice(0, -3) + "ao";
  if (t.endsWith("ais") && t.length > 4) return t.slice(0, -2) + "l";
  if (t.endsWith("eis") && t.length > 4) return t.slice(0, -2) + "l";
  if (t.endsWith("ns")) return t.slice(0, -2) + "m";
  if (t.endsWith("res") || t.endsWith("zes")) return t.slice(0, -2);
  if (t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
  return t;
}

export function processarTermo(termo) {
  const t = normalizar(termo).replace(/[^a-z0-9]/g, "");
  if (t.length < 2 || PARADAS.has(t)) return null;
  return radical(t);
}

export function tokenizar(s) {
  return normalizar(s).split(/[^a-z0-9]+/).filter(Boolean);
}

// Tokens úteis (sem palavras vazias, já radicalizados).
export function termos(s) {
  return tokenizar(s).map(processarTermo).filter(Boolean);
}

// Chave canônica para comparar nomes: "Elfos Dourados" == "elfo dourado".
export function chave(s) {
  return termos(s).join(" ");
}

export const OPCOES_INDICE = {
  idField: "id",
  fields: ["t", "s"],
  storeFields: [],
  processTerm: processarTermo,
};

export const OPCOES_BUSCA = {
  boost: { s: 2.5 },
  prefix: (t) => t.length > 4,
  fuzzy: (t) => (t.length > 5 ? 0.15 : 0),
  combineWith: "OR",
};
