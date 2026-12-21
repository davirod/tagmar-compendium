"""Mapa do Mundo Conhecido no site: ladrilhos, nomes escritos no mapa e posição dos locais do grafo.

Fonte: o mapa oficial "Tagmar - Mapa dos Reinos & Terras Selvagens" (item 15 do catálogo), que tem o norte
para cima e uma régua de 400 km. A régua mede 1275 pixels de ponta a ponta na imagem original, ou seja,
3,1875 pixels por km.

uso:
  python pipeline/12_mapa.py ladrilhos   corta o mapa em ladrilhos WebP (site/mapa/)
  python pipeline/12_mapa.py ocr         lê os nomes escritos no mapa (pipeline/mapa_ocr.json); demora uns 10 min
  python pipeline/12_mapa.py locais      casa os nomes lidos com os locais do grafo (site/data/mapa.json)

Requer: pip install pillow rapidocr onnxruntime numpy
O marcador de cada local fica onde o NOME dele está escrito no mapa, não no desenho da cidade.
"""
import difflib
import io
import json
import re
import sys
import unicodedata
import zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ZIP = RAIZ / "fontes/pdf/015 - Mapa do O Mundo Conhecido.zip"
LADRILHOS = RAIZ / "site/mapa"
OCR = RAIZ / "pipeline/mapa_ocr.json"
CORRECOES = RAIZ / "pipeline/mapa_correcoes.json"
SAIDA = RAIZ / "site/data/mapa.json"
PX_POR_KM = 1275 / 400
GENERICOS = {"imperio", "montes", "monte", "rio", "floresta", "lago", "torre", "porto", "ilha", "vale", "serra", "mar", "baia", "forte", "fortaleza", "montanhas", "deserto", "recifes", "planicies"}
CARDEAIS = {"norte", "sul", "leste", "oeste"}
TIPOS = {"reino": "Reino", "regiao": "Região", "cidade": "Cidade", "local": "Local"}


def abrir():
    from PIL import Image

    Image.MAX_IMAGE_PIXELS = None
    z = zipfile.ZipFile(ZIP)
    return Image.open(io.BytesIO(z.read(z.infolist()[0]))).convert("RGB")


def ladrilhos():
    from PIL import Image

    im = abrir()
    W, H = im.size
    T, niveis = 512, []
    for n, larg in enumerate([628, 1256, 2512, 5025]):
        alt = round(H * larg / W)
        red = im.resize((larg, alt), Image.LANCZOS)
        niveis.append({"z": n, "l": larg, "a": alt})
        (LADRILHOS / str(n)).mkdir(parents=True, exist_ok=True)
        for y in range(0, alt, T):
            for x in range(0, larg, T):
                red.crop((x, y, min(x + T, larg), min(y + T, alt))).save(LADRILHOS / str(n) / f"{x // T}_{y // T}.webp", quality=78, method=5)
    json.dump({"largura": W, "altura": H, "ladrilho": T, "niveis": niveis}, open(LADRILHOS / "mapa.json", "w"))


