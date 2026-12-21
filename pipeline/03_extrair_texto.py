"""Extrai o texto de cada PDF de fontes/pdf/ para fontes/txt/, página a página.

Cada página vira um bloco iniciado por uma linha "===== página N =====",
o que permite citar livro + página nas respostas do Compendium.
ZIPs são abertos e os PDFs de dentro são extraídos também.

Requer `pdftotext` (poppler) no PATH — vem junto com o Git for Windows.

Uso: python pipeline/03_extrair_texto.py
"""
import json
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PDFS = RAIZ / "fontes" / "pdf"
TXT = RAIZ / "fontes" / "txt"
CATALOGO = RAIZ / "fontes" / "catalogo.json"


def pdf_para_paginas(pdf: Path) -> list[str]:
    # o pdftotext separa as páginas com \f
    r = subprocess.run(["pdftotext", "-enc", "UTF-8", "-q", str(pdf), "-"], capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode("utf-8", "replace")[:300])
    texto = r.stdout.decode("utf-8", "replace")
    paginas = texto.split("\f")
    if paginas and not paginas[-1].strip():
        paginas.pop()
    return paginas


def limpar(p: str) -> str:
    p = p.replace("\r", "")
    p = re.sub(r"[ \t]+\n", "\n", p)
    p = re.sub(r"\n{3,}", "\n\n", p)
    return p.strip()


def gravar(paginas: list[str], destino: Path) -> tuple[int, int]:
    partes = [f"===== página {i} =====\n{limpar(p)}" for i, p in enumerate(paginas, 1)]
    texto = "\n\n".join(partes) + "\n"
    destino.write_text(texto, encoding="utf-8")
    return len(paginas), len(texto.split())


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    TXT.mkdir(parents=True, exist_ok=True)
    catalogo = json.loads(CATALOGO.read_text(encoding="utf-8"))
    total = 0
    for item in catalogo:
        arq = item.get("arquivo")
        if not arq:
            continue
        origem = PDFS / arq
        base = Path(arq).stem
        textos = []
        try:
            if origem.suffix.lower() == ".pdf":
                n, w = gravar(pdf_para_paginas(origem), TXT / f"{base}.txt")
                textos.append({"txt": f"{base}.txt", "paginas": n, "palavras": w})
            elif origem.suffix.lower() == ".zip":
                with zipfile.ZipFile(origem) as z, tempfile.TemporaryDirectory() as tmp:
                    internos = [i for i in z.namelist() if i.lower().endswith(".pdf")]
                    item["zip_conteudo"] = z.namelist()
                    for k, interno in enumerate(internos, 1):
                        alvo = Path(tmp) / f"{k}.pdf"
                        alvo.write_bytes(z.read(interno))
                        nome = f"{base} ~ {Path(interno).stem}.txt"
                        n, w = gravar(pdf_para_paginas(alvo), TXT / nome)
                        textos.append({"txt": nome, "paginas": n, "palavras": w, "interno": interno})
        except Exception as e:  # noqa: BLE001
            item["erro_texto"] = str(e)
            print(f"ERRO {arq}: {e}")
        item["textos"] = textos
        for t in textos:
            total += t["palavras"]
            aviso = "  <-- pouco texto (imagem/escaneado?)" if t["paginas"] and t["palavras"] / t["paginas"] < 40 else ""
            print(f"{t['palavras']:>8} palavras {t['paginas']:>4} pág  {t['txt']}{aviso}")
    CATALOGO.write_text(json.dumps(catalogo, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nTOTAL: {total} palavras")


if __name__ == "__main__":
    main()
