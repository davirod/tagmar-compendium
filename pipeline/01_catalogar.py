"""Cataloga todos os downloads oficiais de tagmar.com.br (fonte da verdade).

Percorre cada categoria da página de Downloads e grava fontes/catalogo.json
com título, descrição, categoria, URL de download e (se houver) página wiki.

Uso: python pipeline/01_catalogar.py
"""
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

BASE = "https://tagmar.com.br/DownLoads/"
UA = "Mozilla/5.0 (compendium-builder)"
RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / "fontes" / "catalogo.json"


def baixar(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", errors="replace")


def limpar(s: str) -> str:
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def categorias(pagina: str) -> dict[str, str]:
    cats = {}
    for cod, nome in re.findall(
        r"Default\.aspx\?Categoria=(\w+)'\s+class=\"list-group-item\">([^<]+)", pagina
    ):
        cats[cod] = limpar(nome)
    return cats


BLOCO = re.compile(
    r'class="TituloDownload">(?P<titulo>.*?)</h3>(?P<resto>.*?)(?=class="TituloDownload">|\Z)',
    re.S,
)


def itens(pagina: str, cod: str, nome_cat: str) -> list[dict]:
    achados = []
    for m in BLOCO.finditer(pagina):
        resto = m.group("resto")
        dl = re.search(r'href="(download\.aspx\?IDDownload=(\d+))"', resto, re.I)
        if not dl:
            continue
        wiki = re.search(r'href="([^"]*wiki/Default\.aspx\?PageName=[^"]+)"', resto, re.I)
        texto = re.search(r'_pTexto">(.*?)</p>', resto, re.S)
        achados.append(
            {
                "id": int(dl.group(2)),
                "titulo": limpar(m.group("titulo")),
                "categoria": cod,
                "categoria_nome": nome_cat,
                "descricao": limpar(texto.group(1)) if texto else "",
                "url_download": urllib.parse.urljoin(BASE, dl.group(1)),
                "url_wiki": urllib.parse.urljoin(BASE, html.unescape(wiki.group(1))) if wiki else None,
            }
        )
    return achados


def main() -> None:
    inicial = baixar(BASE)
    cats = categorias(inicial)
    print(f"Categorias: {cats}", file=sys.stderr)
    catalogo: dict[int, dict] = {}
    for cod, nome in cats.items():
        pagina = baixar(f"{BASE}Default.aspx?Categoria={cod}")
        achados = itens(pagina, cod, nome)
        print(f"  {cod} ({nome}): {len(achados)} itens", file=sys.stderr)
        for it in achados:
            catalogo.setdefault(it["id"], it)
        time.sleep(1)
    lista = sorted(catalogo.values(), key=lambda i: (i["categoria"], i["id"]))
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps(lista, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"{len(lista)} itens -> {SAIDA}", file=sys.stderr)


if __name__ == "__main__":
    main()
