"""Gera um módulo do Fantasy Grounds (ruleset Tagmar) a partir de um livro do Compendium.

  python -P pipeline/13_fantasygrounds.py 038 --mapa "fontes/pdf/052 - Mapa do O Império.png"

Sai em saida/fantasygrounds/Tagmar - <título>.mod, no mesmo formato dos módulos
"Tagmar - Livro dos Reinos" etc.: o livro como manual navegável (um capítulo por seção),
mais os verbetes do grafo como registros de Local e de História, ligados à página do livro.

O texto do manual é o do PDF oficial. Os resumos dos verbetes foram escritos por IA a
partir do livro e vão marcados assim dentro do módulo.
"""
import argparse
import io
import json
import re
import zipfile
from collections import defaultdict
from pathlib import Path
from xml.sax.saxutils import escape
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
import fg_formato  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / "saida" / "fantasygrounds"
LOCAIS = {"reino": "Reino", "regiao": "Região", "cidade": "Cidade", "local": "Local"}
HISTORIAS = {
    "personagem": "Personagens", "organizacao": "Organizações", "povo": "Povos", "evento": "Eventos",
    "divindade": "Divindades", "conceito": "Conceitos", "criatura": "Criaturas", "item": "Itens",
    "raca": "Raças", "profissao": "Profissões", "magia": "Magias", "regra": "Regras",
}
LICENCA = (
    "{titulo}\n\nMaterial do Projeto Tagmar, derivado de “Tagmar – RPG de Aventura Medieval” © 1991, de Marcelo "
    "Rodrigues, Ygor Moraes Esteves da Silva, Julio Augusto Cezar Junior e Leonardo Nahoum Pache de Faria. "
    "Adaptação digital para Fantasy Grounds. Distribuição gratuita sob CC BY-NC-SA 3.0 Brasil. "
    "https://creativecommons.org/licenses/by-nc-sa/3.0/br/\nhttps://tagmar.com.br/LicenciamentoUsado.aspx\n\n"
    "Projeto Tagmar — {titulo}, {versao}. Autores e condições na página Créditos. Módulo gerado automaticamente "
    "pelo Compendium de Tagmar (https://davirod.github.io/tagmar-compendium/) a partir do PDF oficial; os resumos "
    "dos verbetes foram escritos por IA e não fazem parte do livro. www.tagmar.com.br\n"
)


def x(s):
    return escape(str(s), {'"': "&quot;"})


def num(n):
    return f"id-{n:05d}"


def texto_formatado(t, titulo_secao=""):
    """Texto dos trechos (linhas, '## títulos', '• itens', tabelas em markdown) -> formattedtext."""
    saida, tabela, itens = [], [], []

    def fecha_itens():
        if itens:
            saida.append(fg_formato.lista(itens))
            itens.clear()

    def fecha_tabela():
        if not tabela:
            return
        linhas = [[c.strip() for c in l.strip().strip("|").split("|")] for l in tabela if not re.fullmatch(r"[\s|:-]+", l)]
        cheias = [[c for c in l if c] for l in linhas]
        if len({len(l) for l in cheias}) == 1:  # células vazias desencontradas: só sobra de extração
            linhas = cheias
        usadas = [i for i in range(max(map(len, linhas))) if any(i < len(l) and l[i] for l in linhas)]
        grade = [[l[i] if i < len(l) else "" for i in usadas] for l in linhas]
        # mesmas regras do Compendium: ficha de combate em blocos, tabela larga vira uma ficha por linha
        saida.append(fg_formato.tabela_solta({"colunas": grade[0], "linhas": grade[1:]}))
        tabela.clear()

    for linha in t.split("\n"):
        linha = linha.strip()
        if linha.startswith("|"):
            tabela.append(linha)
            continue
        fecha_tabela()
        if not re.match(r"[•*]\s", linha):
            fecha_itens()
        if not linha:
            continue
        if re.match(r"[•*]\s", linha):
            itens.append(linha[1:].strip())
        elif linha.startswith("#"):
            h = linha.lstrip("# ").strip()
            if h and h != titulo_secao:
                saida.append(f"<h>{x(h)}</h>")
        elif linha.startswith("Tabela:"):
            saida.append(f"<p><b>{x(linha)}</b></p>")
        else:
            saida.append(f"<p>{x(linha)}</p>")
    fecha_tabela()
    fecha_itens()
    return "\n".join(saida)


