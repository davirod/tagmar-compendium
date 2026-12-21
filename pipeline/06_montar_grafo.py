"""Junta as extrações parciais de grafo/partes/*.json em site/data/grafo.json.

Cada parte (uma por livro ou fatia de livro) tem o formato descrito em pipeline/EXTRACAO.md:
  {"livro": "008", "entidades": [...], "relacoes": [...]}

A junção unifica verbetes repetidos entre livros (mesmo nome/apelido e mesmo tipo),
soma apelidos, campos e fontes, e resolve as pontas das relações pelo nome.

Uso: python pipeline/06_montar_grafo.py
"""
import json
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PARTES = RAIZ / "grafo" / "partes"
LIVROS = RAIZ / "site" / "data" / "livros.json"
SAIDA = RAIZ / "site" / "data" / "grafo.json"
RELATORIO = RAIZ / "grafo" / "relatorio.txt"

TIPOS = {
    "raca": ("Raça", "#c2553a"),
    "povo": ("Povo", "#d98a3d"),
    "criatura": ("Criatura", "#8e3b5e"),
    "reino": ("Reino", "#2f6f8f"),
    "regiao": ("Região", "#3f8f6b"),
    "cidade": ("Cidade", "#4b62b0"),
    "local": ("Local", "#6f8f3f"),
    "divindade": ("Divindade", "#b8962f"),
    "organizacao": ("Organização", "#7a5cb0"),
    "personagem": ("Personagem", "#b04b86"),
    "profissao": ("Profissão", "#5c8fb0"),
    "magia": ("Magia", "#4aa3a3"),
    "item": ("Item", "#8f7a4b"),
    "evento": ("Evento", "#a35a4a"),
    "regra": ("Regra", "#6b6b78"),
    "conceito": ("Conceito", "#8a8a6b"),
    "obra": ("Aventura ou conto", "#9a6bb0"),
}
ORDEM_CANON = {"oficial": 0, "aventura": 1, "literatura": 2, "informativo": 3, "extraoficial": 4}

# Tipos que, com o mesmo nome, são a mesma coisa descrita por livros diferentes.
FAMILIAS = [{"raca", "criatura", "povo"}, {"regra", "conceito"}, {"divindade", "personagem"}, {"regiao", "local"}, {"cidade", "local"}, {"reino", "regiao"}, {"reino", "local"}, {"organizacao", "povo"}, {"item", "conceito"}]

PARADAS = set(
    "a o as os um uma uns umas de do da dos das em no na nos nas por para com sem sob sobre entre e ou que se the of".split()
)


def normalizar(s: str) -> str:
    s = unicodedata.normalize("NFD", str(s or "").lower())
    return "".join(c for c in s if unicodedata.category(c) != "Mn")


def radical(t: str) -> str:
    if len(t) <= 3:
        return t
    if t.endswith(("oes", "aes")):
        return t[:-3] + "ao"
    if t.endswith(("ais", "eis")) and len(t) > 4:
        return t[:-2] + "l"
    if t.endswith("ns"):
        return t[:-2] + "m"
    if t.endswith(("res", "zes")):
        return t[:-2]
    if t.endswith("s") and not t.endswith("ss"):
        return t[:-1]
    return t


# Grafias que os próprios livros alternam para o mesmo nome (forma variante -> forma adotada).
GRAFIAS = {
    "guainbar": "guaimbar", "gainbar": "guaimbar", "tessaltar": "tessaldar", "saravosa": "saravossa",
    "savarossa": "saravossa", "saravos": "saravossa", "cataclisma": "cataclismo", "birmaral": "bismaral",
    "silsastrel": "sisaltrel", "sisaltrei": "sisaltrel", "sisaldrei": "sisaltrel", "golra": "goura", "gura": "goura",
    "napoi": "napol", "naipo": "napol", "anliem": "aniliem", "luirem": "lui rem", "semirani": "seminari",
    "gendrel": "grendel", "ludigrim": "ludgrim", "nitre": "nidre", "sidom": "sidom", "irequi": "ireg",
    "abuldacar": "abulbacar", "fauvas": "fawas", "chipava": "chipara", "teolar": "teloar", "durandau": "darandau",
    "gliferom": "gliferom", "rimbardi": "rimbard", "galmida": "gamilda", "vouxi": "vouxis", "veinar": "veinor",
    "lidjinir": "lidjnir", "kolichi": "kolich", "nindal": "nidal", "arfi": "anfi", "inciel": "iniel",
    "morrigalthina": "morrigaltrina", "incubo": "incubu", "ganis": "gani", "bankdis": "bankdi",
}


