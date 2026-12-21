"""Registra de que versão de cada livro os dados do Compendium vieram, e confere se o site oficial mudou.

Para cada arquivo baixado, grava em fontes/catalogo.json (campo "versao"):
  - sha256 e tamanho do arquivo (a impressão digital: muda se o livro mudar em um único byte);
  - a data em que o PDF foi gerado, tirada do próprio PDF;
  - a versão e a revisão declaradas nos créditos do livro, quando existem ("Versão 3.02", "Revisão 18/5/2026");
  - a data em que o arquivo foi baixado.
Depois copia um resumo para site/data/livros.json, que é o que o site mostra.

Uso:
  python pipeline/11_versoes.py              registra a versão dos arquivos que estão em fontes/pdf
  python pipeline/11_versoes.py --conferir   pergunta ao site oficial se algum livro mudou (só cabeçalhos,
                                             não baixa nada); sai com código 1 se houver mudança
  python pipeline/11_versoes.py --conferir --gravar   idem, e guarda o que o servidor respondeu como referência
"""
import datetime
import hashlib
import json
import re
import sys
import urllib.request
from pathlib import Path

UA = "Mozilla/5.0 (compendium-builder)"
RAIZ = Path(__file__).resolve().parent.parent
CATALOGO = RAIZ / "fontes" / "catalogo.json"
PDF = RAIZ / "fontes" / "pdf"
TXT = RAIZ / "fontes" / "txt"
LIVROS = RAIZ / "site" / "data" / "livros.json"

VERSAO = re.compile(r"Vers[ãa]o\s*:?\s*\n?\s*(\d+(?:\.\d+)*(?:\s*R\d+)?)(?![\d.]|\s*[Xx]\s)")
REVISAO = re.compile(r"Revis[ãa]o\s*:?\s*/?\s*\n?\s*(\d{1,2}/\d{1,2}/\d{2,4}|\d+(?:\.\d+)*)", re.I)
NO_NOME = re.compile(r"(\d\.\d+)\.pdf$", re.I)


