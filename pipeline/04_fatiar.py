"""Fatia fontes/txt/*.txt em trechos citáveis e grava site/data/trechos/<livro>.json
e site/data/livros.json.

Cada trecho: {"id": "008:0042", "p": [pag_ini, pag_fim], "s": "seção", "t": "texto"}.
Os cortes preferem os títulos de seção, para cada trecho tratar de um assunto só.

Uso: python pipeline/04_fatiar.py
"""
import json
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
TXT = RAIZ / "fontes" / "txt"
CATALOGO = RAIZ / "fontes" / "catalogo.json"
SAIDA = RAIZ / "site" / "data"

ALVO, MINIMO, MAXIMO = 280, 110, 430  # palavras por trecho
CANON = {"R3": "oficial", "AB": "oficial", "AV": "aventura", "LI": "literatura", "EX": "extraoficial", "IF": "informativo"}
REPETIDOS = {67}  # Kit do Mestre: as mesmas tabelas do item 59
MARCA = re.compile(r"^===== página (\d+) =====$")
NUMERADO = re.compile(r"^(\d+(?:\.\d+)*)\.?\s+([A-ZÀ-Ú][^\d]{1,80})$")
SUMARIO = re.compile(r"\.{6,}\s*\d+\s*$")
FIM_FRASE = re.compile(r"[.,;:!?…]$")


def eh_titulo(linha: str, proxima: str) -> bool:
    if len(linha) > 72 or len(linha) < 3 or FIM_FRASE.search(linha):
        return False
    if linha[0] in "•-–—*·○" or not (linha[0].isupper() or linha[0].isdigit()):
        return False
    if len(linha.split()) > 10 or sum(c.isdigit() for c in linha) > len(linha) / 3:
        return False
    if linha[0].isdigit() and not NUMERADO.match(linha):
        return False
    return len(proxima) > 60 or bool(NUMERADO.match(linha))


def linhas_do_livro(caminho: Path):
    """Devolve (pagina, linha) sem números de página soltos nem linhas de sumário."""
    pagina = 0
    for bruta in caminho.read_text(encoding="utf-8").splitlines():
        m = MARCA.match(bruta)
        if m:
            pagina = int(m.group(1))
            continue
        linha = re.sub(r"\s+", " ", bruta).strip()
        if not linha or linha.isdigit() or SUMARIO.search(linha):
            continue
        yield pagina, linha


def fatiar(caminho: Path, livro: str) -> list[dict]:
    linhas = list(linhas_do_livro(caminho))
    trechos, atual, palavras = [], [], 0
    capitulo, sub = "", ""
    secao_atual = ""

    def fechar():
        nonlocal atual, palavras
        if atual:
            texto = "\n".join(l for _, l in atual)
            if len(texto.split()) >= 12 or not trechos:
                trechos.append({"id": f"{livro}:{len(trechos) + 1:04d}", "p": [atual[0][0], atual[-1][0]], "s": secao_atual, "t": texto})
            elif trechos:
                trechos[-1]["t"] += "\n" + texto
                trechos[-1]["p"][1] = atual[-1][0]
        atual, palavras = [], 0

    for i, (pag, linha) in enumerate(linhas):
        proxima = linhas[i + 1][1] if i + 1 < len(linhas) else ""
        n = len(linha.split())
        if eh_titulo(linha, proxima):
            if palavras >= MINIMO:
                fechar()
            m = NUMERADO.match(linha)
            if m:
                capitulo, sub = linha, ""
            else:
                sub = linha
            if not atual:
                secao_atual = " › ".join(x for x in (capitulo, sub) if x)
        elif palavras + n > MAXIMO and palavras >= MINIMO:
            fechar()
            secao_atual = " › ".join(x for x in (capitulo, sub) if x)
        if not atual:
            secao_atual = " › ".join(x for x in (capitulo, sub) if x)
        # parágrafos gigantes: quebra por frases
        if n > MAXIMO:
            frases = re.split(r"(?<=[.!?])\s+", linha)
            bloco = ""
            for f in frases:
                if len((bloco + " " + f).split()) > ALVO and bloco:
                    atual.append((pag, bloco.strip()))
                    palavras += len(bloco.split())
                    fechar()
                    bloco = f
                else:
                    bloco += " " + f
            linha, n = bloco.strip(), len(bloco.split())
        atual.append((pag, linha))
        palavras += n
        if palavras >= ALVO and not eh_titulo(linha, proxima):
            fechar()
    fechar()
    return trechos


TABELAS = RAIZ / "grafo" / "tabelas"


def trechos_de_tabelas(item_id: int, livro: str) -> list[dict]:
    """Um trecho por tabela lida do PDF (09_tabelas.py), em Markdown: no texto corrido elas saem embaralhadas."""
    arq = TABELAS / f"{item_id}.json"
    if not arq.exists():
        return []
    saida = []
    for t in json.loads(arq.read_text(encoding="utf-8")):
        celulas = [c for linha in [t["cabecalho"], *t["linhas"]] for c in linha if c]
        if not celulas or any("....." in c for c in celulas) or sum(len(c) for c in celulas) / len(celulas) > 120:
            continue  # sumários e texto diagramado em colunas
        linha_md = lambda l: "| " + " | ".join(c.replace("|", "/") for c in l) + " |"
        corpo = [linha_md(t["cabecalho"]), "|" + "---|" * len(t["cabecalho"]), *map(linha_md, t["linhas"])]
        titulo = f"Tabela: {t['titulo']}" if t["titulo"] else "Tabela"
        saida.append({"id": f"{livro}:T{len(saida) + 1:04d}", "p": [t["pagina"]], "s": titulo, "t": titulo + "\n" + "\n".join(corpo)})
    return saida


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    catalogo = json.loads(CATALOGO.read_text(encoding="utf-8"))
    (SAIDA / "trechos").mkdir(parents=True, exist_ok=True)
    for velho in (SAIDA / "trechos").glob("*.json"):
        velho.unlink()
    livros, total = [], 0
    for item in catalogo:
        for k, t in enumerate(item.get("textos") or []):
            ralo = t["palavras"] / max(t["paginas"], 1) < 40 and not (t.get("ocr") and t["palavras"] >= 1000)  # livro de plantas lido por OCR entra
            if t["palavras"] < 300 or ralo or item["id"] in REPETIDOS:
                continue  # mapas, fichas, PDFs escaneados e arquivos repetidos
            livro = f"{item['id']:03d}" + (chr(ord("a") + k) if len(item["textos"]) > 1 else "")
            titulo = item["titulo"] + (f" — {Path(t['interno']).stem}" if t.get("interno") and len(item["textos"]) > 1 else "")
            trechos = fatiar(TXT / t["txt"], livro)
            if len(item["textos"]) == 1:
                trechos += trechos_de_tabelas(item["id"], livro)
            (SAIDA / "trechos" / f"{livro}.json").write_text(json.dumps(trechos, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            livros.append(
                {
                    "id": livro,
                    "titulo": titulo,
                    "categoria": item["categoria_nome"],
                    "canon": CANON.get(item["categoria"], "oficial"),
                    "paginas": t["paginas"],
                    "palavras": t["palavras"],
                    "trechos": len(trechos),
                    "url": item["url_download"],
                    "txt": t["txt"],
                }
            )
            total += len(trechos)
            print(f"{livro:>5} {len(trechos):>5} trechos  {titulo}")
    (SAIDA / "livros.json").write_text(json.dumps(livros, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\n{len(livros)} livros, {total} trechos")


if __name__ == "__main__":
    main()
