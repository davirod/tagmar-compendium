"""Corta os livros em fatias de leitura (grafo/fatias/<livro>-<n>.txt) para a extração do grafo.

Cada fatia tem cerca de ALVO palavras e termina em fim de página. O manifesto
grafo/fatias/manifesto.json lista as fatias com livro, título e páginas.

Uso: python pipeline/07_fatias.py
"""
import json
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
TXT = RAIZ / "fontes" / "txt"
LIVROS = RAIZ / "site" / "data" / "livros.json"
FATIAS = RAIZ / "grafo" / "fatias"
ALVO = 36000

# Livros que entram no grafo, em ordem de prioridade. Os demais (resumos de regras, fichas,
# volumes repetidos) continuam pesquisáveis pelo texto, mas repetiriam verbetes.
GRAFO = {
    "onda1": ["008", "010", "038", "046", "051", "011", "072", "069", "021", "023", "077", "076", "057"],
    "onda2": ["031", "032", "033", "034", "035", "036", "055"],
    "onda3": ["071", "012", "013", "030", "078"],
}
# Magias (049, 040) são extraídas por regra em 08_magias.py, sem IA.

MARCA = re.compile(r"^===== página (\d+) =====$", re.M)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    livros = {l["id"]: l for l in json.loads(LIVROS.read_text(encoding="utf-8"))}
    FATIAS.mkdir(parents=True, exist_ok=True)
    for velho in FATIAS.glob("*.txt"):
        velho.unlink()
    manifesto = []
    for onda, ids in GRAFO.items():
        for lid in ids:
            livro = livros[lid]
            texto = (TXT / livro["txt"]).read_text(encoding="utf-8")
            cortes = [m.start() for m in MARCA.finditer(texto)] + [len(texto)]
            paginas = [(int(MARCA.match(texto, cortes[i]).group(1)), texto[cortes[i] : cortes[i + 1]]) for i in range(len(cortes) - 1)]
            total = sum(len(p.split()) for _, p in paginas)
            n_fatias = max(1, round(total / ALVO))
            alvo = total / n_fatias
            atual, palavras, k = [], 0, 1

            def gravar():
                nonlocal atual, palavras, k
                nome = f"{lid}-{k}"
                (FATIAS / f"{nome}.txt").write_text("".join(p for _, p in atual), encoding="utf-8")
                manifesto.append({"fatia": nome, "onda": onda, "livro": lid, "titulo": livro["titulo"], "canon": livro["canon"], "paginas": [atual[0][0], atual[-1][0]], "palavras": palavras})
                atual, palavras, k = [], 0, k + 1

            for num, pag in paginas:
                atual.append((num, pag))
                palavras += len(pag.split())
                if palavras >= alvo and k < n_fatias:
                    gravar()
            if atual:
                gravar()
    (FATIAS / "manifesto.json").write_text(json.dumps(manifesto, ensure_ascii=False, indent=1), encoding="utf-8")
    for m in manifesto:
        print(f"{m['onda']} {m['fatia']:>7} p.{m['paginas'][0]:>3}-{m['paginas'][1]:<3} {m['palavras']:>6}  {m['titulo']}")
    print(f"\n{len(manifesto)} fatias, {sum(m['palavras'] for m in manifesto)} palavras")


if __name__ == "__main__":
    main()