def grafia(t: str) -> str:
    """Reduz variações de grafia: z/s, n/m final, letras dobradas."""
    t = t.replace("z", "s")
    t = re.sub(r"([a-qt-z])\1", r"\1", t) if len(t) > 4 else t  # rr e ss mudam o som, ficam
    if len(t) >= 5 and t.endswith("n"):
        t = t[:-1] + "m"
    return GRAFIAS.get(t, t)


def chave(s: str) -> str:
    ts = [t for t in re.split(r"[^a-z0-9]+", normalizar(s)) if t and t not in PARADAS]
    ts = [grafia(radical(t)) for t in ts]
    if len(ts) > 1 and ts[0] == "reino":
        ts = ts[1:]
    return " ".join(ts)


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", normalizar(s)).strip("-") or "x"


TABELAS = RAIZ / "grafo" / "tabelas"
SUPERADOS = re.compile(r"^(est[aá]gio|ef|eh|energia f[ií]sica.*|energia her[oó]ica.*|defesa|variantes)$", re.I)


def tabela_util(t: dict) -> bool:
    """Descarta sumários e 'tabelas' que são só texto diagramado em colunas."""
    celulas = [c for linha in [t["cabecalho"], *t["linhas"]] for c in linha if c]
    if any("....." in c for c in celulas):
        return False
    return bool(celulas) and sum(len(c) for c in celulas) / len(celulas) <= 120


def carregar_tabelas():
    if not TABELAS.exists():
        return
    for arq in sorted(TABELAS.glob("*.json"), key=lambda a: int(a.stem)):
        for t in json.loads(arq.read_text(encoding="utf-8")):
            if tabela_util(t):
                yield f"{int(arq.stem):03d}", t


