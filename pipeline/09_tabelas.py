"""Extrai as tabelas de cada PDF de fontes/pdf/ para grafo/tabelas/<id>.json.

O texto corrido (03_extrair_texto.py) embaralha as células das tabelas; aqui elas são
lidas pela posição das palavras e das linhas de grade na página (PyMuPDF), sem modelo de IA.
Cada tabela guarda a página, o título mais próximo acima dela, o cabeçalho e as linhas.

Requer: pip install pymupdf

Uso: python pipeline/09_tabelas.py [id do livro ...]
"""
import json
import re
import sys
import tempfile
import zipfile
from pathlib import Path

import pymupdf

RAIZ = Path(__file__).resolve().parent.parent
PDFS = RAIZ / "fontes" / "pdf"
SAIDA = RAIZ / "grafo" / "tabelas"
CATALOGO = RAIZ / "fontes" / "catalogo.json"


def limpa(c):
    return re.sub(r"\s+", " ", (c or "").replace("\u00ad", "")).strip()


def titulo_acima(pagina, caixa):
    """Linha de texto curta mais próxima acima da tabela (costuma ser o nome da seção)."""
    melhor = None
    for x0, y0, x1, y1, texto, *_ in pagina.get_text("blocks"):
        if y1 > caixa[1] + 2:
            continue
        linhas = [l.strip() for l in texto.strip().splitlines() if l.strip()]
        if not linhas:
            continue
        ultima = linhas[-1]
        if len(ultima) > 70 or not re.search(r"[A-Za-zÀ-ú]{3}", ultima):
            continue
        if melhor is None or y1 > melhor[0]:
            melhor = (y1, ultima)
    return melhor[1] if melhor else ""


def tabelas_do_pdf(caminho):
    saida = []
    doc = pymupdf.open(caminho)
    for n, pagina in enumerate(doc, 1):
        try:
            achadas = pagina.find_tables().tables
        except Exception:
            continue
        for t in achadas:
            linhas = [[limpa(c) for c in l] for l in t.extract()]
            linhas = [l for l in linhas if any(l)]
            if len(linhas) < 2 or max(len(l) for l in linhas) < 2:
                continue
            cheias = sum(1 for l in linhas for c in l if c)
            if cheias < 4:
                continue
            saida.append({"pagina": n, "titulo": titulo_acima(pagina, t.bbox), "cabecalho": linhas[0], "linhas": linhas[1:]})
    return saida


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    SAIDA.mkdir(parents=True, exist_ok=True)
    so = set(sys.argv[1:])
    for item in json.loads(CATALOGO.read_text(encoding="utf-8")):
        arq = item.get("arquivo")
        if not arq or (so and item["id"] not in so):
            continue
        origem = PDFS / arq
        if not origem.exists():
            continue
        tabelas = []
        if origem.suffix.lower() == ".pdf":
            tabelas = tabelas_do_pdf(origem)
        elif origem.suffix.lower() == ".zip":
            with zipfile.ZipFile(origem) as z, tempfile.TemporaryDirectory() as tmp:
                for nome in sorted(z.namelist()):
                    if nome.lower().endswith(".pdf"):
                        for t in tabelas_do_pdf(z.extract(nome, tmp)):
                            tabelas.append({**t, "arquivo": Path(nome).name})
        else:
            continue
        (SAIDA / f"{item['id']}.json").write_text(json.dumps(tabelas, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"{item['id']}  {len(tabelas):4d} tabelas  {item.get('titulo', arq)}")


if __name__ == "__main__":
    main()
