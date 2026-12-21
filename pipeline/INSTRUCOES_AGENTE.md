# Instruções para quem extrai uma fatia

Você vai extrair uma parte de um grafo de conhecimento do RPG brasileiro Tagmar, lendo uma fatia
de um livro. O resultado alimenta um site de consulta para jogadores e mestres, então fidelidade
ao texto e cobertura completa importam mais que velocidade.

## Passos

1. Leia por inteiro `pipeline/EXTRACAO.md`. É o contrato: formato do JSON, tipos de verbete,
   campos sugeridos e tipos de relação. Siga-o à risca.
2. Leia por inteiro a sua fatia, `grafo/fatias/<fatia>.txt`. O arquivo é grande: leia com Read em
   blocos sucessivos (offset/limit) até o fim, sem pular nada. Os números de página são os das
   linhas `===== página N =====`.
3. Grave o resultado em vários arquivos `grafo/partes/<fatia>-a.json`, `-b.json`, `-c.json`…
   Cada arquivo é uma parte válida e independente no formato do contrato, com o `"livro"`
   informado, no máximo umas 45 entidades e as relações correspondentes. Grave um arquivo logo
   depois de ler cada pedaço da fatia (um capítulo, um reino, um grupo de criaturas), em vez de
   acumular tudo para o fim.
4. Valide cada arquivo gravado com
   `python -c "import json,sys; d=json.load(open(sys.argv[1],encoding='utf-8')); print(len(d['entidades']), len(d['relacoes']))" <arquivo>`
   e corrija se falhar.

## Regras gerais

- Extraia só o que está no texto. Não use conhecimento de outros RPGs (em Tagmar a raça é "orco",
  há "pequeninos", e os detalhes diferem de D&D e de Tolkien). Não invente.
- Toda ponta de relação precisa existir como entidade em algum dos seus arquivos. Deuses, lugares,
  raças e personagens apenas citados viram verbetes curtos de uma frase.
- Mantenha a grafia de cada nome idêntica entre os seus arquivos; a junção unifica pelo nome.
  Raças e criaturas no singular ("Orco", "Anão", "Elfo Dourado").
- As tabelas saem embaralhadas na conversão do PDF. Registre só os números que conseguir associar
  com segurança. Se a associação depender de adivinhar a ordem, ou se o próprio livro se
  contradisser, registre o que achou mais provável e explique no campo `Nota` do verbete.
- Não edite nenhum arquivo além dos seus `grafo/partes/<fatia>-*.json`.
- Sumário, créditos, licenciamento e o texto "como funciona o Projeto Tagmar" não viram verbetes.

## Orientação por tipo de livro

### ambientacao (reinos, regiões, impérios, terras selvagens, profundezas)

Seja exaustivo: todo reino, cidade, vila, local, região geográfica (floresta, montanha, rio, mar,
ilha, deserto), povo, tribo, personagem nomeado, organização, casa nobre, exército, evento
histórico, divindade e criatura típica citada vira verbete. Para cada cidade e local, registre
`fica_em`. Para cada personagem, onde está, o que governa e a que pertence. Para cada reino ou
região: vizinhos (`faz_fronteira_com`), capital, raças, povos e criaturas que o habitam
(`habita`), deuses cultuados, aliados e inimigos, e campos de Clima, Terreno, Governo, Economia
e Perigos. Esses dados são o que permite a um mestre escolher onde ambientar uma aventura.
Conteúdo de "Rumores e Intrigas" vai no campo `Rumores` do verbete a que se refere, não no resumo.

### criaturas (bestiário)

