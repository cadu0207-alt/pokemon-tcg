# MyDeck

Site de coleção e fichário de Pokémon TCG: **[mydecktcg.com.br](https://mydecktcg.com.br)**.

JavaScript puro (vanilla), sem framework e sem etapa de build. Banco de dados, login e funções de servidor ficam no Supabase.

## Como funciona o deploy

- O GitHub Pages publica o que está na raiz da branch **`Rotower`**. O domínio vem do arquivo `CNAME`.
- Não há ambiente de homologação: **cada push na `Rotower` vai direto para o site** (em poucos minutos).
- Teste antes de enviar e prefira commits pequenos, com mensagem clara.
- O `index.html` carrega os scripts por tags `<script>`, e **a ordem das tags importa**: vários arquivos complementam funções de `app.js` e `fichario_patch.js`.
- Por isso, **não mova nem renomeie arquivos sem combinar antes**: os caminhos são usados pelo `index.html`, pelo `sw.js`, pelos workflows e pelos scripts de apoio.

## Raiz: o prefixo do nome indica o módulo

Quase tudo fica na raiz, sem subpastas por módulo.

| Arquivo / prefixo | O que é |
|---|---|
| `index.html` | Página principal; carrega todos os scripts. |
| `app.js` | Núcleo: login, carga da coleção, abas, fichários personalizados, gravação das marcações. |
| `decks.*`, `decks_data.js` | Página Decks (montador de decks). O catálogo é gerado por `scripts/build_decks_data.py`; as regras de formato e a lista de banidas ficam no topo do `decks.js`. Precisa da tabela de `sql/user_decks_14dez2026.sql`. |
| `sleeves.*` | Página Sleeves, no mesmo modelo (visual e funções) da página Fichários: barra lateral com as séries (Eras, Séries temáticas, Torneios e eventos) e o progresso de cada uma; fichários personalizados de sleeves (com Organizar); Grade, Fichário, Tabela e Dashboard; modo Foco; Ferramentas (marcar/desmarcar em lote, copiar lista); quantidade de cada sleeve; botão voltar um passo por vez. Precisa das tabelas de `sql/sleeves_15dez2026.sql`, `sql/sleeve_binders_16dez2026.sql` `sql/user_sleeves_qty_16dez2026.sql` e `sql/sleeves_ordem_cores_16dez2026.sql` (ordem personalizada das séries e cor do nome dos fichários). |
| `fichario_*.js` | Fichário: patch principal, Master Set Nacional/regionais (`masterdex`), favoritos, menus mobile e desktop. |
| `leilao*.js` | Leilão. |
| `lojas*.js` | Lojas e ofertas rastreadas, cupons e alertas de preço. |
| `inicio*.js`, `notificacoes.js`, `wild_pokemon.js` | Página inicial, notificações e minigame. |
| `_ocultos/` | Recursos escondidos (Rifas, e notas de Gastos/Venda de Produtos) — ver `_ocultos/LEIAME.md`. |
| `sw.js`, `manifest.json`, `pwa_install.js` | Service worker e instalação como aplicativo (PWA). |
| `CNAME`, `robots.txt`, `sitemap.xml`, `llms.txt` | Domínio, SEO e indexação. |

## Pastas

| Pasta | Conteúdo |
|---|---|
| `assets/`, `img/` | Imagens do site (`assets/wild/` tem os sprites do minigame). |
| `cards/` | Catálogo de cartas, um arquivo por coleção (`cards_sv1.js`, `cards_me04.js`…). Variantes em japonês e chinês terminam em `_jp` e `_cn`. Os `legacy_*.js` (coleções antigas) continuam na raiz. |
| `data/` | Catálogos antigos de cartas. |
| `scripts/` | Scripts de apoio em Python e Node (importar coleções, sprites, histórico de preços). Não fazem parte do site. |
| `sql/` | Migrações e configurações do banco, com a data no nome. São executadas manualmente no Supabase. |
| `supabase/functions/` | Edge functions do Supabase (código que roda no servidor). |
| `.github/workflows/` | Rotinas automáticas: atualizar preços, snapshots diários de preço e de valor da coleção, publicar o changelog e checar a sintaxe dos `.js`. |
| `changelog/` | Uma nota por atualização do site. |
| `atacado_toybox/` | Catálogo e imagens do atacado da loja Toybox. |

## Comentários com nomes antigos

Vários comentários no código citam `cards_*.js` e `*.sql` só pelo nome, sem a pasta (`cards/`, `sql/`), porque os arquivos foram movidos depois. Os caminhos usados de verdade (tags `<script>`, lista `LAZY_SET_SCRIPTS` do `app.js`, scripts de snapshot e de preços, workflows) já estão atualizados.

## Banco de dados

Mudanças no banco entram como um arquivo `.sql` em `sql/`, com a data no nome, aplicado manualmente no Supabase. O site não cria nem altera tabelas sozinho.

Nos `.sql` já aplicados, e-mails de pessoas e telefones foram trocados por placeholders (`EMAIL_NOME@exemplo.com`, `55XXXXXXXXXXX`). Esses scripts são só registro do que já está no banco: não rode de novo sem colocar os valores reais.

## Cuidados ao mexer no fichário

Teste todos os modos: fichário oficial, fichários personalizados, Master Set e impressão (PDF).

## O que não vai para o GitHub

Rascunhos e análises internas (`_claude_tmp/`, `_to_delete/`, `debug_screenshots/`, `ANALISE_*.md`, `LOG_ATUALIZACOES_*.md`) e o `.env` ficam só no computador, listados no `.gitignore`. **Chaves e senhas nunca entram no repositório.**
