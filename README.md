# Rodízio

![Logo Rodízio: garfo e prato](logo.png)

Restaurantes que o Rafa (@10rafarodrigues) segue no Instagram, com endereço, rodízio, preço, tipo de comida e avaliação própria (1 a 5 estrelas + comentários).

**Nome do app:** Rodízio · **Logo:** garfo e prato verde-escuro com seta âmbar (`logo.png`, também usado como favicon).

- **299 restaurantes** na base de 04/12/2026 (644 de 650 seguidos analisados).
- Site **estático**: HTML + CSS + JavaScript puro, sem framework, sem backend, sem login.
- Hospedagem: **GitHub Pages** (grátis).

## Design (redesign de 05/12/2026)

- Cabeçalho compacto (68 px), fundo claro, logo + “Rodízio” e menu ⋮ com Exportar/Importar avaliações.
- Busca em destaque, placeholder “Buscar restaurante ou culinária”.
- Contagem dinâmica (“299 restaurantes” / “X restaurantes encontrados”), botão Filtros com badge, chips de categoria (Todos, Churrascaria, Japonês, Pizzaria, Hamburgueria) e filtros recolhidos em bottom sheet (mobile) / painel (desktop).
- Cards brancos com nome em destaque, chip de tipo, preço por pessoa ou “Preço não informado”, localização, selo “Rodízio confirmado” e avaliação.
- Paleta: verde #173D32, âmbar #E7A64B, fundo #F7F5EF, cards #FFFFFF. Fonte Inter (Google Fonts) com fallback system-ui.

## O que tem

- Busca por nome, @username e tipo de comida, sem diferenciar maiúsculas/minúsculas e ignorando acentos (ex.: “japonês” mostra 37; “odo” encontra ODÔ SUSHI).
- Filtros combinados: tipo de comida (15 valores fixos), faixa de preço ($ a $$$$$ + Sem preço), bairro, estado e avaliação — incluindo **Sem avaliação**.
- Ordenação: Nome A–Z, Preço (mais barato primeiro) e Avaliação (maior primeiro).
- Perfil de cada restaurante: Instagram, tipo, endereço, bairro/cidade/estado, rodízio, preço, link para o Google Maps.
- Avaliação dentro do perfil: 5 estrelas clicáveis + comentário opcional (até 500 caracteres), editar e apagar. Salva em `localStorage` na chave `avaliacoes-restaurantes-v1` e, se a sincronização estiver configurada, também no arquivo `avaliacoes.json` do repositório no GitHub (ver “Salvar avaliações no GitHub”). Exportar/Importar avaliações em JSON.

## Salvar avaliações no GitHub (nuvem)

Sem sincronização, as avaliações ficam só no aparelho e se perdem ao limpar os dados do site ou desinstalar o app. Com a sincronização ligada, elas também vão para o arquivo `avaliacoes.json` na raiz do repositório — e voltam ao abrir o app em outro aparelho (ou no mesmo, depois de limpar os dados).

**O token fica só no seu aparelho.** Ele nunca vai para o código nem para o repositório. O arquivo `avaliacoes.json` é público, como o repositório: quem abrir o repositório consegue ver suas avaliações (estrelas, comentário e data — nenhum dado pessoal além disso).

### Criar o token (no celular)

1. No Chrome, abra https://github.com/settings/tokens?type=beta e faça login no GitHub, se precisar.
2. Toque em **Generate new token**.
3. Em **Token name**, escreva `Rodízio`.
4. Em **Expiration**, escolha **90 days** (depois é só criar outro) ou **1 year**.
5. Em **Repository access**, escolha **Only select repositories** e marque **Rodizios**.
6. Em **Repository permissions**, abra **Contents** e escolha **Read and write**. Deixe todas as outras permissões em **No access**.
7. Role até o fim e toque em **Generate token**.
8. **Copie o token agora** — ele começa com `github_pat_` e só aparece uma vez. Guarde-o com cuidado: quem tiver esse token consegue escrever no seu repositório.

### Colar o token no app

1. Abra o site do Rodízio, toque no menu **⋮** e em **Configurar sincronização**.
2. Cole o token no campo e toque em **Salvar token e sincronizar**.
3. O menu passa a mostrar **“Sincronizado em HH:MM”**. Pronto — a partir daí, cada avaliação salva ou apagada é enviada ao GitHub em segundo plano.

Para trocar ou remover o token, volte em **Configurar sincronização** e toque em **Remover token**. As avaliações continuam salvas no aparelho.

### Revogar o token

No GitHub, em **Settings → Developer settings → Personal access tokens → Fine-grained tokens**, toque no token `Rodízio` e em **Delete**. O app volta a mostrar que o token é inválido — é só configurar um novo.

### Como funciona

- Ao abrir o app com token, ele baixa o `avaliacoes.json` do GitHub e mescla com as avaliações do aparelho: por restaurante, vence a avaliação com a data mais recente; em empate, vence a do aparelho. Nada some: o que só existe de um lado continua.
- Ao salvar ou apagar uma avaliação, o app envia a lista mesclada ao GitHub (API de conteúdo, branch `main`, mensagem “Atualiza avaliações”).
- Apagar também sincroniza: a exclusão é registrada com a data, para o GitHub não trazer a nota apagada de volta. Se o restaurante for avaliado de novo depois, com data mais recente, a nota volta.
- Sem internet ou com token inválido/expirado, o app avisa no menu e mantém a avaliação no aparelho — nunca perde a avaliação local por falha de rede.
- O service worker não guarda o `avaliacoes.json` em cache: ele sempre busca a versão mais nova.

