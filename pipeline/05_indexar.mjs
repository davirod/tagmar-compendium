// Monta o índice de busca (MiniSearch) sobre todos os trechos e grava site/data/indice.json.
// Usa as mesmas regras de normalização do site (site/js/texto.js).
// Uso: node pipeline/05_indexar.mjs
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import MiniSearch from "minisearch";
import { OPCOES_INDICE } from "../site/js/texto.js";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const pasta = join(raiz, "site", "data", "trechos");

const indice = new MiniSearch(OPCOES_INDICE);
let total = 0;
for (const arquivo of readdirSync(pasta).filter((a) => a.endsWith(".json"))) {
  const trechos = JSON.parse(readFileSync(join(pasta, arquivo), "utf8"));
  indice.addAll(trechos.map((t) => ({ id: t.id, t: t.t, s: t.s })));
  total += trechos.length;
}
const saida = JSON.stringify(indice);
writeFileSync(join(raiz, "site", "data", "indice.json"), saida);
console.log(`${total} trechos indexados, ${(saida.length / 1e6).toFixed(1)} MB`);