def palavras_chave(*textos):
    vistas, saida = set(), []
    for p in re.findall(r"[a-zà-ÿ][a-zà-ÿ'-]{3,}", " ".join(textos).lower()):
        if p not in vistas:
            vistas.add(p)
            saida.append(p)
    return " ".join(saida[:120])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("livro", help="id do livro no Compendium, p. ex. 038")
    ap.add_argument("--mapa", help="imagem de mapa para incluir no módulo")
    a = ap.parse_args()

    livros = json.load(open(RAIZ / "site/data/livros.json", encoding="utf-8"))
    livro = next(l for l in livros if l["id"] == a.livro)
    titulo = livro["titulo"]
    modulo = f"Tagmar - {titulo}"
    versao = livro.get("versao", {}).get("rotulo", "")
    trechos = json.load(open(RAIZ / f"site/data/trechos/{a.livro}.json", encoding="utf-8"))
    grafo = json.load(open(RAIZ / "site/data/grafo.json", encoding="utf-8"))

    # ---- páginas do manual: uma por seção do livro, na ordem em que aparecem
    paginas, por_secao = [], {}
    tabelas = [t for t in trechos if ":T" in t["id"]]
    for t in trechos:
        if ":T" in t["id"]:
            continue
        s = t["s"] or "Créditos"
        if s not in por_secao:
            por_secao[s] = {"secao": s, "trechos": [], "ini": t["p"][0], "fim": t["p"][-1]}
            paginas.append(por_secao[s])
        por_secao[s]["trechos"].append(t["t"])
        por_secao[s]["fim"] = max(por_secao[s]["fim"], t["p"][-1])
    for t in tabelas:  # cada tabela vai para a seção que cobre a página dela
        alvo = next((p for p in paginas if p["ini"] <= t["p"][0] <= p["fim"]), paginas[-1])
        alvo["trechos"].append(t["t"])
    sobre = {"secao": "Sobre esta adaptação", "ini": 0, "fim": 0, "trechos": [
        f"Este módulo traz o livro {titulo} ({versao}), do Projeto Tagmar, para o Fantasy Grounds.\n"
        "O texto do manual é o do PDF oficial, extraído automaticamente pelo Compendium de Tagmar e dividido pelas seções do livro. "
        "Pode haver falhas de extração (quebras de linha, tabelas, hifenização): na dúvida, vale o PDF em www.tagmar.com.br.\n"
        "## Verbetes\n"
        "Os registros de Locais e de História deste módulo são resumos escritos por IA a partir do livro. Não fazem parte do texto oficial; "
        "cada um aponta a página do livro de onde saiu, para conferência.\n"
        "## Licença\n"
        "Distribuição gratuita, não comercial, sob CC BY-NC-SA 3.0 Brasil, a mesma do livro."]}
    paginas.insert(1 if paginas and paginas[0]["secao"] == "Créditos" else 0, sobre)
    for n, p in enumerate(paginas, 2):  # a página 1 é o sumário
        p["id"] = n
        p["capitulo"], _, resto = p["secao"].partition(" › ")
        p["nome"] = resto or p["capitulo"]
    capitulos = []
    for p in paginas:
        cap = p["capitulo"] if re.match(r"\d", p["capitulo"]) else "Apresentação"
        if not capitulos or capitulos[-1][0] != cap:
            capitulos.append((cap, []))
        capitulos[-1][1].append(p)

    def ref_pagina(n):
        return f"reference.refmanualdata.{num(n)}@{modulo}"

    def pagina_do_livro(pg):
        alvo = [p for p in paginas if p["ini"] and p["ini"] <= pg <= p["fim"]]
        return min(alvo, key=lambda p: p["fim"] - p["ini"]) if alvo else None

    # ---- verbetes do grafo que citam este livro
    ents = [e for e in grafo["entidades"] if any(f["l"] == a.livro for f in e.get("fontes", []))]
    locais = sorted((e for e in ents if e["tipo"] in LOCAIS), key=lambda e: e["nome"].lower())
    historias = sorted((e for e in ents if e["tipo"] in HISTORIAS), key=lambda e: e["nome"].lower())
    caminho = {}
    for n, e in enumerate(locais, 1):
        caminho[e["id"]] = ("location", f"location.{num(n)}@{modulo}")
    for n, e in enumerate(historias, 1):
        caminho[e["id"]] = ("encounter", f"encounter.{num(n)}@{modulo}")
    nomes = {e["id"]: e["nome"] for e in ents}
    vizinhos = defaultdict(list)
    for r in grafo["relacoes"]:
        if r["de"] in caminho and r["para"] in caminho:
            vizinhos[r["de"]].append(r["para"])
            vizinhos[r["para"]].append(r["de"])

    oficiais = fg_formato.Oficiais(grafo["entidades"])
    livros_por_id = {l["id"]: l for l in json.load(open(RAIZ / "site/data/livros.json", encoding="utf-8"))}
    SEM_RESERVA = re.compile(r"$^")

    def corpo_verbete(e):
        rotulo = (LOCAIS.get(e["tipo"]) or grafo["tipos"][e["tipo"]]["rotulo"])
        partes = [f"<p><b>{x(rotulo)}</b>" + (f" · também: {x(', '.join(e['aliases']))}" if e.get("aliases") else "") + "</p>",
                  oficiais.bloco(e), fg_formato.paragrafos(e.get("resumo", "")),
                  fg_formato.campos(e, SEM_RESERVA, oficiais.pericias)]  # módulo só do mestre: segredos entram
        partes += [fg_formato.tabela(t, livros_por_id) for t in e.get("tabelas") or [] if t.get("l") == a.livro]
        links = []
        for pg in sorted({f["p"] for f in e["fontes"] if f["l"] == a.livro and f.get("p")}):
            p = pagina_do_livro(pg)
            if p:
                links.append(f'<link class="story_book_page_advanced" recordname="{x(ref_pagina(p["id"]))}">{x(titulo)}, p. {pg} · {x(p["nome"])}</link>')
        if links:
            partes.append("<h>No livro</h><linklist>" + "".join(dict.fromkeys(links)) + "</linklist>")
        viz = sorted(dict.fromkeys(vizinhos[e["id"]]), key=lambda i: nomes[i].lower())[:14]
        if viz:
            partes.append("<h>Ligações</h><linklist>" + "".join(
                f'<link class="{caminho[i][0]}" recordname="{x(caminho[i][1])}">{x(nomes[i])}</link>' for i in viz) + "</linklist>")
        partes.append("<p><i>Resumo do Compendium de Tagmar, escrito por IA a partir do livro. Confira na página indicada.</i></p>")
        return "\n".join(partes)

    # ---- db.xml
    o = ["<?xml version='1.0' encoding='utf-8'?>", '<root version="5.1" dataversion="20251111" release="CoreRPG:7">',
         '<reference static="true">', "<refmanualdata>"]

    def bloco_pagina(n, nome, corpo):
        o.append(f'<{num(n)}><name type="string">{x(nome)}</name><blocks><id-00001><blocktype type="string">singletext</blocktype>'
                 f'<order type="number">1</order><text type="formattedtext">\n{corpo}\n</text></id-00001></blocks></{num(n)}>')

    sumario = [f"<h>{x(titulo)}</h>", f"<p>Projeto Tagmar · {x(versao)}</p>"]
    if a.mapa:
        sumario.append(f'<linklist><link class="imagewindow" recordname="image.mapa@{x(modulo)}">Mapa de {x(titulo)}</link></linklist>')
    sumario.append("<h>Capítulos</h><linklist>" + "".join(
        f'<link class="story_book_page_advanced" recordname="{x(ref_pagina(ps[0]["id"]))}">{x(cap)}</link>' for cap, ps in capitulos) + "</linklist>")
    bloco_pagina(1, "Sumário", "\n".join(sumario))
    for p in paginas:
        onde = f"<p>{x(titulo)} · p. {p['ini']}" + (f"–{p['fim']}" if p["fim"] != p["ini"] else "") + "</p>\n" if p["ini"] else ""
        bloco_pagina(p["id"], p["nome"], onde + texto_formatado("\n".join(p["trechos"]), p["nome"]))
    o.append("</refmanualdata>")

    o.append("<refmanualindex><chapters>")
    todos = [("Apresentação", [{"id": 1, "nome": "Sumário", "trechos": [titulo]}])] + capitulos
    if capitulos and capitulos[0][0] == "Apresentação":
        todos = [("Apresentação", todos[0][1] + capitulos[0][1])] + capitulos[1:]
    for nc, (cap, ps) in enumerate(todos, 1):
        o.append(f'<{num(nc)}><name type="string">{x(cap)}</name><order type="number">{nc}</order><subchapters><id-00001>'
                 f'<name type="string">{x(cap)}</name><order type="number">1</order><refpages>')
        for npg, p in enumerate(ps, 1):
            o.append(f'<{num(npg)}><name type="string">{x(p["nome"])}</name><order type="number">{npg}</order>'
                     f'<listlink type="windowreference"><class>story_book_page_advanced</class><recordname>reference.refmanualdata.{num(p["id"])}</recordname></listlink>'
                     f'<keywords type="string">{x(palavras_chave(cap, p["nome"], *p["trechos"]))}</keywords></{num(npg)}>')
        o.append(f"</refpages></id-00001></subchapters></{num(nc)}>")
    o.append("</chapters></refmanualindex></reference>")

    if a.mapa:
        o.append(f'<image static="true"><mapa><name type="string">Mapa de {x(titulo)}</name><image type="image"><layers><layer>'
                 "<name>mapa.jpg</name><id>0</id><parentid>-1</parentid><type>image</type><bitmap>images/mapa.jpg</bitmap></layer></layers>"
                 "<allowplayerdrawing>on</allowplayerdrawing></image></mapa></image>")

    o.append('<location static="true">')
    for tipo, rotulo in LOCAIS.items():
        grupo = [e for e in locais if e["tipo"] == tipo]
        if grupo:
            o.append(f'<category name="{x(titulo)} · {x(rotulo)}">')
            for e in grupo:
                tag = caminho[e["id"]][1].split("@")[0].split(".")[1]
                o.append(f'<{tag}><name type="string">{x(e["nome"])}</name><type type="string">{x(rotulo)}</type>'
                         f'<text type="formattedtext">\n{corpo_verbete(e)}\n</text></{tag}>')
            o.append("</category>")
    o.append("</location>")

    o.append('<encounter static="true">')
    for tipo, rotulo in HISTORIAS.items():
        grupo = [e for e in historias if e["tipo"] == tipo]
        if grupo:
            o.append(f'<category name="{x(titulo)} · {x(rotulo)}">')
            for e in grupo:
                tag = caminho[e["id"]][1].split("@")[0].split(".")[1]
                o.append(f'<{tag}><name type="string">{x(e["nome"])}</name><text type="formattedtext">\n{corpo_verbete(e)}\n</text></{tag}>')
            o.append("</category>")
    o.append("</encounter>")

    chave = "tagmar_" + re.sub(r"[^a-z0-9]+", "_", titulo.lower().encode("ascii", "ignore").decode()).strip("_") + "_compendium"

    def entrada(tag, nome, tipo):
        return (f'<{tag}><name type="string">{x(nome)}</name><librarylink type="windowreference"><class>reference_list</class>'
                f'<recordname>..</recordname></librarylink><recordtype type="string">{tipo}</recordtype></{tag}>')

    o.append(f'<library><{chave} static="true"><categoryname type="string">Tagmar</categoryname><name type="string">Tagmar: {x(titulo)}</name><entries>'
             f'<story_book><name type="string">{x(titulo)}</name><librarylink type="windowreference"><class>reference_manual</class>'
             "<recordname>reference.refmanualindex</recordname></librarylink></story_book>")
    if a.mapa:
        o.append(entrada("image", "Mapa", "image"))
    o.append(entrada("location", f"Locais ({len(locais)})", "location"))
    o.append(entrada("story", f"Personagens, organizações e mais ({len(historias)})", "story"))
    o.append(f"</entries></{chave}></library></root>")
    db = "\n".join(o)

    import xml.etree.ElementTree as ET
    ET.fromstring(db)  # falha aqui se o XML saiu malformado

    definicao = ("<?xml version='1.0' encoding='utf-8'?>\n"
                 '<root version="5.1" dataversion="20251111" release="CoreRPG:7">\n'
                 f"  <name>{x(modulo)}</name>\n  <displayname>Tagmar: {x(titulo)}</displayname>\n  <category>Tagmar</category>\n"
                 "  <author>Projeto Tagmar · adaptação: Compendium de Tagmar</author>\n  <ruleset>TagmarRPG</ruleset>\n</root>\n")

    SAIDA.mkdir(parents=True, exist_ok=True)
    destino = SAIDA / f"{modulo}.mod"
    with zipfile.ZipFile(destino, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("definition.xml", definicao)
        z.writestr("db.xml", db)
        z.writestr("LICENCA.txt", LICENCA.format(titulo=titulo, versao=versao))
        if a.mapa:
            from PIL import Image
            Image.MAX_IMAGE_PIXELS = None
            im = Image.open(a.mapa).convert("RGB")
            b = io.BytesIO()
            im.save(b, "JPEG", quality=86)
            z.writestr("images/mapa.jpg", b.getvalue(), zipfile.ZIP_STORED)
            mini = im.copy()
            mini.thumbnail((256, 256))
            b = io.BytesIO()
            mini.save(b, "PNG")
            z.writestr("thumbnail.png", b.getvalue())
    print(f"{destino} · {destino.stat().st_size / 1e6:.1f} MB")
    print(f"  manual: {len(paginas) + 1} páginas em {len(todos)} capítulos · locais: {len(locais)} · histórias: {len(historias)}")


if __name__ == "__main__":
    main()
