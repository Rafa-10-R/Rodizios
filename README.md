# Rodízio

![Logo Rodízio: três mini hambúrgueres](logo.svg)

Restaurantes que o Rafa (@10rafarodrigues) segue no Instagram, com endereço, rodízio, preço, tipo de comida e avaliação própria (1 a 5 estrelas + comentários).

**Nome do app:** Rodízio · **Logo:** três mini hambúrgueres (`logo.svg`, também usado como favicon).

- **299 restaurantes** na base de 04/12/2026 (644 de 650 seguidos analisados).
- Site **estático**: HTML + CSS + JavaScript puro, sem framework, sem backend, sem login.
- Hospedagem: **GitHub Pages** (grátis).

## O que tem

- Busca por nome e @username, sem diferenciar maiúsculas/minúsculas e ignorando acentos (ex.: “odo” encontra ODÔ SUSHI).
- Filtros combinados: tipo de comida (15 valores fixos), faixa de preço ($ a $$$$$ + Sem preço), bairro, estado e avaliação — incluindo **Sem avaliação**.
- Ordenação: Nome A–Z, Preço (mais barato primeiro) e Avaliação (maior primeiro).
- Perfil de cada restaurante: Instagram, tipo, endereço, bairro/cidade/estado, rodízio, preço, link para o Google Maps.
- Avaliação dentro do perfil: 5 estrelas clicáveis + comentário opcional (até 500 caracteres), editar e apagar. Salva em `localStorage` na chave `avaliacoes-restaurantes-v1`. Exportar/Importar avaliações em JSON.

## Faixas de preço

Pelo menor preço por pessoa do rodízio: $ até R$ 49,99 · $$ R$ 50–79,99 · $$$ R$ 80–109,99 · $$$$ R$ 110–149,99 · $$$$$ R$ 150+. “Sem preço” = sem rodízio ou preço não encontrado. Preços de 04/12/2026, podem ter mudado — confirme com a casa.

## Avaliação — filtro

- 5 estrelas: média ≥ 4,5
- 4 estrelas: média 3,5 a 4,4
- 3 estrelas: média 2,5 a 3,4
- 2 estrelas: média 1,5 a 2,4
- 1 estrela: média < 1,5
- Sem avaliação: nenhuma avaliação registrada

## Testar localmente

O `fetch` de `data/restaurantes.json` não funciona abrindo o arquivo direto (`file://`). Use um servidor local:

```bash
cd meus-restaurantes
python3 -m http.server 8000
```

Abra http://localhost:8000 no navegador. Confira:

- a lista mostra 299 restaurantes;
- buscar “odo” encontra ODÔ SUSHI;
- Tipo = Japonês mostra 37; Faixa = $ mostra 9; Bairro = Tatuapé mostra 14; Estado = SP mostra 237;
- Avaliação = Sem avaliação mostra 299 antes de avaliar qualquer um;
- avaliar um restaurante, recarregar a página e a nota continua lá.

## Subir no GitHub Pages

1. No GitHub, crie um repositório público chamado `meus-restaurantes`.
2. Envie todos os arquivos desta pasta (`index.html`, `app.js`, `style.css`, `README.md`, `data/restaurantes.json`).
3. Em **Settings → Pages → Build and deployment → Source**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`. Salve.
4. Aguarde 1 a 3 minutos e abra `https://SEU-USUARIO.github.io/meus-restaurantes/`.

Via terminal:

```bash
cd meus-restaurantes
git init
git add .
git commit -m "Primeira versão do webapp com 299 restaurantes"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/meus-restaurantes.git
git push -u origin main
```

## Atualizar a lista

1. Peça ao Muse: “Atualiza minha lista de restaurantes do Instagram.”
2. Substitua `data/restaurantes.json` pelo arquivo atualizado (o `id` de cada restaurante é o username, por isso as avaliações em `localStorage` continuam valendo).
3. Faça commit/push. O GitHub Pages republica em 1 a 3 minutos.
4. Atualize a data “Última sincronização” em `index.html`.

Não suba ao GitHub senhas, tokens do Instagram ou a lista completa de seguidos — só o `data/restaurantes.json` já filtrado.

## Estrutura

```
meus-restaurantes/
├── index.html
├── app.js
├── style.css
├── logo.svg                # logo: três mini hambúrgueres (também é o favicon)
├── README.md
└── data/
    └── restaurantes.json   # 299 restaurantes
```