def ocr():
    import numpy as np
    from PIL import Image
    from rapidocr import RapidOCR

    im = abrir()
    W, H = im.size
    motor = RapidOCR(params={"Rec.lang_type": "pt", "Global.log_level": "error"})
    achados = []
    for escala in (1.0, 0.5):  # os nomes grandes (reinos) leem melhor na metade do tamanho
        base = im if escala == 1.0 else im.resize((W // 2, H // 2), Image.LANCZOS)
        w, h = base.size
        J, P = 1600, 1300
        for y in range(0, h, P):
            for x in range(0, w, P):
                r = motor(np.asarray(base.crop((x, y, min(x + J, w), min(y + J, h)))))
                for caixa, txt, nota in zip(r.boxes if r.boxes is not None else [], r.txts or [], r.scores or []):
                    xs, ys = [p[0] for p in caixa], [p[1] for p in caixa]
                    achados.append({"t": txt, "n": round(float(nota), 3), "e": escala,
                                    "x": round((x + (min(xs) + max(xs)) / 2) / escala), "y": round((y + (min(ys) + max(ys)) / 2) / escala),
                                    "l": round((max(xs) - min(xs)) / escala), "a": round((max(ys) - min(ys)) / escala)})
            print("ocr", escala, y, len(achados), flush=True)
    json.dump(achados, open(OCR, "w", encoding="utf-8"), ensure_ascii=False)


def norm(t):
    t = unicodedata.normalize("NFD", t)
    t = "".join(c for c in t if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"[^a-z ]+", " ", t).split()


def locais():
    lidos = [o for o in json.load(open(OCR, encoding="utf-8")) if o["n"] >= 0.5 and len("".join(norm(o["t"]))) >= 3]
    # rótulos: cada caixa lida e também caixas empilhadas ("FLORESTA DE" em cima de "TAUMOR")
    rotulos = [{"p": norm(o["t"]), "x": o["x"], "y": o["y"], "n": o["n"], "a": o["a"]} for o in lidos]
    for a in lidos:
        for b in lidos:
            if a is b or a["e"] != b["e"]:
                continue
            dy = b["y"] - a["y"]
            if 0 < dy < 2.2 * max(a["a"], b["a"]) and abs(a["x"] - b["x"]) < 0.6 * max(a["l"], b["l"]):
                rotulos.append({"p": norm(a["t"]) + norm(b["t"]), "x": (a["x"] + b["x"]) // 2, "y": (a["y"] + b["y"]) // 2, "n": min(a["n"], b["n"]) - 0.02, "a": max(a["a"], b["a"]),
                                "partes": [(a["x"], a["y"]), (b["x"], b["y"])]})
    for r in rotulos:
        r["s"] = " ".join(r["p"])
    rotulos = [r for r in rotulos if r["s"] not in GENERICOS]

    grafo = json.load(open(RAIZ / "site/data/grafo.json", encoding="utf-8"))
    correcoes = json.load(open(CORRECOES, encoding="utf-8")) if CORRECOES.exists() else {}
    saida, duvidas = [], []
    for e in grafo["entidades"]:
        if e["tipo"] not in TIPOS:
            continue
        if e["id"] in correcoes:
            c = correcoes[e["id"]]
            if c:
                saida.append({"id": e["id"], "nome": e["nome"], "rotulo": TIPOS[e["tipo"]], "x": c[0], "y": c[1]})
            continue
        nomes = {" ".join(norm(n)) for n in [e["nome"], *e.get("aliases", [])]}
        nomes = {n for n in nomes if len(n.replace(" ", "")) >= 3}
        melhores = []
        for r in rotulos:
            for n in nomes:
                if r["s"] == n:
                    melhores.append((1.0 + r["n"] / 10, r))
                elif len(n) >= 6 and abs(len(n) - len(r["s"])) <= 2 and n[-3:] == r["s"][-3:]:
                    q = difflib.SequenceMatcher(None, n, r["s"]).ratio()
                    if q >= 0.9 and CARDEAIS & set(n.split()) == CARDEAIS & set(r["s"].split()):
                        melhores.append((q, r))
        if not melhores:
            continue
        melhores.sort(key=lambda m: -m[0])
        topo = melhores[0]
        # o mesmo nome escrito em dois lugares distantes do mapa: fica de fora até alguém conferir
        longe = [m for m in melhores if m[0] >= topo[0] - 0.05 and abs(m[1]["x"] - topo[1]["x"]) + abs(m[1]["y"] - topo[1]["y"]) > 400]
        if longe and e["tipo"] in ("reino", "regiao", "cidade") and not topo[1]["s"].startswith("rio "):
            # reino e cidade com o mesmo nome: o reino é o nome escrito maior, a cidade o menor
            candidatos = [topo, *longe]
            topo = (max if e["tipo"] != "cidade" else min)(candidatos, key=lambda m: m[1]["a"])
            alturas = sorted(m[1]["a"] for m in candidatos)
            longe = [] if alturas[-1] > 1.5 * alturas[0] else longe
        elif longe and topo[1]["s"].startswith("rio "):
            longe = []  # o nome de um rio aparece em vários trechos; qualquer um serve
        if longe:
            duvidas.append((e["id"], e["nome"], [(m[1]["s"], m[1]["x"], m[1]["y"]) for m in [topo, *longe[:2]]]))
            continue
        saida.append({"id": e["id"], "nome": e["nome"], "rotulo": TIPOS[e["tipo"]], "x": topo[1]["x"], "y": topo[1]["y"], "lido": topo[1]["s"], "q": round(topo[0], 2), "partes": topo[1].get("partes")})

    # "FIORNA" sozinho não vale como local se é a segunda linha de "FLORESTA DE / FIORNA", já casada com outro verbete
    usadas = [p for l in saida for p in (l.get("partes") or [])]
    saida = [l for l in saida if l.get("partes") or "q" not in l or not any(abs(l["x"] - px) + abs(l["y"] - py) < 120 for px, py in usadas)]
    exatos = {(l["x"], l["y"]) for l in saida if l.get("q", 0) >= 1}
    saida = [l for l in saida if l.get("q", 9) >= 1 or (l["x"], l["y"]) not in exatos]
    imagem = json.load(open(LADRILHOS / "mapa.json"))
    json.dump({"fonte": "Mapa oficial do Mundo Conhecido (Reinos e Terras Selvagens, v12), do Projeto Tagmar.", "px_por_km": PX_POR_KM, "imagem": imagem,
               "locais": [{k: v for k, v in l.items() if k not in ("lido", "q", "partes")} for l in saida]}, open(SAIDA, "w", encoding="utf-8"), ensure_ascii=False)
    sys.stdout.reconfigure(encoding="utf-8")
    print(len(saida), "locais no mapa;", len(duvidas), "em dúvida")
    for l in sorted(saida, key=lambda l: l.get("q", 9))[:40]:
        print("  ", l.get("q"), l["nome"], "<=", l.get("lido"))
    for d in duvidas:
        print("  DÚVIDA", d)
    return saida


if __name__ == "__main__":
    {"ladrilhos": ladrilhos, "ocr": ocr, "locais": locais}[sys.argv[1]]()
