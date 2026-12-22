"""Gera o módulo "Tagmar - Compendium" para o Fantasy Grounds (ruleset Tagmar): o grafo inteiro.

  python -P pipeline/14_fg_compendium.py     (-P por causa do Pillow, usado só para o mapa)

Cada verbete do grafo vira um registro pesquisável (Locais para lugares, História para o resto),
com o resumo, os campos, as tabelas, as fontes e as LIGAÇÕES com os outros verbetes, clicáveis.
Um manual-índice lista tudo por tipo e letra.

Saem dois arquivos em saida/fantasygrounds/:
  Tagmar - Compendium.mod            para mestre e jogadores (sem segredos nem rumores)
  Tagmar - Compendium do Mestre.mod  só para o mestre: os segredos e rumores, ligados ao verbete

Os resumos foram escritos por IA a partir dos livros; cada registro cita livro e página.
"""
import json
import re
import unicodedata
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from xml.sax.saxutils import escape
import xml.etree.ElementTree as ET

RAIZ = Path(__file__).resolve().parent.parent
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
import fg_busca_ext  # noqa: E402
import fg_formato  # noqa: E402
SAIDA = RAIZ / "saida" / "fantasygrounds"
MOD = "Tagmar - Compendium"
MOD_MESTRE = "Tagmar - Compendium do Mestre"
LOCAIS = ("reino", "regiao", "cidade", "local")
PLURAL = {
    "raca": "Raças", "povo": "Povos", "criatura": "Criaturas", "reino": "Reinos", "regiao": "Regiões", "cidade": "Cidades",
    "local": "Locais", "divindade": "Divindades", "organizacao": "Organizações", "personagem": "Personagens",
    "profissao": "Profissões", "magia": "Magias", "item": "Itens", "evento": "Eventos", "regra": "Regras",
    "conceito": "Conceitos", "obra": "Aventuras e contos",
}
MAX_LIGACOES = 40
RESERVADO = re.compile(r"^(segredos?|rumor(es)?)\b", re.I)
LICENCA = (
    "{nome}\n\nMaterial derivado dos livros do Projeto Tagmar (www.tagmar.com.br), por sua vez derivados de “Tagmar – RPG de "
    "Aventura Medieval” © 1991, de Marcelo Rodrigues, Ygor Moraes Esteves da Silva, Julio Augusto Cezar Junior e Leonardo Nahoum "
    "Pache de Faria. Distribuição gratuita, não comercial, sob CC BY-NC-SA 3.0 Brasil. "
    "https://creativecommons.org/licenses/by-nc-sa/3.0/br/\n\n"
    "Os verbetes são resumos escritos por IA a partir dos livros oficiais, com a indicação de livro e página para conferência. "
    "Não são texto oficial. Gerado pelo Compendium de Tagmar: https://davirod.github.io/tagmar-compendium/\n"
)


def x(s):
    return escape(str(s), {'"': "&quot;"})


def num(n):
    return f"id-{n:05d}"


def sem_acento(s):
    return unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode()


paragrafos, campo, tabela = fg_formato.paragrafos, fg_formato.campo, fg_formato.tabela


MAPA_ZIP = RAIZ / "fontes/pdf/015 - Mapa do O Mundo Conhecido.zip"
MAPA_LARGURA = 5025  # metade do original: nítido até as cidades e ainda leve para o Fantasy Grounds


def dados_mapa_altura(jpg):
    import io
    from PIL import Image
    return Image.open(io.BytesIO(jpg)).height


def mapa_do_mundo():
    """(bytes do JPG, fator de redução) do mapa oficial, ou None sem o arquivo ou sem o Pillow. Guarda em saida/."""
    cache = SAIDA / "_mapa_mundo.jpg"
    try:
        from PIL import Image
    except ImportError:
        print("  mapa: sem o Pillow (rode com python -P); o módulo sai sem o mapa")
        return None
    Image.MAX_IMAGE_PIXELS = None
    largura_original = json.load(open(RAIZ / "site/mapa/mapa.json"))["largura"]
    if not cache.exists():
        if not MAPA_ZIP.exists():
            print("  mapa: falta", MAPA_ZIP.name, "(baixe com pipeline/02_baixar.py); o módulo sai sem o mapa")
            return None
        import io
        z = zipfile.ZipFile(MAPA_ZIP)
        im = Image.open(io.BytesIO(z.read(z.infolist()[0]))).convert("RGB")
        im = im.resize((MAPA_LARGURA, round(im.height * MAPA_LARGURA / im.width)), Image.LANCZOS)
        SAIDA.mkdir(parents=True, exist_ok=True)
        im.save(cache, quality=82, optimize=True, progressive=True)
    return cache.read_bytes(), MAPA_LARGURA / largura_original