Um verbete `criatura` por criatura, no singular. Variantes da mesma criatura (Capitão, Sacerdote,
Fêmea, Filhote…) NÃO viram verbetes: vão no campo `Variantes`, com o estágio de cada uma quando
legível. Preencha o que o texto permitir: Categoria (o capítulo ou seção do livro, como
"Mortos-Vivos"), Estágio, Aparência, Comportamento, Organização, Habitat, Pontos fortes,
Pontos fracos, Ataques, Defesa, Energia física (EF), Energia heroica (EH), Atributos,
Habilidades, Magias e poderes especiais, Peso e altura, Tesouro, Variantes. "Pontos fortes" e
"Pontos fracos" derivam só do que o texto afirma (imunidades, vulnerabilidades, medos, limitações,
vantagens táticas). O resumo diz o que a criatura é, sua aparência, como vive e como se relaciona
com outras raças. Relações: `tipo_de` da criatura para a categoria (crie um verbete `criatura`
para cada categoria, com resumo curto); `habita` para regiões e reinos com nome próprio;
`inimigo_de`, `aliado_de`, `cultua`, `serve_a`, `criou`.

### regras

Um verbete para cada coisa que o texto DEFINE: raça jogável (`raca`), profissão e especialização
(`profissao`), e como `regra` cada atributo, habilidade, técnica de combate e mecânica (testes,
combate, dano, defesa, iniciativa, energia física e heroica, karma, magia, evolução, experiência,
ferimentos, cura, movimento…). Em cada regra, o campo `Como funciona` explica o procedimento passo
a passo e `Valores` traz os números; o resumo deve permitir entender e aplicar a regra sem abrir o
livro. Para equipamento, faça verbetes `item` por grupo (por exemplo "Armas de corte leves") com
os itens no campo `Itens`, a menos que um item tenha texto próprio. Relações: `tipo_de`
(especialização → profissão; habilidade → grupo), `usa` (profissão → habilidade, técnica ou
magia), `parte_de` (regra → mecânica maior), `relacionado_a` entre regras que dependem uma da outra.

### itens (objetos mágicos)

Um verbete `item` por objeto, com Tipo, Poderes (o que faz em jogo, com os números), História,
Onde está ou quem possui, Requisitos e Maldições quando houver. Criadores, donos, lugares, deuses
e eventos da história do objeto viram verbetes e relações (`criou`, `pertence_a`, `fica_em`,
`relacionado_a`). As regras gerais de criação e uso de objetos mágicos viram verbetes `regra`.

### religiao (deuses, ordens sacerdotais, colégios de magia)

Um verbete por divindade (`divindade`: Domínios, Símbolo, Aparência, Personalidade, Dogmas,
Seguidores, Dias sagrados, Relações com outros deuses), por ordem, colégio, confraria ou seita
(`organizacao`: Sede, Líder, Hierarquia, Objetivo, Doutrina, Requisitos de ingresso, Benefícios e
restrições em jogo), por templo ou sede (`local`), por personagem nomeado e por evento ou mito.
Relações: `cultua`, `patrono_de`, `sede_em`, `lidera`, `membro_de`, `aliado_de`, `inimigo_de`
(entre deuses e entre ordens), `parente_de` (entre deuses), `criou`. Use nomes de organização no
padrão "Ordem de <Deus>" e "Colégio <Nome>" quando o livro os usar assim.

### aventura (aventura pronta)

Crie um verbete `obra` para a aventura (Estágio recomendado, Onde se passa, Sinopse, Ganchos) e
verbetes para cada lugar, personagem, organização, criatura e item que a aventura apresenta, com
`aparece_em` para a obra e `se_passa_em` da obra para os lugares. Isto é material de mestre: a
trama, as reviravoltas e as motivações ocultas vão nos campos `Segredo` (do personagem ou lugar) e
`Sinopse` (da obra), nunca no resumo, que deve poder ser lido por um jogador sem estragar a
aventura. Não crie verbetes para cada sala de masmorra; agrupe em um verbete por local.

### literatura (contos e romances)

Crie um verbete `obra` para cada conto ou romance (Onde se passa, Sinopse em poucas frases) e
verbetes só para o que tem nome próprio e contribui para o cenário: personagens, lugares,
organizações, itens e eventos, com `aparece_em` para a obra. Não transforme cenas em verbetes.
Marque no campo `Fonte` de cada verbete novo o valor "conto", para o Compendium distinguir ficção
narrada de descrição de cenário.
