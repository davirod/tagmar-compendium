"""Lista os registros jogáveis dos módulos oficiais de Tagmar instalados no Fantasy Grounds.

  python -I pipeline/fg_oficiais.py "C:/.../Fantasy Grounds/modules"

Grava pipeline/fg_oficiais.json (só módulo, caminho, classe da janela e nome de cada registro), que o
14_fg_compendium.py usa para ligar cada verbete à ficha oficial. Os módulos não são alterados nem copiados.
"""
import json
import sys
import zipfile
from pathlib import Path
import xml.etree.ElementTree as ET

LISTAS = {  # lista no banco do módulo -> classe da janela no ruleset Tagmar
    "npc": "npc", "item": "reference_item", "magias": "reference_magia", "racas": "reference_raca",
    "profissoes": "reference_profissao", "especializacoes": "reference_especializacao",
    "habilidade": "reference_habilidade", "tecnicas_combate": "reference_tecnica_combate",
    "caracterizacoes": "reference_caracterizacao",
}


def main():
    pasta = Path(sys.argv[1])
    saida = []
    for arq in sorted(pasta.glob("Tagmar - *.mod")):
        with zipfile.ZipFile(arq) as z:
            nomes = z.namelist()
            if "definition.xml" not in nomes:
                continue
            definicao = ET.fromstring(z.read("definition.xml"))
            if "Compendium" in (definicao.findtext("author") or ""):
                continue  # os nossos próprios módulos
            banco = next((n for n in nomes if n in ("db.xml", "client.xml")), None)
            if not banco:
                continue
            raiz = ET.fromstring(z.read(banco))
        modulo = definicao.findtext("name")
        for lista, classe in LISTAS.items():
            no = raiz.find(lista)
            if no is None:
                continue
            for reg in no:
                nome = reg.findtext("name")
                if nome and reg.tag != "category":
                    saida.append({"m": modulo, "l": lista, "c": classe, "r": f"{lista}.{reg.tag}", "n": nome.strip()})
    destino = Path(__file__).resolve().parent / "fg_oficiais.json"
    json.dump(saida, open(destino, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    por = {}
    for s in saida:
        por[(s["m"], s["l"])] = por.get((s["m"], s["l"]), 0) + 1
    for k, v in sorted(por.items()):
        print(f"{v:5d}  {k[0]} · {k[1]}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
