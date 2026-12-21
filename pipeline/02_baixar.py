"""Baixa os arquivos listados em fontes/catalogo.json para fontes/pdf/.

Pula o que já foi baixado e o que não é documento (ex.: app Android).
Atualiza o catálogo com nome do arquivo, tipo e tamanho.

Uso: python pipeline/02_baixar.py
"""
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

UA = "Mozilla/5.0 (compendium-builder)"
RAIZ = Path(__file__).resolve().parent.parent
CATALOGO = RAIZ / "fontes" / "catalogo.json"
DESTINO = RAIZ / "fontes" / "pdf"
PULAR_IDS = {74}  # App do Tagmar (Android)
EXT_OK = {".pdf", ".zip", ".rar", ".jpg", ".jpeg", ".png", ".xls", ".xlsx", ".doc", ".docx"}


def slug(s: str) -> str:
    s = re.sub(r'[\\/:*?"<>|]+', "", s)
    return re.sub(r"\s+", " ", s).strip()


def nome_arquivo(resp, item) -> str:
    cd = resp.headers.get("Content-Disposition", "")
    m = re.search(r"filename\*?=(?:UTF-8'')?\"?([^\";]+)", cd, re.I)
    nome = urllib.parse.unquote(m.group(1)) if m else ""
    if not nome:
        nome = urllib.parse.unquote(Path(urllib.parse.urlparse(resp.url).path).name)
    ext = Path(nome).suffix.lower()
    if not ext:
        tipo = resp.headers.get("Content-Type", "")
        ext = ".pdf" if "pdf" in tipo else (".zip" if "zip" in tipo else "")
    return f"{item['id']:03d} - {slug(item['titulo'])}{ext}", ext


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    catalogo = json.loads(CATALOGO.read_text(encoding="utf-8"))
    DESTINO.mkdir(parents=True, exist_ok=True)
    for item in catalogo:
        if item["id"] in PULAR_IDS:
            item["status"] = "pulado"
            continue
        if item.get("arquivo") and (DESTINO / item["arquivo"]).exists():
            print(f"ok   {item['arquivo']}")
            continue
        try:
            req = urllib.request.Request(item["url_download"], headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=180) as resp:
                nome, ext = nome_arquivo(resp, item)
                item["url_final"] = resp.url
                item["tipo"] = resp.headers.get("Content-Type", "")
                if ext not in EXT_OK:
                    item["status"] = f"pulado (tipo {ext or item['tipo']})"
                    print(f"PULO {item['titulo']} -> {resp.url} [{item['tipo']}]")
                    continue
                dados = resp.read()
            (DESTINO / nome).write_bytes(dados)
            item.update(arquivo=nome, bytes=len(dados), status="baixado")
            print(f"novo {nome} ({len(dados)/1e6:.1f} MB)")
        except Exception as e:  # noqa: BLE001
            item["status"] = f"erro: {e}"
            print(f"ERRO {item['titulo']}: {e}")
        CATALOGO.write_text(json.dumps(catalogo, ensure_ascii=False, indent=2), encoding="utf-8")
        time.sleep(1.5)
    CATALOGO.write_text(json.dumps(catalogo, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