## Faixas de preço

Pelo menor preço por pessoa do rodízio: $ até R$ 49,99 · $$ R$ 50–79,99 · $$$ R$ 80–109,99 · $$$$ R$ 110–149,99 · $$$$$ R$ 150+. “Sem preço” = sem rodízio ou preço não encontrado. Preços de 04/12/2026, podem ter mudado — confirme com a casa.

**Regra de rodízio (05/12/2026):** festival e buffet à vontade com preço fixo por pessoa contam como rodízio no app, e o texto do preço deixa claro quando é festival/buffet. Buffet por quilo e buffet só para eventos não contam.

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

## Instalar o app

O Rodízio é um PWA (app instalável). Para instalar, o site precisa estar no ar em HTTPS — o GitHub Pages já tem HTTPS — e os arquivos `manifest.json`, `sw.js`, `icon-192.png` e `icon-512.png` precisam estar no repositório, junto com os demais.

**No Android (Chrome):**

1. Abra o site no Chrome.
2. Toque nos três pontinhos ⋮ no canto superior direito.
3. Toque em **Instalar app**. Se o Chrome mostrar outro nome, toque em **Adicionar à tela inicial**.
4. Confirme. O ícone do Rodízio — o logo de garfo e prato — aparece na tela inicial e abre o app em tela cheia, sem a barra do navegador.

**No iPhone (Safari):**

1. Abra o site no Safari.
2. Toque em **Compartilhar** (o quadrado com a seta para cima).
3. Toque em **Adicionar à Tela de Início**.
4. Confirme.

Depois de instalado, o app abre mesmo sem internet (com a última lista de restaurantes carregada). As avaliações ficam salvas neste aparelho, em `localStorage` — use Exportar para fazer backup, ou ative a sincronização com o GitHub (ver seção acima).

## Subir no GitHub Pages

O repositório do projeto é o **Rafa-10-R/Rodizios** (público, branch `main`), já com o GitHub Pages ligado em `https://rafa-10-r.github.io/Rodizios/`.

1. Envie todos os arquivos desta pasta (`index.html`, `app.js`, `style.css`, `logo.png`, `manifest.json`, `sw.js`, `icon-192.png`, `icon-512.png`, `README.md`, `avaliacoes.json`, `data/restaurantes.json`). O `logo.svg` antigo não é mais usado e pode ser apagado do repositório.
2. Se for a primeira vez, em **Settings → Pages → Build and deployment → Source**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`. Salve.
3. Aguarde 1 a 3 minutos e abra `https://rafa-10-r.github.io/Rodizios/`.

Via terminal:

```bash
cd meus-restaurantes
git init
git add .
git commit -m "Primeira versão do webapp com 299 restaurantes"
git branch -M main
git remote add origin https://github.com/Rafa-10-R/Rodizios.git
git push -u origin main
```

**Nunca suba tokens do GitHub** (nem o token de sincronização) para o repositório, para o zip nem para esta documentação. O token fica só no navegador, na chave `rodizio-github-token`.

## Atualizar a lista

**No app — botão “Atualizar lista”:** ao lado de “Filtros”, recarrega a lista com a última versão já publicada no GitHub, ignorando o cache, e mostra a data/hora da última atualização. Ele **não** busca o Instagram direto do celular (a conta é privada e o navegador não permite essa consulta). Menu ⋮ → **Verificar novos do Instagram** explica isso e lembra que a checagem é semanal.

**Novos do Instagram — checagem semanal da Muse:** uma vez por semana (ou quando o Rafa pedir no chat **“Atualizar restaurantes do Instagram”**), a Muse roda o workflow salvo `rodizio-sync-instagram`: busca os seguidos atuais no Instagram, compara com a lista com o script `scripts/sync_instagram.py` (dedupe por username em minúsculas, sem @), pesquisa só os restaurantes novos e acrescenta sem duplicar. Quem deixa de seguir continua na lista. As avaliações não são tocadas.

1. Peça ao Muse: “Atualiza minha lista de restaurantes do Instagram.”
2. Substitua `data/restaurantes.json` pelo arquivo atualizado (o `id` de cada restaurante é o username, por isso as avaliações em `localStorage` continuam valendo).
3. Faça commit/push. O GitHub Pages republica em 1 a 3 minutos.
4. Depois, toque em **Atualizar lista** no app para trazer a lista nova.

Não suba ao GitHub senhas, tokens do Instagram ou a lista completa de seguidos — só o `data/restaurantes.json` já filtrado.

## Estrutura

```
meus-restaurantes/
├── index.html
├── app.js
├── style.css
├── logo.png                # logo: garfo e prato (também é o favicon)
├── manifest.json           # PWA: nome, cores e ícones do app instalável
├── sw.js                   # PWA: service worker (cache/offline)
├── icon-192.png            # PWA: ícone 192x192 (garfo e prato, fundo #F7F5EF)
├── icon-512.png            # PWA: ícone 512x512 (garfo e prato, fundo #F7F5EF)
├── README.md
├── avaliacoes.json       # avaliações sincronizadas com o GitHub (começa vazio: {})
└── data/
    └── restaurantes.json   # 299 restaurantes
```
