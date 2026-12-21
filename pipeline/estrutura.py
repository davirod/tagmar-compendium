"""Remonta a estrutura do texto de um livro: tira cabeçalhos e rodapés repetidos, junta as linhas
de um mesmo parágrafo (livros lidos por OCR vêm com uma linha por linha impressa), emenda o
parágrafo cortado na virada de página e marca o que é título, item de lista e passo numerado.

Saída: lista de (pagina, linha), onde a linha usa marcas simples que o site entende:
    "## Título"      título ou subtítulo
    "• item"         item de lista
    "1) passo"       item de sequência numerada
    "— fala"         fala de personagem (contos)
    texto            parágrafo
"""
import re
import statistics
from collections import Counter
from pathlib import Path

MARCA = re.compile(r"^===== página (\d+) =====$")
NUMERADO = re.compile(r"^(\d+(?:\.\d+)*)\.?\s*[-–]?\s+([A-ZÀ-Ú][^\d]{1,80})$")
SUMARIO = re.compile(r"\.{6,}\s*\d+\s*$")
TERMINAL = re.compile(r"[.!?:…][\"”’')\]]?$")
FIM_FRASE = re.compile(r"[.,;:!?…]$")
MARCADOR = re.compile(r"^[•●▪◦·○\uf0b7\uf0a7\uf0d8\uf0dc\uf046\uf0b8☉*]\s*(?=\S)")
TRACO = re.compile(r"^[–—−─-]{1,2}\s+(?=\S)")
PASSO = re.compile(r"^\(?(\d{1,2})[.)]\s+(?=\S)(?!\d)")
LETRA = re.compile(r"^\(?([a-z])\s?[-–)]\s+(?=\S)")
LIXO = re.compile(r"^(www\.\S+|\S+\.(doc|docx|pdf|odt)|página \d+( de \d+)?|\d{1,4})$", re.I)


def ler_paginas(caminho: Path):
    paginas, atual = [], None
    for bruta in caminho.read_text(encoding="utf-8").splitlines():
        m = MARCA.match(bruta)
        if m:
            atual = (int(m.group(1)), [])
            paginas.append(atual)
        elif atual is not None:
            atual[1].append(re.sub(r"\s+", " ", bruta).strip())
    return paginas


def sem_cabecalhos(paginas):
    """Linhas que se repetem no alto ou no pé de muitas páginas são cabeçalho ou rodapé."""
    chave = lambda l: re.sub(r"\d+", "#", l).lower()
    conta = Counter()
    for _, linhas in paginas:
        cheias = [l for l in linhas if l]
        for l in set(map(chave, cheias[:2] + cheias[-3:])):
            conta[l] += 1
    repetidas = {k for k, n in conta.items() if n >= max(3, len(paginas) * 0.2) and len(k) <= 80}
    saida = []
    for n, linhas in paginas:
        cheias = [i for i, l in enumerate(linhas) if l]
        bordas = set(cheias[:2] + cheias[-3:])
        saida.append((n, [l for i, l in enumerate(linhas) if not (l and (LIXO.match(l) or SUMARIO.search(l) or (i in bordas and chave(l) in repetidas)))]))
    return saida


def linhas_fisicas(paginas) -> bool:
    """True quando o texto vem com uma linha por linha impressa (OCR), e não um parágrafo por linha."""
    ls = [l for _, linhas in paginas for l in linhas if len(l) > 25]
    if len(ls) < 30:
        return False
    longas = sum(len(l) > 160 for l in ls) / len(ls)
    abertas = sum(1 for l in ls if not TERMINAL.search(l)) / len(ls)
    return longas < 0.03 and abertas > 0.45


def eh_item(l):
    return bool(MARCADOR.match(l) or PASSO.match(l) or LETRA.match(l) or TRACO.match(l))


