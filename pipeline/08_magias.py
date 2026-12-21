"""Extrai as magias dos livros de magia por regra (sem IA) e grava grafo/partes/<livro>-magias.json.

As magias têm formato regular: uma linha com o nome, uma linha de cabeçalho começando por
"Evocação:" (com Alcance, Duração, Lista de Magia…), a descrição e os efeitos por nível.

Uso: python pipeline/08_magias.py
"""
import json
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
TXT = RAIZ / "fontes" / "txt"
LIVROS = RAIZ / "site" / "data" / "livros.json"
PARTES = RAIZ / "grafo" / "partes"

ALVOS = {"049": "Magia", "040": "Magia perdida"}
ROTULOS = ["Evocação", "Alcance", "Duração", "Lista de Magia", "Listas de Magia", "Restrição de Uso", "Resistência à Magia", "Custo", "Requisito", "Estágio Recomendado"]
RE_ROTULO = re.compile(r"(" + "|".join(map(re.escape, ROTULOS)) + r")\s*:\s*")
MARCA = re.compile(r"^===== página (\d+) =====$")
RE_LISTA = re.compile(r"Colégio (?:d[aeo]s? )?[A-ZÀ-Ú][\wÀ-ú]+|Ordem de [A-ZÀ-Ú][\wÀ-ú]+|Trilha d[aeo]s? [A-ZÀ-Ú][\wÀ-ú]+|Confraria d[aeo]s? [A-ZÀ-Ú][\wÀ-ú]+|Magos|Bardos|Sacerdotes|Rastreadores")
PLURAL = {"Magos": "Mago", "Bardos": "Bardo", "Sacerdotes": "Sacerdote", "Rastreadores": "Rastreador"}
NIVEL = re.compile(r"^•?\s*(.+?)\s+(\d+)\s*:")


def cabecalho(texto: str) -> dict:
    partes = RE_ROTULO.split(texto)
    campos = {}
    for i in range(1, len(partes) - 1, 2):
        valor = partes[i + 1].strip(" .;")
        if valor:
            campos[partes[i].replace("Listas", "Lista")] = valor
    return campos


def extrair(lid: str, arquivo: Path, tipo: str) -> dict:
    linhas, pagina = [], 0
    for bruta in arquivo.read_text(encoding="utf-8").splitlines():
        m = MARCA.match(bruta)
        if m:
            pagina = int(m.group(1))
            continue
        l = re.sub(r"\s+", " ", bruta).strip()
        if l and not l.isdigit():
            linhas.append((pagina, l))

    inicios = [i for i, (_, l) in enumerate(linhas) if l.startswith("Evocação:") and i > 0]
    entidades, relacoes, listas = [], [], {}
    for n, i in enumerate(inicios):
        pag, nome = linhas[i - 1]
        if len(nome) > 60 or nome.endswith((".", ":")):
            continue
        fim = (inicios[n + 1] - 1) if n + 1 < len(inicios) else min(len(linhas), i + 12)
        # o cabeçalho pode ocupar mais de uma linha
        j, cab = i, ""
        while j < fim and (j == i or RE_ROTULO.match(linhas[j][1])):
            cab += " " + linhas[j][1]
            j += 1
        campos = cabecalho(cab)
        corpo = [l for _, l in linhas[j:fim]]
        descricao = [l for l in corpo if not l.startswith("•")]
        niveis = sorted({int(m.group(2)) for l in corpo for m in [NIVEL.match(p.strip()) for p in l.split("•")] if m})
        resumo = " ".join(descricao[:2])[:650].strip()
        if len(" ".join(descricao[:2])) > 650:
            resumo = resumo.rsplit(". ", 1)[0] + "."
        campos_final = {"Tipo": tipo}
        listas_da_magia = [PLURAL.get(x, x) for x in RE_LISTA.findall(campos.get("Lista de Magia", ""))]
        if "Lista de Magia" in campos:
            bruto = campos["Lista de Magia"]
            achados = list(RE_LISTA.finditer(bruto))
            resto = bruto[achados[-1].end():].strip(" ,.") if achados else ""
            if len(resto) > 40:  # a descrição veio colada na linha do cabeçalho
                descricao = [resto + "."]
                resumo = resto[:650]
            campos["Lista de Magia"] = ", ".join(listas_da_magia)
        for k in ("Evocação", "Alcance", "Duração", "Resistência à Magia", "Restrição de Uso", "Requisito", "Estágio Recomendado", "Lista de Magia"):
            if campos.get(k):
                campos_final[k] = campos[k]
        if niveis:
            campos_final["Níveis"] = ", ".join(map(str, niveis))
        efeitos = [p.strip() for l in corpo if "•" in l for p in l.split("•") if p.strip()]
        if efeitos:
            campos_final["Efeitos por nível"] = efeitos[:14]
        entidades.append({"nome": nome, "tipo": "magia", "resumo": resumo, "campos": campos_final, "paginas": sorted({pag, linhas[min(fim, len(linhas)) - 1][0]})[:2]})
        for lista in listas_da_magia:
            if lista:
                listas.setdefault(lista, 0)
                listas[lista] += 1
                relacoes.append({"de": nome, "para": lista, "tipo": "pertence_a", "de_tipo": "magia"})

    for lista, n in listas.items():
        tipo_lista = "profissao" if lista in PLURAL.values() else "organizacao"
        entidades.append({"nome": lista, "tipo": tipo_lista, "resumo": f"Lista de magias com {n} magias no livro de magias de Tagmar.", "paginas": []})
    return {"livro": lid, "entidades": entidades, "relacoes": relacoes}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    livros = {l["id"]: l for l in json.loads(LIVROS.read_text(encoding="utf-8"))}
    PARTES.mkdir(parents=True, exist_ok=True)
    for lid, tipo in ALVOS.items():
        parte = extrair(lid, TXT / livros[lid]["txt"], tipo)
        (PARTES / f"{lid}-magias.json").write_text(json.dumps(parte, ensure_ascii=False, indent=1), encoding="utf-8")
        magias = [e for e in parte["entidades"] if e["tipo"] == "magia"]
        print(f"{lid}: {len(magias)} magias, {len(parte['entidades']) - len(magias)} listas, {len(parte['relacoes'])} ligações")
        for e in magias[:2] + magias[-1:]:
            print("   ", e["nome"], "|", {k: v for k, v in e["campos"].items() if k != "Efeitos por nível"}, "|", e["resumo"][:90])


if __name__ == "__main__":
    main()
