"""Formatação dos verbetes para o texto formatado do Fantasy Grounds (usada por 14_fg_compendium.py).

O Fantasy Grounds divide a largura da tabela igualmente entre as colunas e a janela de um verbete é estreita:
tabela larga vira uma letra por linha. Por isso aqui nenhuma tabela passa de 10 unidades de largura, a ficha
de combate é partida em blocos e as tabelas largas viram fichas, uma por linha.
"""
import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path
from xml.sax.saxutils import escape

ATRIBUTOS = ("INT", "AUR", "CAR", "FOR", "FIS", "AGI", "PER")
CURTO = 90  # até aqui o campo é um "fato" de uma linha e sobe para o começo da ficha


def x(s):
    return escape(str(s), {'"': "&quot;"})


def chave(s):
    s = unicodedata.normalize("NFD", str(s)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def plano(v):
    if isinstance(v, list):
        return "; ".join(plano(i) for i in v)
    if isinstance(v, dict):
        return "; ".join(f"{a}: {plano(b)}" for a, b in v.items())
    return str(v)


def td(t, span=1, negrito=False):
    t = x(t)
    if negrito and t:
        t = f"<b>{t}</b>"
    return f'<td colspan="{span}">{t}</td>' if span > 1 else f"<td>{t}</td>"


def tr(*celulas):
    return "<tr>" + "".join(celulas) + "</tr>"


def lista(itens):
    itens = [str(i).strip() for i in itens if str(i).strip()]
    return "<list>" + "".join(f"<li>{x(i)}</li>" for i in itens) + "</list>" if itens else ""


def paragrafos(t):
    return "".join(f"<p>{x(l.strip())}</p>" for l in str(t).split("\n") if l.strip())


# ---------------------------------------------------------------- campos
def atributos(v):
    """'INT(2), AUR(4)…' com os sete atributos e mais nada vira uma tabela de sete colunas."""
    achados = re.findall(r"\b(INT|AUR|CAR|FOR|FIS|AGI|PER)\s*\(\s*([^()]{1,4}?)\s*\)", v)
    resto = re.sub(r"\b(INT|AUR|CAR|FOR|FIS|AGI|PER)\s*\(\s*[^()]{1,4}?\s*\)", "", v)
    if [a for a, _ in achados] != list(ATRIBUTOS) or re.sub(r"[\s,;.]", "", resto):
        return None
    return ("<table>" + tr(*(td(a, negrito=True) for a, _ in achados)) + tr(*(td(b) for _, b in achados)) + "</table>")


def campo(k, v):
    if isinstance(v, dict):
        linhas = "".join(tr(td(a, 2, True), td(plano(b), 3)) for a, b in v.items())
        return f"<p><b>{x(k)}</b></p><table>{linhas}</table>"
    if isinstance(v, list):
        if len(v) == 1:
            v = str(v[0])
        else:
            return f"<p><b>{x(k)}</b></p>" + lista(v)
    linhas = [l.strip() for l in str(v).split("\n") if l.strip()]
    if not linhas:
        return ""
    if chave(k) == "atributos" and len(linhas) == 1:
        t = atributos(linhas[0])
        if t:
            return f"<p><b>{x(k)}</b></p>{t}"
    return f"<p><b>{x(k)}:</b> {x(linhas[0])}</p>" + "".join(f"<p>{x(l)}</p>" for l in linhas[1:])


def e_curto(v):
    return not isinstance(v, (list, dict)) and len(str(v)) <= CURTO and "\n" not in str(v)


def niveis(nome, itens):
    """'Bola de Fogo 3: Causa…' -> tabela Nível | Efeito. Só quando quase tudo segue o padrão."""
    linhas, ok = [], 0
    for i in itens:
        m = re.match(r"^\s*(?:.{0,60}?\s)?(\d{1,2})\s*[:.–-]\s+(.+)$", str(i), re.S)
        if m:
            ok += 1
            linhas.append((m.group(1), m.group(2).strip()))
        else:
            linhas.append(("", str(i).strip()))
    if not itens or ok < 0.8 * len(itens):
        return None
    return ("<table>" + tr(td("Nível", 1, True), td("Efeito", 7, True))
            + "".join(tr(td(n, 1, True), td(t, 7)) for n, t in linhas) + "</table>")


def fatos(pares):
    """Até quatro fatos curtos lado a lado: uma linha de rótulos e uma de valores."""
    return "<table>" + tr(*(td(a, negrito=True) for a, _ in pares)) + tr(*(td(b) for _, b in pares)) + "</table>"


# ---------------------------------------------------------------- tabelas
COLUNAS = {"nome": "nome", "est": "est", "ef": "ef", "eh": "eh", "def": "def", "defesa": "def", "ataque": "atq",
           "tipo de ataque": "atq", "l": "l", "m": "m", "p": "p", "l0": "l", "m0": "m", "p0": "p", "100": "d100",
           "75": "d75", "50": "d50", "25": "d25", "rf": "rf", "rm": "rm", "moral": "moral", "mora": "moral",
           "karma": "karma", "vb": "vb", "l vb": "vb"}


def ficha_de_combate(t):
    """Ficha de 16 a 18 colunas -> por criatura: resistências em 4 colunas e os ataques em tabela própria."""
    cols = [COLUNAS.get(chave(c)) for c in t.get("colunas", [])]
    if not {"ef", "eh", "atq", "l", "d100"} <= set(cols):
        return None
    blocos = []
    for linha in t.get("linhas", []):
        d = {c: str(v).strip() for c, v in zip(cols, linha) if c}
        if d.get("nome") or not blocos:
            blocos.append({"d": d, "atq": []})
        if d.get("atq"):
            blocos[-1]["atq"].append(d)
    o = []
    for b in blocos:
        d = b["d"]
        if len(blocos) > 1 and d.get("nome"):
            o.append(f"<p><b>{x(d['nome'])}</b></p>")
        grupos = [[("Estágio", d.get("est")), ("Defesa", d.get("def")), ("EF", d.get("ef")), ("EH", d.get("eh"))],
                  [("RF", d.get("rf")), ("RM", d.get("rm")), ("Moral", d.get("moral")), ("Karma", d.get("karma"))]]
        linhas = ""
        for g in grupos:
            g = [(a, v) for a, v in g if v]
            if g:
                g += [("", "")] * (4 - len(g))
                linhas += tr(*(td(a, negrito=True) for a, _ in g)) + tr(*(td(v) for _, v in g))
        if linhas:
            o.append(f"<table>{linhas}</table>")
        if d.get("vb"):
            o.append(f"<p><b>Velocidade base:</b> {x(d['vb'])}</p>")
        if b["atq"]:
            o.append("<table>" + tr(td("Ataque", 3, True), *(td(c, negrito=True) for c in ("L", "M", "P", "100%", "75%", "50%", "25%")))
                     + "".join(tr(td(a["atq"], 3, True), td(a.get("l", "")), td(a.get("m", "")), td(a.get("p", "")),
                                  td(a.get("d100", "")), td(a.get("d75", "")), td(a.get("d50", "")), td(a.get("d25", "")))
                               for a in b["atq"]) + "</table>")
    return "".join(o)


def tabela(t, livros):
    titulo = t.get("titulo") or "Tabela"
    if t.get("sem_titulo"):
        return tabela_solta(t)
    fonte = f"<p><i>{x(livros[t['l']]['titulo'])}, p. {t.get('p', '?')}</i></p>" if t.get("l") in livros else ""
    ficha = ficha_de_combate(t)
    if ficha:
        legenda = "<p><i>L, M, P: coluna de ataque contra defesa leve, média e pesada. 100% a 25%: dano.</i></p>"
        return f"<h>{x(titulo)}</h>{ficha}{legenda}{fonte}"
    cols = [str(c).strip() for c in t.get("colunas", [])]
    linhas = [[str(c).strip() for c in l] for l in t.get("linhas", [])]
    if len(cols) <= 4:
        o = "<table>" + tr(*(td(c, negrito=True) for c in cols)) + "".join(tr(*(td(c) for c in l)) for l in linhas) + "</table>"
        return f"<p><b>{x(titulo)}</b></p>{o}{fonte}"
    # tabela larga: uma ficha por linha, "coluna: valor"
    o = []
    for l in linhas:
        pares = [(c, v) for c, v in zip(cols, l) if v]
        if not pares:
            continue
        o.append(f"<p><b>{x(pares[0][1])}</b></p>" + lista(f"{c}: {v}" if c else v for c, v in pares[1:]))
    return f"<p><b>{x(titulo)}</b></p>{''.join(o)}{fonte}"


def tabela_solta(t):
    """Tabela do texto do livro, já com título no parágrafo anterior."""
    ficha = ficha_de_combate(t)
    if ficha:
        return ficha
    cols = [str(c).strip() for c in t.get("colunas", [])]
    linhas = [[str(c).strip() for c in l] for l in t.get("linhas", [])]
    if len(cols) <= 4:
        return "<table>" + tr(*(td(c, negrito=True) for c in cols)) + "".join(tr(*(td(c) for c in l)) for l in linhas) + "</table>"
    o = []
    for l in linhas:
        pares = [(c, v) for c, v in zip(cols, l) if v]
        if pares:
            o.append(f"<p><b>{x(pares[0][1])}</b></p>" + lista(f"{c}: {v}" if c else v for c, v in pares[1:]))
    return "".join(o)


# ---------------------------------------------------------------- fichas jogáveis dos módulos oficiais
class Oficiais:
    """Liga verbetes aos registros jogáveis dos módulos oficiais (lista em fg_oficiais.json)."""
    LISTAS_DO_TIPO = {"criatura": ("npc",), "magia": ("magias",), "item": ("item",), "raca": ("racas",),
                      "profissao": ("profissoes", "especializacoes"),
                      "regra": ("habilidade", "tecnicas_combate", "caracterizacoes")}

    def __init__(self, todas_as_entidades):
        arq = Path(__file__).resolve().parent / "fg_oficiais.json"
        self.registros = json.load(open(arq, encoding="utf-8")) if arq.exists() else []
        self.por_nome = defaultdict(list)
        for r in self.registros:
            self.por_nome[(r["l"], chave(r["n"]))].append(r)
        self.nomes_criatura = {chave(n) for e in todas_as_entidades if e["tipo"] == "criatura"
                               for n in [e["nome"]] + (e.get("aliases") or [])}

    @staticmethod
    def link(r, rotulo):
        return f'<link class="{r["c"]}" recordname="{x(r["r"])}@{x(r["m"])}">{x(rotulo)}</link>'

    def de(self, e):
        achados = []
        proprios = [chave(n) for n in [e["nome"]] + (e.get("aliases") or [])]
        nomes = proprios + [n[:-1] for n in proprios if n.endswith("s")] + [n + "s" for n in proprios]
        for lst in self.LISTAS_DO_TIPO.get(e["tipo"], ()):
            for n in nomes:
                achados += self.por_nome.get((lst, n), [])
        if e["tipo"] == "criatura":
            # variações ("Águia Gigante Comum"): começa com o nome do verbete e nenhum verbete tem nome mais próximo
            for r in self.registros:
                if r["l"] != "npc":
                    continue
                n = chave(r["n"])
                for meu in proprios:
                    if n.startswith(meu + " ") and n not in self.nomes_criatura and not any(
                            n.startswith(o2 + " ") and len(o2) > len(meu) for o2 in self.nomes_criatura):
                        achados.append(r)
        vistos, saida = set(), []
        for r in achados:
            if (r["m"], r["r"]) not in vistos:
                vistos.add((r["m"], r["r"]))
                saida.append(r)
        return saida[:10]

    def bloco(self, e):
        rs = self.de(e)
        if not rs:
            return ""
        return "<linklist>" + "".join(self.link(r, f"{r['n']} · ficha jogável ({r['m'].replace('Tagmar - ', '')})") for r in rs) + "</linklist>"

    def pericias(self, k, v):
        """'Seguir Trilhas(19), Esquiva(12)' -> cada uma abre a ficha oficial da habilidade ou técnica."""
        itens = [i.strip() for i in re.split(r",\s*(?![^()]*\))", v) if i.strip()]
        ligados, soltos = [], []
        for i in itens:
            nome = re.sub(r"\s*\(.*$", "", i).strip()
            r = (self.por_nome.get(("habilidade", chave(nome))) or self.por_nome.get(("tecnicas_combate", chave(nome))) or [None])[0]
            valor = re.search(r"\(([^()]*)\)\s*$", i)
            if r:
                ligados.append(self.link(r, nome + (f" {valor.group(1)}" if valor else "")))
            else:
                soltos.append(i)
        if len(ligados) < 2 or len(soltos) > len(ligados):
            return None
        return (f"<p><b>{x(k)}</b></p><linklist>{''.join(ligados)}</linklist>"
                + (f"<p>{x(', '.join(soltos))}</p>" if soltos else ""))


# ---------------------------------------------------------------- verbete inteiro
def campos(e, reservado, ligar_pericias=None):
    """Os campos do verbete: fatos curtos primeiro, depois listas, tabelas e textos longos."""
    cs = [(k, v) for k, v in (e.get("campos") or {}).items() if not reservado.match(k) and k != "Fonte"]
    o = []
    if e["tipo"] == "magia":
        trio = [(k, v) for k, v in cs if chave(k) in ("evocacao", "alcance", "duracao") and len(str(v)) <= 40 and e_curto(v)]
        if len(trio) == 3:
            o.append(fatos(trio))
            cs = [c for c in cs if c not in trio]
    especiais = ("atributos", "habilidades", "tecnicas de combate")
    curtos = [(k, v) for k, v in cs if e_curto(v) and chave(k) not in especiais]
    longos = [(k, v) for k, v in cs if (k, v) not in curtos]
    o += [campo(k, v) for k, v in curtos]
    for k, v in longos:
        if isinstance(v, list) and chave(k) in ("efeitos por nivel", "niveis"):
            t = niveis(e["nome"], v)
            if t:
                o.append(f"<p><b>{x(k)}</b></p>{t}")
                continue
        if ligar_pericias and chave(k) in ("habilidades", "tecnicas de combate") and isinstance(v, str):
            t = ligar_pericias(k, v)
            if t:
                o.append(t)
                continue
        o.append(campo(k, v))
    return "".join(o)