def impressao(caminho: Path) -> str:
    h = hashlib.sha256()
    with caminho.open("rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def data_do_pdf(caminho: Path):
    if caminho.suffix.lower() != ".pdf":
        return None
    try:
        import pymupdf
    except ImportError:
        return None
    m = pymupdf.open(caminho).metadata or {}
    bruto = m.get("modDate") or m.get("creationDate") or ""
    achou = re.match(r"D:(\d{4})(\d{2})(\d{2})", bruto)
    return "-".join(achou.groups()) if achou else None


def declarada(txt: Path):
    """Versão e revisão escritas nos créditos (as primeiras páginas do texto extraído)."""
    if not txt.exists():
        return None, None
    inicio = txt.read_text(encoding="utf-8", errors="replace")[:9000]
    v = VERSAO.search(inicio)
    r = REVISAO.search(inicio)
    return (re.sub(r"\s+", " ", v.group(1)) if v else None), (r.group(1) if r else None)


def rotulo(v: dict) -> str:
    partes = []
    if v.get("versao"):
        partes.append(f"versão {v['versao']}")
    if v.get("revisao"):
        partes.append(f"revisão {v['revisao']}")
    if v.get("pdf_data"):
        a, m, d = v["pdf_data"].split("-")
        partes.append(f"PDF de {d}/{m}/{a}")
    return " · ".join(partes)


def registrar(catalogo: list) -> None:
    for item in catalogo:
        arquivo = item.get("arquivo")
        if item.get("status") != "baixado" or not arquivo or not (PDF / arquivo).exists():
            continue
        caminho = PDF / arquivo
        v = item.setdefault("versao", {})
        v["sha256"] = impressao(caminho)
        v["bytes"] = caminho.stat().st_size
        v["baixado_em"] = datetime.date.fromtimestamp(caminho.stat().st_mtime).isoformat()
        v["pdf_data"] = data_do_pdf(caminho)
        no_nome = NO_NOME.search(urllib.request.unquote(item.get("url_final", "")))
        for t in item.get("textos", []):
            versao, revisao = declarada(TXT / t["txt"])
            t["versao"] = versao or (no_nome.group(1) if no_nome else None)
            t["revisao"] = revisao
        primeiro = (item.get("textos") or [{}])[0]
        v["versao"] = primeiro.get("versao") if len(item.get("textos", [])) == 1 else (no_nome.group(1) if no_nome else None)
        v["revisao"] = primeiro.get("revisao") if len(item.get("textos", [])) == 1 else None
        print(f"{item['id']:>3}  {v['sha256'][:12]}  {rotulo(v) or '(sem versão declarada)':<55} {item['titulo']}")


def perguntar(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": UA}, method="HEAD")
    with urllib.request.urlopen(req, timeout=60) as resp:
        return {
            "url_final": resp.url,
            "bytes": int(resp.headers.get("Content-Length") or 0) or None,
            "modificado": resp.headers.get("Last-Modified"),
            "etag": resp.headers.get("ETag"),
        }


def conferir(catalogo: list, gravar: bool) -> int:
    hoje = datetime.date.today().isoformat()
    mudou = []
    for item in catalogo:
        if item.get("status") != "baixado":
            continue
        v = item.setdefault("versao", {})
        try:
            agora = perguntar(item["url_download"])
        except Exception as e:  # noqa: BLE001 - rede: registra e segue
            print(f"{item['id']:>3}  não consegui conferir ({e})  {item['titulo']}")
            continue
        antes = v.get("servidor") or {"url_final": item.get("url_final"), "bytes": v.get("bytes") or item.get("bytes")}
        motivos = []
        if antes.get("url_final") and agora["url_final"] != antes["url_final"]:
            motivos.append(f"o arquivo mudou de nome: {urllib.request.unquote(agora['url_final'].rsplit('/', 1)[-1])}")
        if antes.get("bytes") and agora["bytes"] and agora["bytes"] != antes["bytes"]:
            motivos.append(f"tamanho {antes['bytes']} → {agora['bytes']} bytes")
        if antes.get("modificado") and agora["modificado"] and agora["modificado"] != antes["modificado"]:
            motivos.append(f"modificado em {agora['modificado']}")
        if motivos:
            mudou.append((item, motivos))
            print(f"{item['id']:>3}  MUDOU  {item['titulo']}: {'; '.join(motivos)}")
        else:
            v["conferido_em"] = hoje
        if gravar and not motivos:
            v["servidor"] = agora
    print(f"\n{len(mudou)} livro(s) mudaram no site oficial." if mudou else "\nNenhum livro mudou no site oficial.")
    if mudou:
        print("Para atualizar: apague o arquivo em fontes/pdf, zere o status no catálogo e rode o pipeline de novo (02 em diante).")
    return 1 if mudou else 0


def publicar(catalogo: list) -> None:
    """Copia o resumo da versão para o livros.json que o site lê."""
    if not LIVROS.exists():
        return
    por_txt = {}
    for item in catalogo:
        v = item.get("versao") or {}
        for t in item.get("textos", []):
            resumo = {"versao": t.get("versao"), "revisao": t.get("revisao"), "pdf_data": v.get("pdf_data"), "baixado_em": v.get("baixado_em"), "conferido_em": v.get("conferido_em"), "sha256": (v.get("sha256") or "")[:16] or None}
            resumo["rotulo"] = rotulo(resumo)
            por_txt[t["txt"]] = resumo
    livros = json.loads(LIVROS.read_text(encoding="utf-8"))
    for livro in livros:
        if livro.get("txt") in por_txt:
            livro["versao"] = por_txt[livro["txt"]]
    LIVROS.write_text(json.dumps(livros, ensure_ascii=False, indent=1), encoding="utf-8")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    catalogo = json.loads(CATALOGO.read_text(encoding="utf-8"))
    codigo = 0
    if "--conferir" in sys.argv:
        codigo = conferir(catalogo, "--gravar" in sys.argv)
    else:
        registrar(catalogo)
    CATALOGO.write_text(json.dumps(catalogo, ensure_ascii=False, indent=2), encoding="utf-8")
    publicar(catalogo)
    sys.exit(codigo)


if __name__ == "__main__":
    main()