TAMANHO_PINO = {"reino": 48, "cidade": 32, "regiao": 32, "local": 32}  # em pixels do mapa de 5025 de largura
ACIMA_DO_NOME = {"reino": 68, "cidade": 36, "regiao": 36, "local": 36}  # o ponto do mapa é o centro do nome escrito
CORES_PINO = {"reino": "#b3261e", "cidade": "#f2b705", "regiao": "#2e7d32", "local": "#6a3fb5"}


def icone_pino(cor):
    """PNG 100x100 de um botão redondo com aro escuro, legível sobre qualquer parte do mapa."""
    import io
    from PIL import Image, ImageDraw
    im = Image.new("RGBA", (400, 400))
    d = ImageDraw.Draw(im)
    d.ellipse((16, 16, 384, 384), fill="#1b1410")
    d.ellipse((48, 48, 352, 352), fill="#fff8e7")
    d.ellipse((96, 96, 304, 304), fill=cor)
    b = io.BytesIO()
    im.resize((100, 100), Image.LANCZOS).save(b, "PNG")
    return b.getvalue()


def empacotar(nome, arquivo_db, db, exibicao, extras=None):
    ET.fromstring(db)  # falha aqui se o XML saiu malformado
    definicao = ("<?xml version='1.0' encoding='utf-8'?>\n"
                 '<root version="5.1" dataversion="20251111" release="CoreRPG:7">\n'
                 f"  <name>{x(nome)}</name>\n  <displayname>{x(exibicao)}</displayname>\n  <category>Tagmar</category>\n"
                 "  <author>Compendium de Tagmar, a partir dos livros do Projeto Tagmar</author>\n  <ruleset>TagmarRPG</ruleset>\n</root>\n")
    SAIDA.mkdir(parents=True, exist_ok=True)
    destino = SAIDA / f"{nome}.mod"
    with zipfile.ZipFile(destino, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("definition.xml", definicao)
        z.writestr(arquivo_db, db)
        z.writestr("LICENCA.txt", LICENCA.format(nome=exibicao))
        for caminho_no_zip, dados in (extras or {}).items():
            z.writestr(zipfile.ZipInfo(caminho_no_zip), dados)  # imagem já comprimida: guarda sem recomprimir
    return destino


def main():
    grafo = json.load(open(RAIZ / "site/data/grafo.json", encoding="utf-8"))
    livros = {l["id"]: l for l in json.load(open(RAIZ / "site/data/livros.json", encoding="utf-8"))}
    tipos = grafo["tipos"]
    ents = sorted(grafo["entidades"], key=lambda e: sem_acento(e["nome"]).lower())
    por_id = {e["id"]: e for e in ents}

    # ---- onde fica cada verbete: location.<id> ou encounter.<id>
    caminho, n_loc, n_his = {}, 0, 0
    for e in ents:
        if e["tipo"] in LOCAIS:
            n_loc += 1
            caminho[e["id"]] = ("location", f"location.{num(n_loc)}")
        else:
            n_his += 1
            caminho[e["id"]] = ("encounter", f"encounter.{num(n_his)}")

    def link(i, rotulo=None):
        classe, rec = caminho[i]
        e = por_id[i]
        return f'<link class="{classe}" recordname="{rec}@{x(MOD)}">{x(rotulo or e["nome"])} · {x(tipos[e["tipo"]]["rotulo"])}</link>'

    # ---- ligações: mesmo rótulo do site ("fica em" / "← fica em")
    ligacoes = defaultdict(lambda: defaultdict(list))
    for r in grafo["relacoes"]:
        if r["de"] in por_id and r["para"] in por_id:
            rot = r["tipo"].replace("_", " ")
            ligacoes[r["de"]][rot].append(r["para"])
            ligacoes[r["para"]]["← " + rot].append(r["de"])

    # ---- fichas jogáveis dos módulos oficiais (lista tirada por pipeline/fg_oficiais.py)
    of = fg_formato.Oficiais(ents)
    oficiais_de, link_oficial, pericias = of.de, of.link, of.pericias

    def fonte(f):
        l = livros.get(f["l"])
        if not l:
            return None
        v = (l.get("versao") or {}).get("rotulo")
        return f"{l['titulo']}" + (f", p. {f['p']}" if f.get("p") else "") + (f" ({v})" if v else "")

    def corpo(e):
        o = [f"<p><b>{x(tipos[e['tipo']]['rotulo'])}</b>" + (f" · também: {x(', '.join(e['aliases']))}" if e.get("aliases") else "") + "</p>"]
        jogaveis = oficiais_de(e)
        if jogaveis:
            o.append("<linklist>" + "".join(link_oficial(r, f"{r['n']} · ficha jogável ({r['m'].replace('Tagmar - ', '')})") for r in jogaveis) + "</linklist>")
        o.append(paragrafos(e.get("resumo", "")))
        o.append(fg_formato.campos(e, RESERVADO, pericias))
        for t in e.get("tabelas") or []:
            o.append(tabela(t, livros))
        grupos = ligacoes.get(e["id"])
        if grupos:
            total = sum(len(set(v)) for v in grupos.values())
            o.append(f"<h>Ligações ({total})</h>")
            for rot in sorted(grupos, key=lambda r: (r.startswith("←"), r)):
                ids = sorted(dict.fromkeys(grupos[rot]), key=lambda i: sem_acento(por_id[i]["nome"]).lower())
                o.append(f"<p><b>{x(rot)}</b>" + (f" ({len(ids)}; mostrando {MAX_LIGACOES})" if len(ids) > MAX_LIGACOES else "") + "</p>")
                o.append("<linklist>" + "".join(link(i) for i in ids[:MAX_LIGACOES]) + "</linklist>")
        fs = list(dict.fromkeys(filter(None, (fonte(f) for f in e.get("fontes", [])))))
        if fs:
            o.append("<h>Nos livros</h>" + fg_formato.lista(fs[:12]))
        o.append("<p><i>Resumo do Compendium de Tagmar, escrito por IA a partir dos livros. Confira na fonte indicada.</i></p>")
        return "".join(o)

    cabeca = ["<?xml version='1.0' encoding='utf-8'?>", '<root version="5.1" dataversion="20251111" release="CoreRPG:7">']
    o = list(cabeca)

    # ---- manual-índice: um capítulo por tipo, uma página por letra
    paginas = [("Como usar", "Compendium de Tagmar",
                "<h>Compendium de Tagmar</h>"
                f"<p>{len(ents)} verbetes tirados de {len(livros)} livros do Projeto Tagmar, com {len(grafo['relacoes'])} ligações entre eles.</p>"
                "<h>Como pesquisar</h>"
                "<p>Abra Locais ou História na barra lateral (ou pela Biblioteca, neste módulo) e digite o nome na busca da lista. "
                "Os verbetes estão separados por tipo: use o filtro de grupo para ver só Personagens, só Magias etc.</p>"
                "<p>Este índice também lista tudo por tipo e letra, e a busca do manual procura pelos nomes.</p>"
                "<h>Ligações</h>"
                "<p>Cada verbete termina com as Ligações: quem governa, onde fica, de que faz parte, quem é inimigo. "
                "Cada linha abre o outro verbete. A seta ← indica que a ligação vem do outro para este.</p>"
                "<h>Mapa</h>"
                "<p>Em Imagens há o Mapa do Mundo Conhecido com uma peça em cada lugar do Compendium: passe o mouse para ver o nome e dê duplo clique para abrir o verbete (pede a extensão de busca). "
                "A grade vale 100 km por quadrado, então a régua do Fantasy Grounds mede distâncias em km.</p>"
                "<h>Fichas jogáveis</h>"
                "<p>Criaturas, magias, itens, raças e profissões que existem nos módulos oficiais do Projeto Tagmar trazem, logo no "
                "começo, a ligação para a ficha jogável. Para ela abrir, o módulo oficial precisa estar ativo (Livro de Criaturas, "
                "Manual de Regras, Livro dos Objetos Mágicos, Aventura nas Terras Selvagens).</p>"
                "<h>De onde vem o texto</h>"
                "<p>Os resumos foram escritos por IA a partir dos livros oficiais e não são texto oficial. Cada verbete cita livro, "
                "página e versão do livro, para conferência. Na dúvida, vale o livro.</p>"
                "<p>Atenção: há verbetes de aventuras e contos, que podem revelar surpresas aos jogadores. Segredos e rumores "
                "ficam só no módulo do mestre.</p>")]
    for tipo in PLURAL:
        grupo = [e for e in ents if e["tipo"] == tipo]
        letras = defaultdict(list)
        for e in grupo:
            c = sem_acento(e["nome"])[:1].upper()
            letras[c if c.isalpha() else "#"].append(e)
        for letra in sorted(letras):
            es = letras[letra]
            paginas.append((f"{PLURAL[tipo]} ({len(grupo)})", f"{PLURAL[tipo]} · {letra}",
                            f"<p>{len(es)} verbetes</p><linklist>" + "".join(link(e["id"]) for e in es) + "</linklist>",
                            " ".join(e["nome"].lower() for e in es)))
    o.append('<reference static="true"><refmanualdata>')
    for n, p in enumerate(paginas, 1):
        o.append(f'<{num(n)}><name type="string">{x(p[1])}</name><blocks><id-00001><blocktype type="string">singletext</blocktype>'
                 f'<order type="number">1</order><text type="formattedtext">{p[2]}</text></id-00001></blocks></{num(n)}>')
    o.append("</refmanualdata><refmanualindex><chapters>")
    caps = []
    for n, p in enumerate(paginas, 1):
        if not caps or caps[-1][0] != p[0]:
            caps.append((p[0], []))
        caps[-1][1].append((n, p))
    for nc, (cap, ps) in enumerate(caps, 1):
        o.append(f'<{num(nc)}><name type="string">{x(cap)}</name><order type="number">{nc}</order><subchapters><id-00001>'
                 f'<name type="string">{x(cap)}</name><order type="number">1</order><refpages>')
        for k, (n, p) in enumerate(ps, 1):
            chaves = p[3] if len(p) > 3 else "compendium como usar pesquisar ligações"
            o.append(f'<{num(k)}><name type="string">{x(p[1])}</name><order type="number">{k}</order><listlink type="windowreference">'
                     f"<class>story_book_page_advanced</class><recordname>reference.refmanualdata.{num(n)}</recordname></listlink>"
                     f'<keywords type="string">{x(chaves)}</keywords></{num(k)}>')
        o.append(f"</refpages></id-00001></subchapters></{num(nc)}>")
    o.append("</chapters></refmanualindex></reference>")

    # ---- registros
    for raiz, filtro in (("location", lambda t: t in LOCAIS), ("encounter", lambda t: t not in LOCAIS)):
        o.append(f'<{raiz} static="true">')
        for tipo in PLURAL:
            if not filtro(tipo):
                continue
            grupo = [e for e in ents if e["tipo"] == tipo]
            if not grupo:
                continue
            o.append(f'<category name="Compendium · {x(PLURAL[tipo])}">')
            for e in grupo:
                tag = caminho[e["id"]][1].split(".")[1]
                extra = f'<type type="string">{x(tipos[tipo]["rotulo"])}</type>' if raiz == "location" else ""
                o.append(f'<{tag}><name type="string">{x(e["nome"])}</name>{extra}<text type="formattedtext">{corpo(e)}</text></{tag}>')
            o.append("</category>")
        o.append(f"</{raiz}>")

    # ---- mapa do Mundo Conhecido, com um marcador por lugar do grafo e a escala em km
    extras, n_pinos, lugares = {}, 0, []
    mapa = mapa_do_mundo()
    if mapa:
        jpg, fator = mapa
        dados_mapa = json.load(open(RAIZ / "site/data/mapa.json", encoding="utf-8"))
        cem_km = dados_mapa["px_por_km"] * fator * 100
        # O centro da imagem é a origem das peças, com y para cima.
        meio_x, meio_y = MAPA_LARGURA / 2, dados_mapa_altura(jpg) / 2
        por_id = {e["id"]: e for e in ents}
        pinos, camadas = [], []
        # Verbetes no mesmo ponto (Calco reino e Calco cidade): fica o de mais ligações, senão um esconde o outro.
        graus = Counter(v for r in grafo["relacoes"] for v in (r["de"], r["para"]))
        por_ponto = {}
        for l in dados_mapa["locais"]:
            atual = por_ponto.get((l["x"], l["y"]))
            if l["id"] in caminho and (atual is None or graus[l["id"]] > graus[atual["id"]]):
                por_ponto[l["x"], l["y"]] = l
        for l in por_ponto.values():
            if l["id"] in caminho:
                classe, rec = caminho[l["id"]]
                e = por_id[l["id"]]
                nome = f"{e['nome']} · {tipos[e['tipo']]['rotulo']}".replace('"', "'")
                pinos.append(f'\t{{ "{nome}", "{classe}", "{rec}@{MOD}" }},')
                # mesma estrutura que o Fantasy Grounds 5.1 grava; o parentid negativo é a ordem de desenho
                icone = f"tokens/lugar_{e['tipo']}.png@{x(MOD)}"
                escala = TAMANHO_PINO[e["tipo"]] / 100
                i = len(pinos)
                camadas.append(f"<layer><name>{icone}</name><id>{i}</id><parentid>{{{i}}}</parentid><type>token</type><token>"
                               f"<name>{x(nome)}</name><prototype>{icone}</prototype><prototype3Dflat /><id>{i}</id>"
                               f"<visibility>visible</visibility></token><matrix>{escala},0,0,0,0,{escala},0,0,0,0,0,0,"
                               f"{round(l['x'] * fator - meio_x)},{round(meio_y - l['y'] * fator) + ACIMA_DO_NOME[e['tipo']]},0,1</matrix></layer>")
        lugares = pinos
        total = len(camadas)
        camadas = [c.replace(f"{{{i}}}", str(i - total - 1)) for i, c in enumerate(camadas, 1)]
        for tipo, cor in CORES_PINO.items():
            extras[f"tokens/lugar_{tipo}.png"] = icone_pino(cor)
        n_pinos = len(pinos)
        extras["images/mundo_conhecido.jpg"] = jpg
        o.append('<image static="true"><mundo_conhecido><name type="string">Mapa do Mundo Conhecido · lugares do Compendium</name>'
                 "<image type=\"image\"><layers><layer><name>mundo_conhecido.jpg</name><id>0</id>"
                 f"<parentid>{-total - 1}</parentid><type>image</type>"
                 f"<bitmap>images/mundo_conhecido.jpg@{x(MOD)}</bitmap></layer>{''.join(camadas)}</layers><allowplayerdrawing>on</allowplayerdrawing>"
                 f"<gridsize>{cem_km:.4f},{cem_km:.4f}</gridsize><gridsnap>off</gridsnap><distancebaseunit>100</distancebaseunit>"
                 "<distancediagmult>0</distancediagmult><distancesuffix> km</distancesuffix>"
                 "</image></mundo_conhecido></image>")

    def entrada(tag, nome, tipo):
        return (f'<{tag}><name type="string">{x(nome)}</name><librarylink type="windowreference"><class>reference_list</class>'
                f'<recordname>..</recordname></librarylink><recordtype type="string">{tipo}</recordtype></{tag}>')

    o.append('<library><tagmar_compendium static="true"><categoryname type="string">Tagmar</categoryname>'
             '<name type="string">Tagmar: Compendium</name><entries>'
             '<story_book><name type="string">Índice do Compendium</name><librarylink type="windowreference"><class>reference_manual</class>'
             "<recordname>reference.refmanualindex</recordname></librarylink></story_book>"
             + (entrada("image", f"Mapa do Mundo Conhecido ({n_pinos} lugares marcados)", "image") if n_pinos else "")
             + entrada("location", f"Lugares ({n_loc})", "location") + entrada("story", f"Todo o resto ({n_his})", "story")
             + "</entries></tagmar_compendium></library></root>")
    d1 = empacotar(MOD, "client.xml", "\n".join(o), "Tagmar: Compendium", extras)

    # ---- módulo do mestre: segredos e rumores
    m = list(cabeca) + ['<encounter static="true"><category name="Compendium · Segredos e rumores">']
    n_seg = 0
    for e in ents:
        res = [(k, v) for k, v in (e.get("campos") or {}).items() if RESERVADO.match(k)]
        if not res:
            continue
        n_seg += 1
        texto = (f"<p><b>{x(tipos[e['tipo']]['rotulo'])}</b> · só para o mestre</p>" + "".join(campo(k, v) for k, v in res)
                 + "<h>Verbete</h><linklist>" + link(e["id"]) + "</linklist>"
                 + "<p><i>Resumo do Compendium de Tagmar, escrito por IA a partir dos livros.</i></p>")
        m.append(f'<{num(n_seg)}><name type="string">{x(e["nome"])} · segredos</name><text type="formattedtext">{texto}</text></{num(n_seg)}>')
    m.append("</category></encounter>")
    m.append('<library><tagmar_compendium_mestre static="true"><categoryname type="string">Tagmar</categoryname>'
             '<name type="string">Tagmar: Compendium do Mestre</name><entries>'
             + entrada("story", f"Segredos e rumores ({n_seg})", "story") + "</entries></tagmar_compendium_mestre></library></root>")
    d2 = empacotar(MOD_MESTRE, "db.xml", "\n".join(m), "Tagmar: Compendium do Mestre")

    # ---- extensão de busca: índice de texto embutido + janela
    def norm(t):
        return re.sub(r"[^a-z0-9]+", " ", sem_acento(str(t)).lower()).strip()

    def plano(v):
        if isinstance(v, list):
            return " ".join(plano(i) for i in v)
        if isinstance(v, dict):
            return " ".join(f"{a} {plano(b)}" for a, b in v.items())
        return str(v)

    def limpo(t):
        return re.sub(r"\s+", " ", str(t)).replace("]==]", "").strip()

    linhas = []
    for e in ents:
        classe, rec = caminho[e["id"]]
        texto = " ".join([" ".join(e.get("aliases") or []), e.get("resumo", "")]
                         + [f"{k} {plano(v)}" for k, v in (e.get("campos") or {}).items() if not RESERVADO.match(k) and k != "Fonte"])
        trecho = limpo(e.get("resumo", ""))
        trecho = trecho[:150].rsplit(" ", 1)[0] + "…" if len(trecho) > 150 else trecho
        linhas.append("\t".join([classe, rec.split(".")[1], limpo(tipos[e["tipo"]]["rotulo"]), limpo(e["nome"]), trecho, norm(texto)]))
    indice = ("-- Índice de busca do Compendium (gerado por pipeline/14_fg_compendium.py; não editar).\n"
              "local sDados = [==[\n" + "\n".join(linhas) + "\n]==];\nfunction dados()\n\treturn sDados;\nend\n")
    d3 = SAIDA / "Tagmar_Compendium_Busca.ext"
    with zipfile.ZipFile(d3, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("extension.xml", fg_busca_ext.EXTENSION_XML.format(versao="1.3.0"))
        z.writestr("xml/compendium_busca.xml", fg_busca_ext.JANELA_XML)
        z.writestr("scripts/compendium_janela.lua", fg_busca_ext.JANELA_LUA)
        z.writestr("scripts/compendium_busca.lua", fg_busca_ext.BUSCA_LUA)
        z.writestr("scripts/compendium_indice.lua", indice)
        z.writestr("scripts/compendium_mapa.lua", fg_busca_ext.MAPA_LUA)
        z.writestr("scripts/compendium_lugares.lua", "-- Lugares do mapa (gerado por pipeline/14_fg_compendium.py; não editar).\n"
                   "-- nome, classe, registro\nlocal tLista = {\n" + "\n".join(lugares) + "\n};\nfunction lista()\n\treturn tLista;\nend\n")
    print(f"  índice de busca: {len(indice) / 1e6:.1f} MB de texto")

    for d in (d1, d2, d3):
        print(f"{d.name} · {d.stat().st_size / 1e6:.1f} MB")
    print(f"  mapa: {n_pinos} lugares marcados")
    print(f"  lugares: {n_loc} · demais verbetes: {n_his} · páginas do índice: {len(paginas)} · verbetes com segredo: {n_seg}")


if __name__ == "__main__":
    main()