def juntar_linhas(linhas):
    """Livro em linhas físicas: devolve os parágrafos. `None` marca a linha em branco do original."""
    cheias = [len(l) for l in linhas if l and len(l) > 15]
    if not cheias:
        return [l for l in linhas if l]
    largura = statistics.quantiles(cheias, n=10)[8] if len(cheias) >= 10 else max(cheias)
    saida, atual, branco = [], "", False
    for l in linhas:
        if not l:
            branco = True
            continue
        novo = not atual
        if atual:
            curta = len(ultima) < 0.72 * largura
            if eh_item(l):
                novo = True
            elif TERMINAL.search(atual) and (curta or branco):
                novo = True  # fim de parágrafo: linha que acaba antes da margem, ou seguida de espaço
            elif not FIM_FRASE.search(atual) and len(atual) < 0.62 * largura and len(atual.split()) <= 8 and atual[0].isupper() and l[0].isupper() and not eh_item(atual):
                novo = True  # título solto
        if novo:
            if atual:
                saida.append(atual)
            atual = l
        elif atual.endswith("-") and l[0].islower():
            atual = atual[:-1] + l  # palavra partida no fim da linha
        else:
            atual += " " + l
        ultima, branco = l, False
    if atual:
        saida.append(atual)
    return saida


def eh_titulo(linha: str, proxima: str) -> bool:
    if linha.endswith(":") and 3 < len(linha) <= 60 and len(linha.split()) <= 7 and linha[0].isupper() and len(proxima) > 60 and not eh_item(linha):
        return True  # "Anel de convidados e amigos:" seguido do texto
    if len(linha) > 72 or len(linha) < 3 or FIM_FRASE.search(linha) or eh_item(linha):
        return False
    if not (linha[0].isupper() or linha[0].isdigit() or linha[0] in "\"“"):
        return False
    if len(linha.split()) > 10 or sum(c.isdigit() for c in linha) > len(linha) / 3:
        return False
    if linha[0].isdigit() and not NUMERADO.match(linha):
        return False
    if re.search(r"\(\s*[+-]?\d+\s*\)", linha):  # "INT(2), AUR(4)" é dado, não título
        return False
    return len(proxima) > 60 or bool(NUMERADO.match(linha)) or bool(MARCADOR.match(proxima))


def estruturar(caminho: Path):
    paginas = sem_cabecalhos(ler_paginas(caminho))
    fisicas = linhas_fisicas(paginas)
    itens = []  # (pagina, texto)
    for n, linhas in paginas:
        paragrafos = juntar_linhas(linhas) if fisicas else [l for l in linhas if l]
        for p in paragrafos:
            # parágrafo cortado por virada de página, figura ou caixa de texto
            if itens and p[0].islower() and not TERMINAL.search(itens[-1][1]) and not eh_item(p) and len(itens[-1][1]) > 60:
                junta = itens[-1][1][:-1] + p if itens[-1][1].endswith("-") else itens[-1][1] + " " + p
                itens[-1] = (itens[-1][0], junta)
            else:
                itens.append((n, p))

    saida = []
    for i, (n, l) in enumerate(itens):
        proxima = itens[i + 1][1] if i + 1 < len(itens) else ""
        anterior = itens[i - 1][1] if i else ""
        if MARCADOR.match(l):
            saida.append((n, "• " + MARCADOR.sub("", l)))
        elif PASSO.match(l):
            saida.append((n, f"{PASSO.match(l).group(1)}) " + PASSO.sub("", l)))
        elif LETRA.match(l) and (LETRA.match(proxima) or LETRA.match(anterior)):
            saida.append((n, "• " + LETRA.sub("", l)))
        elif TRACO.match(l):
            curto = lambda x: bool(TRACO.match(x)) and len(x) < 110
            lista = len(l) < 110 and not re.search(r"[!?]|\bdisse\b|\bperguntou\b|\brespondeu\b", l) and (curto(proxima) or curto(anterior)) and not TERMINAL.search(l)
            saida.append((n, ("• " if lista else "— ") + TRACO.sub("", l)))
        elif eh_titulo(l, proxima):
            saida.append((n, "## " + l.rstrip(":")))
        else:
            saida.append((n, l))
    return saida