def anexar_tabelas(entidades: dict, apelidos: dict) -> tuple[int, int, int]:
    """Liga as tabelas lidas do PDF (09_tabelas.py) aos verbetes. Devolve (fichas, outras, sem dono)."""

    def candidatos(nome, tipo=None):
        achados = [entidades[c] for c in apelidos.get(chave(nome or ""), []) if c in entidades and (not tipo or c[1] == tipo)]
        # quem tem exatamente esse nome vem antes de quem só o tem como apelido
        return sorted(achados, key=lambda e: (normalizar(e["nome"]) != normalizar(nome or ""), -e["_mencoes"]))

    def criaturas_do_nome(nome):
        """Verbetes de criatura cujo nome abre o nome da linha, do mais específico ao mais geral."""
        palavras, achados = nome.split(), []
        for n in range(len(palavras), 0, -1):
            cs = candidatos(" ".join(palavras[:n]), "criatura")
            if cs:
                achados.append(cs[0])
        if not achados:  # PDMs das aventuras: só pelo nome completo
            cs = candidatos(nome, "personagem")
            achados = cs[:1]
        return achados

    fichas = outras = soltas = 0
    sem_dono = []
    for livro, t in carregar_tabelas():
        cab = [normalizar(c) for c in t["cabecalho"]]
        if {"est", "ef", "eh"} <= set(cab):
            # ficha de combate do Livro de Criaturas: uma linha por variante da criatura.
            # "Orco Comum" tem verbete próprio, mas a linha também entra na ficha do Orco,
            # que é o verbete das outras variantes da mesma tabela.
            por_linha = [criaturas_do_nome(l[0]) if l[0] else None for l in t["linhas"]]
            principais = {id(c[0]) for c in por_linha if c}
            alvos = []
            for linha, cands in zip(t["linhas"], por_linha):
                if cands is not None:
                    alvos = list({id(c): c for c in [*cands[:1], *[c for c in cands[1:] if id(c) in principais]]}.values())
                    if not cands:
                        sem_dono.append(f"{livro} p.{t['pagina']}: {linha[0]}")
                if not alvos:
                    soltas += 1
                    continue
                for alvo in alvos:
                    destino = next((x for x in alvo.setdefault("tabelas", []) if x["titulo"] == "Ficha de combate" and x["colunas"] == t["cabecalho"]), None)
                    if destino is None:
                        destino = {"titulo": "Ficha de combate", "colunas": t["cabecalho"], "linhas": [], "l": livro, "p": t["pagina"]}
                        alvo["tabelas"].append(destino)
                        fichas += 1
                    # a mesma variante reaparece em apêndices e aventuras: vale a primeira tabela em que surgiu
                    if linha[0]:
                        destino["_pular"] = destino.setdefault("_vistos", {}).setdefault(linha[0], id(t)) != id(t)
                    if not destino.get("_pular"):
                        destino["linhas"].append(linha)
            continue
        if len(t["linhas"]) > 120:
            soltas += 1
            continue
        donos = candidatos(t["titulo"])
        perto = [e for e in donos if any(f["l"] == livro and abs(f["p"] - t["pagina"]) <= 2 for f in e["fontes"])]
        dono = perto[0] if perto else None
        if dono is None:
            soltas += 1
            continue
        dono.setdefault("tabelas", []).append({"titulo": t["titulo"], "colunas": t["cabecalho"], "linhas": t["linhas"], "l": livro, "p": t["pagina"]})
        outras += 1

    # tabelas transcritas à mão de páginas que são imagem (grafo/tabelas_manuais.json)
    manuais = RAIZ / "grafo" / "tabelas_manuais.json"
    if manuais.exists():
        for t in json.loads(manuais.read_text(encoding="utf-8")):
            donos = candidatos(t.pop("verbete"), t.pop("tipo", None))
            if donos:
                dono = donos[0]
                if not any(x["titulo"] == t["titulo"] for x in dono.get("tabelas", [])):
                    dono.setdefault("tabelas", []).insert(0, t)
                outras += 1
            else:
                soltas += 1

    for e in entidades.values():
        for x in e.get("tabelas", []):
            for k in [k for k in x if k.startswith("_")]:
                del x[k]
    anexar_tabelas.sem_dono = sem_dono

    # com a ficha de combate fiel ao livro, saem os campos que a extração anterior tinha montado do texto embaralhado
    for e in entidades.values():
        if any(x["titulo"] == "Ficha de combate" for x in e.get("tabelas", [])):
            for k in [k for k in e["campos"] if SUPERADOS.match(k)]:
                del e["campos"][k]
            nota = e["campos"].get("Nota")
            if isinstance(nota, str) and re.search(r"embaralh|ileg[ií]ve|convers[aã]o da tabela|tabela", nota, re.I):
                del e["campos"]["Nota"]
    return fichas, outras, soltas


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    livros = {l["id"]: l for l in json.loads(LIVROS.read_text(encoding="utf-8"))}
    prioridade = lambda livro: ORDEM_CANON.get(livros.get(livro, {}).get("canon", "oficial"), 9)

    partes = []
    for arq in sorted(PARTES.glob("*.json")):
        try:
            partes.append((arq.name, json.loads(arq.read_text(encoding="utf-8"))))
        except json.JSONDecodeError as e:
            print(f"IGNORADO {arq.name}: JSON inválido ({e})")
    partes.sort(key=lambda p: (prioridade(p[1].get("livro", "")), p[0]))

    # 1) agrupa as menções por (nome, tipo), ligando apelidos do mesmo tipo
    grupos: dict[tuple[str, str], list[dict]] = defaultdict(list)
    apelidos: dict[str, list[tuple[str, str]]] = defaultdict(list)  # chave de nome/apelido -> [(chave, tipo)]
    avisos = []

    for nome_arq, parte in partes:
        livro = parte.get("livro", "")
        for e in parte.get("entidades", []):
            nome = (e.get("nome") or "").strip()
            tipo = e.get("tipo") or "conceito"
            if not nome or not chave(nome):
                continue
            if tipo not in TIPOS:
                avisos.append(f"{nome_arq}: tipo desconhecido '{tipo}' em '{nome}' (virou conceito)")
                tipo = "conceito"
            ident = (chave(nome), tipo)
            if ident not in grupos:
                ident = next((c for c in apelidos.get(ident[0], []) if c[1] == tipo), ident)
            campos = {c: v for c, v in (e.get("campos") or {}).items() if v not in (None, "", [], {})}
            resumo = (e.get("resumo") or "").strip()
            grupos[ident].append(
                {
                    "nome": nome,
                    "aliases": [str(a).strip() for a in (e.get("aliases") or []) if str(a).strip()],
                    "resumo": resumo,
                    "campos": campos,
                    "livro": livro,
                    "paginas": [p for p in (e.get("paginas") or []) if isinstance(p, int)][:4],
                    "riqueza": len(resumo) + 120 * len(campos),
                    "canon": prioridade(livro),
                }
            )
            for a in [nome, *(e.get("aliases") or [])]:
                k = chave(str(a))
                if k and ident not in apelidos[k]:
                    apelidos[k].append(ident)

    # 2) homônimos de tipos diferentes: junta quando são a mesma coisa vista por livros diferentes
    riqueza = lambda ident: max(m["riqueza"] for m in grupos[ident])
    redir: dict[tuple[str, str], tuple[str, str]] = {}
    por_nome = defaultdict(list)
    for ident, mencoes in grupos.items():
        for k in {ident[0], *(chave(m["nome"]) for m in mencoes)}:
            por_nome[k].append(ident)
    for k, idents in por_nome.items():
        if len(idents) < 2:
            continue
        idents = [i for i in dict.fromkeys(idents) if i in grupos]
        if len(idents) < 2:
            continue
        idents.sort(key=riqueza, reverse=True)
        mantidos = [idents[0]]
        for cand in idents[1:]:
            alvo = None
            for m in mantidos:
                par = {cand[1], m[1]}
                if par == {"reino", "cidade"} and riqueza(cand) >= 260:
                    continue  # reino e sua capital homônima são verbetes diferentes (se ambos têm conteúdo)
                if any(par <= fam for fam in FAMILIAS) or riqueza(cand) < 260:
                    alvo = m
                    break
            if alvo:
                redir[cand] = alvo
                grupos[alvo].extend(grupos.pop(cand))
            else:
                mantidos.append(cand)
    def final(i):
        while i in redir:
            i = redir[i]
        return i

    for k, lista in apelidos.items():
        apelidos[k] = [i for i in dict.fromkeys(final(i) for i in lista) if i in grupos]

    # 3) consolida cada grupo: vale o texto mais rico do livro mais canônico
    entidades: dict[tuple[str, str], dict] = {}
    for ident, mencoes in grupos.items():
        mencoes.sort(key=lambda m: (m["canon"], -m["riqueza"]))
        melhor = mencoes[0]
        e = {"nome": melhor["nome"], "tipo": ident[1], "aliases": [], "resumo": "", "campos": {}, "fontes": [], "_mencoes": len(mencoes)}
        e["resumo"] = next((m["resumo"] for m in mencoes if m["resumo"]), "")
        for m in mencoes:
            for a in [m["nome"], *m["aliases"]]:
                if a != e["nome"] and a not in e["aliases"] and chave(a) and normalizar(a) != normalizar(e["nome"]):
                    e["aliases"].append(a)
            for c, v in m["campos"].items():
                e["campos"].setdefault(c, v)
        # fontes: primeiro as páginas das descrições mais ricas
        for m in sorted(mencoes, key=lambda m: -m["riqueza"]):
            for pg in m["paginas"][:2]:
                f = {"l": m["livro"], "p": pg}
                if f not in e["fontes"] and len(e["fontes"]) < 8:
                    e["fontes"].append(f)
        entidades[ident] = e

    # ids estáveis e únicos
    usados: dict[str, tuple] = {}
    for ident, e in sorted(entidades.items(), key=lambda kv: -kv[1]["_mencoes"]):
        base = slug(e["nome"])
        eid = base if base not in usados else f"{base}-{e['tipo']}"
        n = 2
        while eid in usados:
            eid = f"{base}-{e['tipo']}-{n}"
            n += 1
        usados[eid] = ident
        e["id"] = eid

    def resolver(nome, tipo_pedido=None):
        cands = apelidos.get(chave(nome or ""), [])
        if not cands:
            return None
        if tipo_pedido:
            for c in cands:
                if c[1] == tipo_pedido:
                    return entidades[c]
        return max((entidades[c] for c in cands), key=lambda e: e["_mencoes"])

    relacoes, vistos, soltas = [], set(), Counter()
    for nome_arq, parte in partes:
        for r in parte.get("relacoes", []):
            de, para = resolver(r.get("de"), r.get("de_tipo")), resolver(r.get("para"), r.get("para_tipo"))
            tipo = slug(r.get("tipo") or "relacionado_a").replace("-", "_")
            if not de or not para:
                soltas[(r.get("de") if not de else r.get("para")) or "?"] += 1
                continue
            if de is para:
                continue
            marca = (de["id"], para["id"], tipo)
            if marca in vistos:
                continue
            vistos.add(marca)
            relacoes.append({"de": de["id"], "para": para["id"], "tipo": tipo})

    fichas, outras_tabelas, tabelas_soltas = anexar_tabelas(entidades, apelidos)

    lista = []
    for e in entidades.values():
        e.pop("_mencoes")
        if not e["aliases"]:
            e.pop("aliases")
        if not e["campos"]:
            e.pop("campos")
        lista.append(e)
    lista.sort(key=lambda e: normalizar(e["nome"]))

    grafo = {"tipos": {k: {"rotulo": r, "cor": c} for k, (r, c) in TIPOS.items()}, "entidades": lista, "relacoes": relacoes}
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps(grafo, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    por_tipo = Counter(e["tipo"] for e in lista)
    por_rel = Counter(r["tipo"] for r in relacoes)
    ligados = {r["de"] for r in relacoes} | {r["para"] for r in relacoes}
    linhas = [
        f"partes: {len(partes)}",
        f"verbetes: {len(lista)}  (sem nenhuma ligação: {sum(1 for e in lista if e['id'] not in ligados)})",
        f"ligações: {len(relacoes)}  (descartadas por ponta desconhecida: {sum(soltas.values())})",
        "linhas de ficha de combate sem verbete: " + "; ".join(anexar_tabelas.sem_dono[:80]),
        f"tabelas dos PDFs: {fichas} fichas de combate, {outras_tabelas} outras ligadas a verbetes, {tabelas_soltas} sem verbete (ficam só na busca)",
        "",
        "verbetes por tipo: " + ", ".join(f"{TIPOS[t][0]} {n}" for t, n in por_tipo.most_common()),
        "ligações por tipo: " + ", ".join(f"{t} {n}" for t, n in por_rel.most_common(30)),
        "",
        "pontas desconhecidas mais comuns: " + ", ".join(f"{n}×{nome}" for nome, n in soltas.most_common(40)),
        "",
        *avisos[:60],
    ]
    RELATORIO.write_text("\n".join(linhas), encoding="utf-8")
    print("\n".join(linhas[:7]))
    print(f"-> {SAIDA} ({SAIDA.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
