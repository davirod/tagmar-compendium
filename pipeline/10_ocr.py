"""OCR dos PDFs escaneados: completa fontes/txt/ onde o pdftotext não achou texto.

Roda depois do 03_extrair_texto.py. Para cada PDF com menos de 40 palavras por página,
toda página com pouco texto é renderizada e lida por OCR (RapidOCR, modelo de português,
local, sem enviar nada para fora). O texto volta em ordem de leitura por colunas e o
catálogo é atualizado, de modo que 04_fatiar.py passa a incluir esses livros.

Requer: pip install pymupdf rapidocr onnxruntime

Uso: python pipeline/10_ocr.py
"""
import json
import re
import statistics
import sys
from pathlib import Path

import numpy as np
import pymupdf
from rapidocr import RapidOCR

RAIZ = Path(__file__).resolve().parent.parent
PDFS = RAIZ / "fontes" / "pdf"
TXT = RAIZ / "fontes" / "txt"
CATALOGO = RAIZ / "fontes" / "catalogo.json"
CONFIANCA = 0.6
CACHE = RAIZ / "fontes" / "ocr"  # caixas lidas, para refazer a ordem sem reler as imagens


def em_ordem_de_leitura(caixas, largura):
    """caixas: (x0, y0, x1, y1, texto). Faixas separadas por linhas de página inteira; dentro delas, colunas."""
    caixas = sorted(caixas, key=lambda c: (c[1], c[0]))
    faixas, atual = [], []
    for c in caixas:
        if c[2] - c[0] > 0.62 * largura:
            if atual:
                faixas.append(atual)
            faixas.append([c])
            atual = []
        else:
            atual.append(c)
    if atual:
        faixas.append(atual)
    linhas = []
    for faixa in faixas:
        # linhas de largura típica fundam as colunas; as demais se encaixam na que mais as cobre
        larguras = sorted(c[2] - c[0] for c in faixa)
        tipica = larguras[len(larguras) * 2 // 3]
        colunas = []
        for c in sorted(faixa, key=lambda c: abs((c[2] - c[0]) - tipica)):
            melhor, cobre = None, 0.5
            for col in colunas:
                sobre = (min(c[2], col["x1"]) - max(c[0], col["x0"])) / max(c[2] - c[0], 1)
                if sobre > cobre:
                    melhor, cobre = col, sobre
            if melhor:
                melhor["itens"].append(c)
            else:
                colunas.append({"x0": c[0], "x1": c[2], "itens": [c]})
        for col in sorted(colunas, key=lambda k: k["x0"]):
            ant = None
            for c in sorted(col["itens"], key=lambda c: (c[1], c[0])):
                # mesma linha de texto (palavras lado a lado) fica junta
                if ant and abs(c[1] - ant[1]) < 0.6 * (ant[3] - ant[1]):
                    linhas[-1] += " " + c[4]
                else:
                    linhas.append(c[4])
                ant = c
            linhas.append("")
    return "\n".join(linhas).strip()


def dividir_largas(pagina, escala, caixas, ocr):
    """Em página de duas colunas, a detecção às vezes junta a linha da esquerda com a da direita.
    Acha a calha entre as colunas e relê cada metade dessas caixas em separado."""
    largura = pagina.rect.width * escala
    normais = [c for c in caixas if c[2] - c[0] < 0.55 * largura]
    largas = [c for c in caixas if c[2] - c[0] >= 0.55 * largura]
    if len(normais) < 12 or not largas:
        return caixas
    melhor = None
    for x in range(int(0.3 * largura), int(0.7 * largura), 4):
        cruzam = sum(1 for c in normais if c[0] < x < c[2])
        if min(sum(1 for c in normais if c[2] <= x), sum(1 for c in normais if c[0] >= x)) >= 0.25 * len(normais) and (melhor is None or cruzam < melhor[0]):
            melhor = (cruzam, x)
    if not melhor or melhor[0] > 0.04 * len(normais):
        return caixas
    calha = melhor[1]
    altura = statistics.median(c[3] - c[1] for c in normais)
    pm = pagina.get_pixmap(matrix=pymupdf.Matrix(escala, escala))
    img = np.frombuffer(pm.samples, dtype=np.uint8).reshape(pm.height, pm.width, pm.n)[:, :, :3]
    saida = []
    for c in caixas:
        if c not in largas or not (c[0] < calha - 0.08 * largura and c[2] > calha + 0.08 * largura) or c[3] - c[1] > 1.7 * altura:
            saida.append(c)
            continue
        for x0, x1 in ((c[0], calha), (calha, c[2])):
            recorte = np.ascontiguousarray(img[max(0, int(c[1]) - 3) : int(c[3]) + 3, max(0, int(x0) - 3) : int(x1) + 3])
            r = ocr(recorte, use_det=False, use_cls=False, use_rec=True)
            if r.txts and r.txts[0].strip() and r.scores[0] >= CONFIANCA:
                saida.append([x0 + (4 if x0 == calha else 0), c[1], x1 - (4 if x1 == calha else 0), c[3], r.txts[0].strip()])
    return saida


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    ocr = RapidOCR(params={"Rec.lang_type": "pt", "Global.log_level": "error"})
    catalogo = json.loads(CATALOGO.read_text(encoding="utf-8"))
    for item in catalogo:
        arq = item.get("arquivo") or ""
        textos = item.get("textos") or []
        if not arq.lower().endswith(".pdf") or len(textos) != 1:
            continue
        t = textos[0]
        if "ocr" not in t and t["palavras"] / max(t["paginas"], 1) >= 40:
            continue
        CACHE.mkdir(exist_ok=True)
        arq_cache = CACHE / f"{item['id']:03d}.json"
        cache = json.loads(arq_cache.read_text(encoding="utf-8")) if arq_cache.exists() else {}
        doc = pymupdf.open(PDFS / arq)
        partes, lidas = [], 0
        for n, pagina in enumerate(doc, 1):
            texto = pagina.get_text().strip()
            if len(texto.split()) < 30 or str(n) in cache:
                escala = min(3.0, 2600 / max(pagina.rect.width, pagina.rect.height))
                if str(n) not in cache:
                    img = pagina.get_pixmap(matrix=pymupdf.Matrix(escala, escala)).tobytes("png")
                    r = ocr(img)
                    caixas = []
                    for caixa, txt, nota in zip(r.boxes if r.boxes is not None else [], r.txts or [], r.scores or []):
                        if nota < CONFIANCA or not txt.strip():
                            continue
                        xs, ys = [float(p[0]) for p in caixa], [float(p[1]) for p in caixa]
                        caixas.append([min(xs), min(ys), max(xs), max(ys), txt.strip()])
                    cache[str(n)] = caixas
                    arq_cache.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
                if n not in cache.get("divididas", []):
                    cache[str(n)] = dividir_largas(pagina, escala, cache[str(n)], ocr)
                    cache.setdefault("divididas", []).append(n)
                    arq_cache.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
                caixas = cache[str(n)]
                lido = em_ordem_de_leitura(caixas, pagina.rect.width * escala)
                if len(lido.split()) > len(texto.split()):
                    texto, lidas = lido, lidas + 1
            texto = re.sub(r"\n{3,}", "\n\n", texto)
            partes.append(f"===== página {n} =====\n{texto}")
        saida = "\n\n".join(partes) + "\n"
        (TXT / t["txt"]).write_text(saida, encoding="utf-8")
        t.update({"paginas": len(doc), "palavras": len(saida.split()), "ocr": lidas})
        print(f"{item['id']:>4}  {lidas:>3} páginas por OCR  {t['palavras']:>7} palavras  {arq}", flush=True)
        CATALOGO.write_text(json.dumps(catalogo, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
