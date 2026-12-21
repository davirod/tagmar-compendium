// Caderno do usuário: perguntas feitas ao Compendium e notas pessoais.
// Sempre guarda no navegador. Se o site tiver um projeto Supabase configurado (config.js) e a
// pessoa entrar, o caderno passa a ser sincronizado com a conta dela e aparece em outros aparelhos.
// Sem DOM: a tela (app.js) chama estas funções e escuta as mudanças.

import { SUPABASE_URL, SUPABASE_CHAVE_PUBLICA } from "./config.js";

const K_LOCAL = "tagmar.caderno";
const TABELA = "caderno_itens";
const ouvintes = new Set();

let itens = []; // { id, tipo: "pergunta" | "nota", verbete, titulo, corpo, modo, criado_em, atualizado_em }
let cliente = null;
let usuario = null;
let ultimoErro = "";

export const configurado = () => Boolean(SUPABASE_URL && SUPABASE_CHAVE_PUBLICA);
export const usuarioAtual = () => usuario;
export const erroDeSincronia = () => ultimoErro;
export const aoMudar = (f) => (ouvintes.add(f), () => ouvintes.delete(f));
const avisar = () => ouvintes.forEach((f) => f());

// As perguntas e notas ficam separadas por conta: o que foi escrito sem login é de "local".
const chaveLocal = () => `${K_LOCAL}.${usuario?.id || "local"}`;
function lerLocal(chave = chaveLocal()) {
  try {
    return JSON.parse(localStorage.getItem(chave) || "[]");
  } catch {
    return [];
  }
}
const gravarLocal = () => localStorage.setItem(chaveLocal(), JSON.stringify(itens));

const agora = () => new Date().toISOString();
const ordenar = () => itens.sort((a, b) => (b.atualizado_em || "").localeCompare(a.atualizado_em || ""));

export const perguntas = () => itens.filter((i) => i.tipo === "pergunta");
export const notas = (verbete) => itens.filter((i) => i.tipo === "nota" && (verbete === undefined || i.verbete === verbete));

async function remoto(operacao) {
  if (!cliente || !usuario) return;
  try {
    const { error } = await operacao(cliente.from(TABELA));
    ultimoErro = error ? error.message : "";
  } catch (e) {
    ultimoErro = e.message || String(e);
  }
  if (ultimoErro) avisar();
}

const linha = (i) => ({ id: i.id, user_id: usuario.id, tipo: i.tipo, verbete: i.verbete || null, titulo: i.titulo || "", corpo: i.corpo || "", modo: i.modo || null, criado_em: i.criado_em, atualizado_em: i.atualizado_em });

export function guardar(dados) {
  const existente = dados.id && itens.find((i) => i.id === dados.id);
  const item = existente
    ? Object.assign(existente, dados, { atualizado_em: agora() })
    : { id: crypto.randomUUID(), verbete: null, titulo: "", corpo: "", modo: null, criado_em: agora(), atualizado_em: agora(), ...dados };
  if (!existente) itens.push(item);
  ordenar();
  gravarLocal();
  avisar();
  remoto((t) => t.upsert(linha(item)));
  return item;
}

export function apagar(id) {
  itens = itens.filter((i) => i.id !== id);
  gravarLocal();
  avisar();
  remoto((t) => t.delete().eq("id", id));
}

// Ao entrar: o que foi escrito sem login sobe para a conta, e o que está na conta desce.
async function sincronizar() {
  const soltos = lerLocal(`${K_LOCAL}.local`);
  itens = lerLocal();
  const conhecidos = new Set(itens.map((i) => i.id));
  for (const i of soltos) if (!conhecidos.has(i.id)) itens.push(i);
  try {
    const { data, error } = await cliente.from(TABELA).select("*").order("atualizado_em", { ascending: false }).limit(2000);
    if (error) throw error;
    const remotos = new Map(data.map((r) => [r.id, r]));
    const subir = itens.filter((i) => !remotos.has(i.id) || (remotos.get(i.id).atualizado_em || "") < (i.atualizado_em || ""));
    if (subir.length) {
      const { error: e2 } = await cliente.from(TABELA).upsert(subir.map(linha));
      if (e2) throw e2;
    }
    const locais = new Map(itens.map((i) => [i.id, i]));
    for (const r of data) if (!locais.has(r.id) || (locais.get(r.id).atualizado_em || "") < (r.atualizado_em || "")) locais.set(r.id, r);
    itens = [...locais.values()];
    localStorage.removeItem(`${K_LOCAL}.local`);
    ultimoErro = "";
  } catch (e) {
    ultimoErro = e.message || String(e);
  }
  ordenar();
  gravarLocal();
  avisar();
}

async function trocarUsuario(novo) {
  if ((novo?.id || null) === (usuario?.id || null)) return;
  usuario = novo || null;
  if (usuario) await sincronizar();
  else {
    itens = lerLocal();
    ordenar();
    avisar();
  }
}

export async function iniciar() {
  itens = lerLocal();
  ordenar();
  if (!configurado()) return;
  try {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    cliente = createClient(SUPABASE_URL, SUPABASE_CHAVE_PUBLICA, { auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true } });
    const { data } = await cliente.auth.getSession();
    // a volta do link de entrada traz ?entrar=1&code=…; limpa a barra de endereços
    if (new URLSearchParams(location.search).has("entrar")) history.replaceState(null, "", location.pathname + location.hash);
    await trocarUsuario(data.session?.user);
    cliente.auth.onAuthStateChange((_evento, sessao) => setTimeout(() => trocarUsuario(sessao?.user), 0));
  } catch (e) {
    ultimoErro = e.message || String(e);
  }
}

const destino = () => `${location.origin}${location.pathname}?entrar=1`;

// Envia por e-mail um link de entrada (sem senha).
export async function entrarComEmail(email) {
  if (!cliente) throw new Error("O login ainda não está configurado neste site.");
  const { error } = await cliente.auth.signInWithOtp({ email, options: { emailRedirectTo: destino() } });
  if (error) throw new Error(error.message);
}

export async function entrarCom(provedor) {
  if (!cliente) throw new Error("O login ainda não está configurado neste site.");
  const { error } = await cliente.auth.signInWithOAuth({ provider: provedor, options: { redirectTo: destino() } });
  if (error) throw new Error(error.message);
}

export async function sair() {
  if (cliente) await cliente.auth.signOut();
  await trocarUsuario(null);
}

// Cópia de segurança em arquivo, para quem não usa login.
export const exportar = () => JSON.stringify({ versao: 1, exportado_em: agora(), itens }, null, 1);
export function importar(texto) {
  const dados = JSON.parse(texto);
  const novos = (dados.itens || []).filter((i) => i && i.id && (i.tipo === "pergunta" || i.tipo === "nota"));
  const conhecidos = new Set(itens.map((i) => i.id));
  let n = 0;
  for (const i of novos) {
    if (conhecidos.has(i.id)) continue;
    itens.push(i);
    remoto((t) => t.upsert(linha(i)));
    n++;
  }
  ordenar();
  gravarLocal();
  avisar();
  return n;
}
