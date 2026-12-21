# Guia de extração do grafo de Tagmar

Este é o contrato seguido por quem lê um livro (pessoa ou IA) para produzir uma **parte** do grafo.
Cada parte cobre um livro, ou um intervalo de páginas de um livro, e é gravada em
`grafo/partes/<livro>-<n>.json`. Depois, `python pipeline/06_montar_grafo.py` junta todas as partes.

## Fonte

Leia o texto em `fontes/txt/`. Cada página começa com a linha `===== página N =====`.
Extraia **somente o que está escrito** no trecho lido. Não use conhecimento de outros RPGs nem
complete lacunas. Se o livro não diz, o campo fica de fora.

## Formato da parte

```json
{
  "livro": "008",
  "paginas": [60, 95],
  "entidades": [
    {
      "nome": "Marana",
      "tipo": "reino",
      "aliases": ["Reino de Marana"],
      "resumo": "2 a 5 frases autossuficientes: o que é, onde fica, o que o distingue e a situação atual.",
      "campos": { "Capital": "…", "Governo": "…", "Governante": "…" },
      "paginas": [66, 67]
    }
  ],
  "relacoes": [
    { "de": "Marana", "para": "Filanti", "tipo": "faz_fronteira_com" },
    { "de": "Augustu Zeneri", "para": "Marana", "tipo": "governa" }
  ]
}
```

- `nome`: o nome canônico como o livro escreve, no singular quando for raça ou criatura
  ("Orco", não "Orcos"). Nomes próprios com as maiúsculas do livro.
- `aliases`: outras grafias, plurais irregulares, títulos e apelidos usados no texto.
- `resumo`: texto corrido em português, fiel ao livro, que faça sentido sozinho.
- `campos`: fatos curtos em pares rótulo → valor (texto ou lista de textos). Use os rótulos
  sugeridos abaixo quando couberem; crie outros se o livro trouxer dados diferentes.
- `paginas`: páginas (números do marcador `===== página N =====`) onde o verbete é tratado
  com mais substância. No máximo 4.
- Em `relacoes`, `de` e `para` são nomes de verbetes. Toda ponta de relação deve existir como
  entidade em alguma parte; se você citar um verbete que este trecho não descreve, crie-o
  mesmo assim com um resumo de uma frase. Use `de_tipo` / `para_tipo` só para desfazer
  ambiguidade entre homônimos (por exemplo, um reino e sua capital com o mesmo nome).

## Tipos de verbete

| tipo | o que é | campos sugeridos |
|---|---|---|
| `raca` | raça jogável ou civilizada (humano, elfo, anão, pequenino, orco…) | Aparência, Expectativa de vida, Temperamento, Pontos fortes, Pontos fracos, Onde vive, Ajustes de atributo |
| `povo` | etnia, cultura, tribo ou nação dentro de uma raça | Raça, Onde vive, Costumes, Língua |
| `criatura` | monstro, animal ou ser do bestiário | Categoria, Estágio, Habitat, Comportamento, Ataques, Defesa, Energia física, Pontos fortes, Pontos fracos, Tesouro |
| `reino` | reino, império, cidade-estado ou nação | Capital, Governo, Governante, População, Raças, Religião, Idioma, Economia, Clima, Terreno |
| `regiao` | área geográfica: floresta, cordilheira, deserto, mar, rio, ilha | Clima, Terreno, Perigos, Habitantes |
| `cidade` | cidade, vila, aldeia, porto | Reino, População, Governante, Conhecida por |
| `local` | ponto específico: castelo, templo, ruína, masmorra, taverna, fortaleza | Onde fica, Função, Perigos |
| `divindade` | deus, semideus, demônio, príncipe infernal, entidade | Domínios, Símbolo, Alinhamento, Seguidores |
| `organizacao` | ordem sacerdotal, colégio de magia, guilda, exército, seita, casa nobre | Sede, Líder, Objetivo, Membros |
| `personagem` | NPC nomeado | Raça, Profissão, Cargo, Onde está, Personalidade, Objetivos, Segredo |
| `profissao` | profissão ou especialização de personagem | Atributos principais, Habilidades, Restrições |
| `magia` | magia ou lista de magias | Profissões, Evocação, Alcance, Duração, Níveis |
| `item` | objeto mágico, arma, armadura, artefato, material | Tipo, Poderes, Onde está |
| `evento` | fato histórico, guerra, cataclismo, era | Quando, Onde, Consequências |
| `regra` | mecânica de jogo: atributo, habilidade, técnica de combate, tabela, teste | Como funciona, Valores |
| `conceito` | costume, língua, moeda, calendário, lei, doença, ideia do cenário | — |
| `obra` | aventura pronta ou conto | Estágio recomendado, Onde se passa, Sinopse |

Em segredos de aventura e nas seções "Rumores e Intrigas", registre o conteúdo no campo
`Segredo` ou `Rumores` (não no resumo), para o Compendium poder escondê-los de jogadores.

## Tipos de relação

Prefira estes; crie outro (em `snake_case`, verbo no presente) só se nenhum servir.

`fica_em` (lugar → lugar maior), `capital_de`, `faz_fronteira_com`, `habita` (raça, povo ou criatura → lugar),
`governa` (personagem ou organização → lugar), `cultua` (quem → divindade), `patrono_de` (divindade → quem ou o quê),
`membro_de` (personagem → organização, povo ou raça), `lidera`, `sede_em` (organização → lugar), `parte_de`,
`tipo_de` (subtipo → tipo geral), `originario_de`, `aliado_de`, `inimigo_de`, `em_guerra_com`, `comercia_com`,
`criou`, `participou_de` (quem → evento), `ocorreu_em` (evento → lugar), `usa` (profissão → magia ou regra; criatura → item),
`pertence_a` (item → dono; magia → lista de magias), `parente_de`, `serve_a`, `se_passa_em` (obra → lugar), `aparece_em` (verbete → obra),
`relacionado_a` (último recurso).

## O que priorizar

1. Tudo que tem **nome próprio**: reinos, cidades, locais, personagens, deuses, organizações, eventos, itens.
2. Toda raça, criatura, profissão, magia e regra que o trecho **define** (e não apenas menciona).
3. As **ligações**: onde cada coisa fica, quem vive lá, quem governa, quem é vizinho, quem cultua quem,
   quem é inimigo de quem. O valor do grafo está nelas. Um lugar sem `fica_em` ou um NPC sem
   lugar é uma extração incompleta.

Não crie verbetes para termos genéricos ("floresta", "rei", "espada") nem para autores e
créditos do livro. Não copie parágrafos inteiros: resuma.
