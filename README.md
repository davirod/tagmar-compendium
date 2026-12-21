# Compendium de Tagmar

Um compêndio do RPG [Tagmar](https://tagmar.com.br) que responde a jogadores e mestres com
respostas estruturadas e com fonte.

- **Jogador** pergunta "o que é um orco?" e recebe origem, características, pontos fortes e
  fracos, onde é encontrado e relações, citando livro e página.
- **Mestre** descreve a aventura que quer ambientar e recebe região, cidades próximas,
  características, criaturas da área, NPCs e ganchos.

Por baixo há um **grafo de conhecimento** extraído dos livros oficiais (verbetes e as ligações
entre eles) e um **agente de IA** que percorre esse grafo e o texto dos livros antes de responder.

## Como funciona

```
tagmar.com.br ──► PDFs ──► texto por página ──► trechos + índice de busca ─┐
                                   │                                      ├─► site estático
                                   └──► extração ──► grafo (verbetes+ligações) ┘      │
                                                                                      ▼
                                                        agente (OpenRouter) com ferramentas:
                                                        buscar_verbetes · abrir_verbete
                                                        buscar_trechos · ler_paginas
```

O site é 100% estático (GitHub Pages). A IA roda no navegador de quem usa, com a conta
[OpenRouter](https://openrouter.ai) da própria pessoa (login ou chave colada, guardada só no
navegador). Explorar os verbetes e o grafo funciona sem conta.

## Como a ficha é desenhada

A tela não tem um layout por categoria. O motor em [`site/js/conteudo.js`](site/js/conteudo.js)
olha para cada pedaço de um verbete, ou de um trecho de livro, e diz o que ele é: parágrafo,
subtítulo, lista, sequência de passos, fato curto, contador (número com unidade), etiquetas,
tabela, nota. [`site/js/app.js`](site/js/app.js) só desenha o bloco do tipo que recebeu. Para um
tipo novo de conteúdo, ensine o motor a reconhecê-lo e acrescente um `case` em `renderBloco`.

O texto dos livros passa antes por [`pipeline/estrutura.py`](pipeline/estrutura.py), que tira
cabeçalhos e rodapés repetidos, junta as linhas de um mesmo parágrafo, emenda o parágrafo cortado
na virada de página e marca títulos (`## `), itens de lista (`• `), passos (`1) `) e falas (`— `).
Na tela, nomes de verbetes citados no texto viram links e fichas longas ganham um índice.

## Estrutura

| pasta | conteúdo |
|---|---|
| `site/` | o site publicado (HTML, CSS, JS e os dados em `site/data/`) |
| `pipeline/` | scripts que baixam os livros e geram os dados |
| `fontes/catalogo.json` | catálogo dos downloads oficiais |
| `fontes/txt/` | texto dos livros, página a página |
| `grafo/partes/` | extrações do grafo, uma por livro ou fatia de livro |
| `grafo/tabelas/` | tabelas lidas direto dos PDFs, pela posição na página (`pipeline/09_tabelas.py`) |
| `grafo/tabelas_manuais.json` | tabelas conferidas à mão (páginas em imagem, fichas de uma linha) |

Os PDFs ficam fora do repositório (`fontes/pdf/`, ignorado pelo git); o script os baixa de novo.

## Rodando localmente

Requisitos: Node 20+, Python 3.10+ e `pdftotext` (poppler; já vem com o Git for Windows).

```bash
npm install
npm run servir          # http://localhost:4173
```

## Atualizando a base

```bash
npm run catalogar       # lê a página de downloads do site oficial
npm run baixar          # baixa o que falta para fontes/pdf/
npm run texto           # PDF -> fontes/txt/
npm run dados           # trechos + índice + grafo -> site/data/
```

Dois passos extras, só quando entram livros novos (`pip install pymupdf rapidocr onnxruntime`):

```bash
python pipeline/09_tabelas.py   # tabelas dos PDFs -> grafo/tabelas/
python pipeline/10_ocr.py       # OCR local dos PDFs escaneados -> fontes/txt/
```

Para incluir um livro novo no grafo, extraia os verbetes dele seguindo
[`pipeline/EXTRACAO.md`](pipeline/EXTRACAO.md), grave em `grafo/partes/` e rode `npm run grafo`.

## Créditos e licença

Tagmar é uma obra aberta do [Projeto Tagmar](https://tagmar.com.br). O conteúdo de jogo deste
repositório vem dos livros oficiais, adaptados de "Tagmar – RPG de Aventura Medieval" © 1991 de
Marcelo Rodrigues, Ygor Moraes Esteves da Silva, Julio Augusto Cezar Junior e Leonardo Nahoum
Pache de Faria, e de seus muitos autores e colaboradores, creditados em cada livro.

Conteúdo e código são distribuídos sob
[Creative Commons Atribuição-NãoComercial-CompartilhaIgual 3.0 Brasil](https://creativecommons.org/licenses/by-nc-sa/3.0/br/),
a mesma licença dos livros. Projeto de fã, sem fins lucrativos, não oficial e sem afiliação com o
Projeto Tagmar.

## De que versão dos livros vêm os dados

Os livros do Tagmar são revisados de tempos em tempos. `python pipeline/11_versoes.py` grava em
`fontes/catalogo.json`, para cada arquivo baixado, a impressão digital (sha256), a data em que o PDF
foi gerado e a versão e a revisão escritas nos créditos, e copia um resumo para `site/data/livros.json`
(a aba Sobre mostra a coluna "Versão usada"). Rode depois do passo 04, que reescreve o `livros.json`.

`python pipeline/11_versoes.py --conferir` pergunta ao site oficial se algum livro mudou, sem baixar
nada; o workflow `conferir-livros.yml` faz isso todo mês e abre uma issue quando há diferença. Depois
de reprocessar um livro atualizado, rode `--conferir --gravar` para fixar a nova referência.

## O mapa

A aba **Mapa** mostra o mapa oficial do Mundo Conhecido (Reinos e Terras Selvagens), com o norte para cima,
régua de escala e medida de distâncias em linha reta. A escala vem da régua de 400 km impressa no próprio mapa
(1275 pixels na imagem original).

Os locais do grafo são marcados onde o **nome** deles está escrito no mapa. O passo `pipeline/12_mapa.py` faz isso:

```
python pipeline/12_mapa.py ladrilhos   # corta o mapa em ladrilhos (site/mapa/)
python pipeline/12_mapa.py ocr         # lê os nomes escritos no mapa (pipeline/mapa_ocr.json)
python pipeline/12_mapa.py locais      # casa os nomes com os verbetes (site/data/mapa.json)
```

Para corrigir ou acrescentar um local à mão, crie `pipeline/mapa_correcoes.json` com `{"id-do-verbete": [x, y]}`
(em pixels da imagem original; `null` tira o local do mapa) e rode `locais` de novo.
O mapa do Império e os mapas de cada reino ainda não estão no site.
