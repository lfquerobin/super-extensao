# Componentes da interface — 2.0.1

## Ciclos 04 a 10

O mapa usa alvos de 28 px e protege o trajeto diagonal até o menu. O seletor de destino usa o caminho da pasta e confirma o movimento pela API de favoritos. A árvore de repositórios permanece somente para leitura.

O leitor preserva o trecho por bloco e posição no texto. A largura proporcional usa 60 ch. Foco em três linhas, rodapé compacto e imersão funcionam com o carregamento sob demanda.

Os componentes compartilhados diferenciam avisos por símbolo e texto. A VPN consulta a rota da aba em separado da conexão, sem expor a URL na resposta. A sincronização preserva os campos editados durante falhas transitórias.

O popup e a página de opções compartilham os formulários, validações e avisos. Edite os parciais em `ui/templates/popup/` e gere as páginas com `npm run build:ui`. Apenas o popup carrega o controle de altura. A página de opções usa a janela inteira e indexa rótulos locais. Nomes de contas, sites, favoritos e valores digitados ficam fora do índice.

A matriz nativa inclui navegação por teclado, cores forçadas, movimentação entre pastas, leitura após mudança de largura, estado da aba, confirmação de limpeza e abertura de uma lista de 100 sites nas configurações.

## Ciclo 03 · Microinterações

| Ação | Variável | Duração |
| --- | --- | --- |
| Pressionar | `--motion-press` | 80 ms |
| Passar o mouse ou alternar um interruptor | `--motion-control` | 150 ms |
| Abrir painéis e apresentar avisos | `--motion-enter` | 180 ms |
| Fechar diálogos persistentes e menus | `--motion-exit` | 120 ms |

Aplique `--motion-colors` nos controles. Preserve o contorno de teclado imediato e a área de clique. Um botão com ícone reduz apenas o desenho ao ser pressionado. O indicador do interruptor percorre 13 px por transformação. No mapa de favoritos, a preferência de movimento reduzido do sistema desativa as transições e a suavização da câmera.

O estado de carregamento usa `aria-busy`. Sem barra de progresso, o indicador aparece após 180 ms para evitar um flash em gravações rápidas. Com progresso desconhecido, a faixa percorre a barra. Com valor conhecido, o indicador acompanha o valor fornecido. Sucesso, aviso e erro usam os estados de persistência já existentes.

Ao fechar o editor da Nova guia, `UiDialog` libera o foco e aguarda apenas a transição de opacidade para desmontar o conteúdo. A reabertura cancela essa espera. Sem transição disponível a remoção é imediata. Confirmações descartáveis mantêm a remoção imediata ao confirmar ou cancelar. A câmera, a rolagem do leitor e as trocas de fundo conservam seus tempos próprios.

Os testes em `scripts/check-motion-native.cjs` exercitam os dois modos de movimento. O teste do editor em `scripts/check-newtab-native.cjs` verifica Escape, retorno do foco e reabertura. O teste unitário em `tests/newtab-editor.test.cjs` controla a ordem de conclusão das transições para reproduzir interrupções.

## Ciclo 01 · Sistema visual compartilhado

A paleta, a fonte, os raios e as sombras ficam em `ui-theme.css`. A escala de medidas e os estados ficam em `ui-components.css`, importado pelo tema. Ao criar uma tela, use os componentes do catálogo e deixe os estilos do módulo cuidarem da disposição e dos tamanhos específicos da tela.

| Uso | Referência |
| --- | --- |
| Texto | 10 px em legendas, 11 em descrições, 12 em controles, 13 no corpo e 14 em títulos de seção |
| Títulos maiores | 16 px em cabeçalhos, 19 em destaques e 28 em páginas avulsas |
| Espaçamento | `--space-1` a `--space-5` correspondem a 4, 8, 12, 16 e 24 px. O rótulo fica a 6 px do campo. |
| Ações | 36 px de altura mínima, 30 em ações compactas e 40 em campos e atalhos principais do mapa. O ícone da ação mede 16 px. |
| Cantos | 8 px em controles, 12 em cartões e 16 em diálogos |
| Profundidade | Cartões comuns usam borda. Use `--shadow` em controles flutuantes, `--shadow-menu` em menus e `--shadow-dialog` em diálogos. |

A aba selecionada usa sublinhado e destaque violeta. Os estados de passar o mouse e pressionar têm fundos próprios. Controles desabilitados preservam seu estado, e campos com `aria-invalid="true"` ou `:user-invalid` recebem borda reforçada. Os avisos de atenção e erro usam fundo tonal e faixa lateral. Mantenha a mensagem em texto para explicar o estado.

A escala se aplica aos controles do leitor. O tamanho, a largura e a entrelinha do capítulo continuam sob controle do leitor. O mapa mantém o tamanho dos nós e a geometria dos atalhos.

Depois de alterar estilos compartilhados, regenere os painéis com `npm run build:panels`. Para mudanças nos módulos, use `npm run build:interfaces`. Os testes em `tests/ui-components.test.cjs` medem o contraste e comparam os módulos. A CI executa `scripts/check-design-system-native.cjs` para validar os estados reais do popup nos navegadores.

## Integração dos controles na 1.9.51

O catálogo tem 19 tipos. Os adaptadores de HTML, DOM, Vue e React usam a mesma definição de interruptor. Dentro de `ui-toggle`, use `<ui-switch id="exemplo" />`. O HTML gerado mantém o checkbox nativo com `role="switch"`. Os 18 interruptores do popup seguem esse padrão. O gerador `cleanupPanel` monta as três telas de filtros por site com os IDs próprios de cada destino.

O popup usa `SuperUi.create` para criar controles de listas e confirmações. A função `openModal` coordena o foco, Escape e a restauração do disparador. O botão inicial de uma confirmação continua sendo Cancelar. A Nova guia também usa o adaptador React com referências a elementos nativos no mapa e no Spotify. A movimentação do mapa e a edição em linha continuam específicas dos widgets.

Em Vue, `UiControl` aceita `v-model` e `UiNotice` traduz `kind` para a variante correspondente. A apresentação de gravações da Sincronização e VPN usa `savePresentation` em `ui/async-state.js`. Um valor inválido pede correção no campo. Só uma falha de persistência oferece nova tentativa. Gravações em andamento e concluídas ficam silenciosas. A fila e a aplicação dos valores continuam sob responsabilidade dos fluxos de cada módulo.

### Verificações de regressão

`npm run check:ui` confere os artefatos e executa `scripts/check-ui-components.cjs`. O script verifica os templates, as telas de VPN, as views Vue e os arquivos TSX do editor e dos widgets. Detecta classes básicas repetidas em componentes e controles nativos que copiam classes literais do catálogo ou o papel de interruptor. Controles específicos sem essas marcações e classes construídas dinamicamente exigem revisão manual.

`tests/ui-components.test.cjs` também detecta propriedades repetidas para o mesmo seletor em regras distintas de primeiro nível nas folhas principais. Declarações alternativas dentro da mesma regra e estilos condicionais ficam fora dessa verificação.


Na 1.7.43, os campos do popup mantêm o grid e o espaçamento `--field-gap` de `.ui-field`. A classe local `.field` aplica margens externas; ela não substitui o layout nem adiciona uma segunda margem entre rótulo e controle.

## Inclusão e exclusão na limpeza — 1.7.41

`ui/cleanup-editors.cjs` gera o seletor de modo, seu estado vazio e os três editores com IDs estáveis. Os controles gravam automaticamente; o fieldset fica bloqueado enquanto o modo é persistido para não editar a lista anterior sob um rótulo novo. A prévia/importação usa tipo e modo como destino, com invalidação de respostas antigas. O contrato fica em `rules.js`. [Escopo e validação](limpeza-por-site.md).

## Módulos opcionais — 1.7.40

A área Módulos usa switches nativos do catálogo e a mesma política de gravação automática. Ela permanece acessível quando todos os recursos estão desligados. O estado é aplicado pelo worker antes de confirmar a gravação e recarregar a extensão; o carregador dos painéis respeita as preferências. [Efeitos e limites](modulos.md).

## Política de configurações — 1.7.39

Configurações válidas são persistidas automaticamente, sem botões Salvar/Aplicar. `ui/autosave.js` serializa as gravações de perfis/OAuth e regras VPN, conserva o último valor enquanto a anterior termina e permite repetir falhas sem apagar o campo. Ao concluir qualquer ação, atualize os controles, listas e contadores e retire a indicação de progresso sem exibir mensagens de sucesso. Dados inválidos continuam no formulário com aviso. A navegação interna aguarda as gravações e permanece na tela quando há erro pendente.

Na Nova guia, as chaves dos fundos são gravadas automaticamente no armazenamento local. Escritas no registro compartilhado de Unsplash/GIPHY são serializadas; a atualização da imagem aguarda uma pausa de 300 ms na digitação para evitar requisições para cada caractere. Essa espera não adia a persistência. Limpeza, abas, autoplay e demais configurações da Nova guia já gravavam automaticamente. Adicionar/importar/criar e ações destrutivas continuam explícitas.

## Fluxos compartilhados — 1.7.31

Além das primitivas visuais, os seguintes fluxos têm uma fonte comum:

| Fonte | Consumidores e contrato |
| --- | --- |
| `ui/bookmark-importer.js` | Limpeza e VPN: montagem dos controles, solicitação síncrona de permissão no clique, carregamento de pastas, seleção, subpastas, prévia, duplicados, importação, erro e nova tentativa. O adaptador injeta normalização, destino e persistência. Respostas tardias não importam em outro destino nem após descarte. |
| `ui/domain-editor.js` | Entrada, botão Adicionar, Enter, validação pelo adaptador, prevenção de adições concorrentes, contagem e estado vazio. Não limpa texto inválido nem descarta texto digitado durante uma gravação pendente. |
| `ui/cleanup-editors.cjs` | Gera os três formulários de exceções da limpeza a partir do mesmo editor, preservando IDs, traduções e chaves independentes. Os templates incluem apenas a configuração de cada destino. |
| `ui/domain-list.js` | Listas da limpeza, VPN e autoplay. A linha pode ter descrição e seletor de ação; conserva rolagem, limite de altura e remoção acessível. O autoplay injeta Permitir/Bloquear e suas gravações. |
| `ui/bookmark-preview.js` | Cartão de prévia com todos os domínios e marcação dos já existentes. |
| `ui/async-state.js` | Carregamento, erro, estado vazio e nova tentativa. Usado pelo importador, recursos/servidores da VPN e, via `UiAsyncState`, pelas telas de perfis e conexões da sincronização. |
| `ui/confirmation.js` | Confirmações explícitas da limpeza, saída/liberação/abandono de rascunho da VPN, exclusão de perfil/sincronização forçada e redefinição da nova guia. Usa diálogo modal nativo com textos seguros, foco inicial em Cancelar, Escape, circulação de foco, restauração do foco e cancelamento ao encerrar a página. |
| `vpn/source/screens/` | Conexão, servidores, recursos e conta em módulos próprios. `app.js` conserva estado, eventos, integração com o motor e ciclo de vida. |

O editor da limpeza continua gravando automaticamente. Na 1.7.39, importar na VPN aplica automaticamente a lista ao modo selecionado; alterações das configurações também persistem e aplicam sem Salvar. A interface não concede controles bloqueados por política nem altera o estado de proteção por conta própria. Uma confirmação de liberação da VPN fica inválida se o estado da conexão mudar enquanto o diálogo estiver aberto.

Na 1.7.38, a sincronização usa o compilador próprio `scripts/sync-webpack.cjs`, sem Babel nem ferramentas Vue 2. Os módulos UMD compartilhados mantêm seus exports CommonJS. O requisito mínimo da extensão é Chromium 116.

Validação da entrega: **483 testes aprovados**, interfaces de VPN/sincronização/nova guia compiladas, TypeScript do worker e da interface VPN aprovado e `check:ui` aprovado. O cenário adicional de autenticação do proxy passou no teste nativo local descrito em `vpn-validacao-pc.md`.

### Conclusão da unificação — 1.7.35

- `ui/vue-structures.js` fornece `UiFolderTree`, `UiModal`, `UiSteps` e `UiWizardStep`. A seleção hierárquica conserva IDs exatos e expansão nativa. Na 1.7.39, selecionar aplica imediatamente; Escape fecha sem reverter uma alteração aplicada. O assistente monta etapas sob demanda, preserva controles visitados e leva o foco ao título da etapa ativa.
- `ui/vue-validated.js` centraliza os controles HTML nativos para Vue 3 e as regras de validade dos campos/formulários. `sync/source/components/ui/engine.js` é somente um reexport de compatibilidade. Modelos, regras de validação, slots e injeção permanecem preservados.
- O adaptador React fornece `UiEditorCard`, `UiDisclosure`, `UiModal` e `UiAsyncState`. Fundos e widgets usam o mesmo cartão de edição; seções de exibição/fonte usam disclosure nativo operável por teclado. Erros de importação aparecem no painel, sem alerta bloqueante e sem apagar configurações inválidas.
- `ui/modal.js` concentra abertura, Escape, circulação de foco e restauração do disparador para diálogos Vue/React. A página de recuperação da VPN usa `ui/confirmation.js`, com foco inicial em Cancelar e invalidação ao recuperar a conexão ou descartar a página.
- `ui/async-state.js` centraliza apresentação de carregamento, erro, aviso, sucesso e vazio; progresso determinado é limitado a 0–100, e progresso sem medição usa a barra nativa indeterminada. Perfis/pastas da sincronização, importação/provedores/erros da Nova guia e status/relatórios da limpeza usam essa base. Textos externos continuam escapados ou renderizados como nós de texto.

O escopo de componentes compartilhados desta etapa está concluído. Configurações e regras de cada provedor/widget permanecem em seus módulos: são composições específicas sobre a biblioteca comum, não cópias de controles. Vue 3 e React são as dependências de interface; Vuetify e Vuex foram removidos na 1.7.38. A migração dos motores e provedores é um trabalho separado.

Validação nativa usa perfis/dados fictícios; não comprova autenticação de todos os provedores nem todos os estados do perfil pessoal. Roteiros: `scripts/check-interface-native.cjs` e `scripts/check-newtab-native.cjs`, com Playwright e `CHROMIUM_PATH`. Capturas ficam em `work/ui-review`, fora do Git. A conferência no perfil pessoal continua sendo uma validação de uso, não uma migração de componentes pendente.

Ajuste visual 1.6.11: a barra da esquerda e o botão Super Extensão compartilham `--newtab-controls-inset` (12 px) e `--newtab-controls-height` (46 px). A barra esquerda usa 50% de opacidade em repouso e 100% em hover ou foco interno de teclado. A transição é desativada quando o sistema solicita movimento reduzido.

Ajuste visual 1.6.10: a barra de controles da página inicial usa `UiActions` e `UiButton`, com cores do tema global, borda e raio comuns, ícones de 16 px e botões de 36 px. Configurações, widgets e tela cheia ficam visíveis e acessíveis por teclado, com nomes e estados ARIA. O indicador de carregamento e o botão de erros continuam condicionais.

Ajuste visual 1.6.9: os campos de idioma e fuso horário do editor ficam em `UiStack`, com 12 px de separação entre linhas. O botão nativo de seleção de arquivos reserva 12 px até o nome do arquivo. O controle de pausa do Unsplash fica somente na página inicial, junto dos créditos da imagem; foi removido das configurações de intervalo.

Revisado em 11 de novembro de 2026. As telas usam um catálogo comum de componentes com adaptadores para HTML, DOM, Vue e React. Tema, cores, medidas e foco ficam em `ui-theme.css` e `ui-components.css`. Os componentes não acessam armazenamento, rede, credenciais ou motores.

## Fontes e responsabilidades

| Fonte | Responsabilidade |
| --- | --- |
| `ui/catalog.json` | Tags nativas, classes, atributos padrão e variantes permitidas |
| `ui/render.cjs` | Expansão dos componentes declarativos em HTML nativo, na compilação e na VPN |
| `ui/dom.cjs` → `ui.js` | Criação dos controles dinâmicos do popup com nós DOM |
| `ui/vue.js` | Componentes funcionais `Ui*` para Vue, sem elemento adicional |
| `ui/vue-validated.js` | Controles `Sync*` HTML nativos; estruturas de diálogo, árvore e assistente são reexportadas de `ui/vue-structures.js` |
| `ui/vue.css` | Aparência dos controles validados, separada do layout das telas |
| `newtab/src/ui/index.tsx` | Componentes React do editor, fundos, widgets e controles auxiliares |
| `ui/templates/` | Fontes das páginas estáticas; popup separado em seções e rodapé |
| `ui-components.css` | Aparência e espaçamento dos componentes comuns |
| CSS de cada módulo | Composição específica, como grupos de países e editor de widgets |

React e Vue 3 permanecem como dependências. Os controles `Sync*` usam elementos HTML e não herdam componentes Vuetify. Os contratos de valores, eventos, slots e referências são explícitos. O estado da sincronização usa `reactive` e uma fachada `state`/`commit`/`dispatch`, sem Vuex. Motores, autenticação e conectores continuam pelas fronteiras existentes.

## Catálogo

| Componente | Uso |
| --- | --- |
| `button` | Ação nativa com `type="button"` por padrão; formulários exigem `type="submit"` explícito |
| `field`, `control` | Rótulo e campo; variantes `input`, `select` e `textarea` |
| `check`, `toggle`, `switch` | Rótulos de caixas de seleção e de interruptores, e o próprio interruptor |
| `card`, `fieldset` | Cartões e grupos de campos, com variantes semânticas |
| `stack`, `form`, `actions` | Organização vertical, formulário e grupo de ações com quebra de linha |
| `heading`, `title`, `note` | Cabeçalhos, títulos e descrições |
| `notice`, `empty` | Avisos e estados vazios |
| `nav`, `tab`, `sr` | Navegação e texto para leitores de tela |

As variantes visuais continuam nas classes `ui-button-primary`, `ui-button-secondary`, `ui-button-danger`, `ui-button-compact`, `ui-notice-error`, `ui-notice-warning` e `ui-notice-success`. `ui-card-framed` reserva o preenchimento para o corpo do cartão. Buscas compostas usam `ui-search ui-focus-within`. Controles especiais React, como checkbox, range, cor e arquivo, recebem classes específicas.

O catálogo define a estrutura e o CSS comum define sua apresentação. Não copie a implementação de um campo nem valores de cor/foco para outra tela. Use o adaptador correspondente e deixe os estilos locais cuidarem da composição.

## Usar os adaptadores

### HTML estático e VPN

```html
<ui-stack>
  <ui-field for="token">Chave de API</ui-field>
  <ui-control id="token" type="password" />
  <ui-actions>
    <ui-button type="button">Importar</ui-button>
  </ui-actions>
</ui-stack>
```

`build:ui` expande os templates estáticos antes da instalação. Na VPN, `renderUi` expande os templates ao renderizar a tela. A saída é HTML nativo. Não há custom elements, Shadow DOM ou observador de mutações para montar os componentes do popup.

`renderUi` aceita apenas templates controlados pelo projeto e não sanitiza HTML arbitrário. Na VPN, valores externos continuam passando por `escapeHtml` antes da interpolação. O adaptador DOM transforma strings em nós de texto.

```js
const remove = SuperUi.create("button", {
  className: "ui-button-compact ui-button-danger",
  attrs: { "aria-label": "Remover domínio" },
  on: { click: onRemove }
}, "×");
```

### Vue e React

Vue registra `Ui*` globalmente. Campos nativos simples podem continuar com o `v-model` do compilador e a classe `ui-control`; `UiControl` recebe `value` e eventos nativos explícitos para texto e seleção simples. Os formulários de provedores usam `SyncTextField`, `SyncSelect`, `SyncSwitch`, `SyncForm`, `SyncDialog`, `SyncTree` e os demais adaptadores validados. Não substitua esses controles por inputs nativos sem cobrir suas regras e eventos.

React importa `UiField`, `UiInput`, `UiSelect`, `UiTextarea`, `UiButton`, `UiCard`, `UiStack`, `UiActions`, `UiNote` e `UiNotice` de `src/ui`. Propriedades e eventos permanecem os das tags correspondentes. Os componentes preservam valores controlados e não contêm regras dos provedores de imagens. O painel de chaves é a mesma composição para Unsplash e GIPHY.

## Compilar

Node.js 20 ou superior, na raiz:

```sh
npm ci
npm run setup:sync
npm run setup:vpn
npm run setup:newtab
npm run build:interfaces
npm run check:ui
npm test
```

`build:interfaces` gera as páginas estáticas e compila sincronização, VPN, nova guia e estilos dos painéis. Não recompila os workers. Os arquivos gerados continuam versionados e a instalação sem compactação dispensa Node.js.

| Alteração | Regenerar |
| --- | --- |
| Templates estáticos ou adaptador DOM | `npm run build:ui` |
| Catálogo comum | `npm run build:interfaces` |
| Adaptador/skin Vue ou tela de sincronização | `npm run build:sync` |
| Templates da VPN | `npm run build:vpn-ui` |
| Adaptador React ou editor da nova guia | `npm run build:newtab` |
| `ui-components.css` | `npm run build:panels`; páginas independentes importam o CSS diretamente |

Não edite `popup.html`, `spare-tab.html`, `newtab/index.html` ou `ui.js` diretamente. As fontes estão em `ui/templates/`, `ui/dom.cjs` e `ui/catalog.json`. `check:ui` detecta divergências entre fontes e artefatos instalados.

## Tema, idioma e acessibilidade

`SuperPreferences.bindTheme(element, onChange?)` aplica `data-super-theme` e retorna a função de descarte. O tema sistema acompanha mudanças do sistema operacional. A preferência de idioma mantém a chave `tabliss/config/locale`; os módulos observam o mesmo valor. Textos permanecem nos catálogos existentes.

Rótulos e campos preservam associações, IDs, atributos ARIA, estados desabilitados e tipos de botão. A escala usa espaços de 4, 8, 12, 16 e 24 px. Campos comuns têm altura mínima de 40 px, intervalo de 6 px para o rótulo e raio de 8 px. Botões comuns têm pelo menos 36 px. O cabeçalho usa seletores de 36 px e as listas admitem ações compactas de 30 px. Navegação e alça de redimensionamento permanecem fora da rolagem.

### Estados e exceções na 1.9.40

Use `--control-border` nos campos e no contêiner de buscas compostas. Reserve `--line` para cartões e divisórias. A busca do Mapa de favoritos sinaliza foco no painel e seleção com uma barra lateral. O seletor de ordenação mantém a altura compacta e tem superfície opaca.

O contorno interno de 2 px fica no contêiner de `.ui-focus-within` e usa `--bg` em `.ui-button-primary`. A exceção à regra de foco interno é `.ui-switch`, que precisa de 4 px livres ao redor para separar o anel da trilha. Em cores forçadas, o interruptor usa cores do sistema. A posição do indicador muda mesmo com movimento reduzido. Botões habilitados distinguem hover de pressionamento pelo brilho.

Em Autoplay, passe a chave traduzível a `notifyMessage` para atualizar o aviso ao mudar de idioma. Falhas de leitura, JSON ou estrutura não exibem o diagnóstico nem o conteúdo do arquivo. O erro usa `role="alert"` e o seletor de arquivo é limpo para permitir nova tentativa. A persistência continua na fila de salvamento automático. A Sincronização mantém os avisos de backup da 1.9.38.

## Verificação

Os testes de contrato cobrem semântica HTML, formulários, conteúdo escapado, estados desabilitados, referências e valores/eventos controlados no Vue, valores controlados no React e correspondência dos artefatos estáticos. Os testes existentes cobrem navegação, idiomas, perfis, rascunhos, autorização, backup, regras e estados da VPN. O teste de logs aceita LF e CRLF, respeitando a exportação nativa do Windows.

Veja [validacao.md](validacao.md) para resultados e limites da conferência no navegador. Testes DOM não comprovam geometria nem autenticação ou tráfego real.


## Listas dos seletores — 1.7.49

O catálogo continua produzindo `<select>`/`<option>` nativos. A personalização visual é feita em `ui-components.css` e recompilada nos painéis: superfície do tema, borda/sombra discreta, cantos arredondados, opções com altura mínima de 36px, destaque grafite em hover/foco e visto na seleção. O visto é mantido pelo navegador; a seta própria existente evita duplicação da seta do motor.

A ativação usa `@supports (appearance: base-select)` e `::picker(select)`; não há substituição por um dropdown JavaScript. Isso atende controles HTML/DOM, Vue e React que já consomem a folha compartilhada. Seletores `multiple` ou com `size` explícito continuam convencionais. Navegadores sem suporte mantêm o controle nativo e recebem apenas as cores base das opções. Em cores forçadas, seleção/hover/foco usam Highlight/HighlightText do sistema.

As listas são limitadas a 288px e ao viewport, com rolagem; a posição é gerenciada pelo navegador. O picker fica na camada superior do documento, mas não sai da área do popup do navegador. `base-select` também deixa de dimensionar o controle pela opção mais longa, por isso são preservadas as larguras/min-width/max-width existentes dos campos e cabeçalhos. Não foram adicionados botões internos ou `<selectedcontent>` nem alterados valores, eventos ou salvamento automático.

Contrato do motor: [Chrome — seletor personalizável, disponível desde Chromium 135](https://developer.chrome.com/blog/a-customizable-select) e [guia de estilo](https://developer.chrome.com/docs/modern-web-guidance/guides/forms/branded-select-styling). O manifest conserva Chromium 116 como mínimo, com fallback visual nos motores anteriores. A validação automatizada não mede o picker nativo do SO; conferir abertura perto das bordas do popup, teclado, idiomas e listas longas no perfil pessoal.


### Fundo escuro dos menus — 1.7.50

Opções, optgroups e `::picker(select)` consomem os tokens `--select-menu-*` declarados em `ui-theme.css`, sem sobrescrita no tema claro. Assim a lista aberta permanece escura com texto claro. O seletor fechado conserva suas cores e dimensões do tema; `color-scheme: dark` informa a preferência aos menus nativos de fallback. `Highlight`/`HighlightText` continuam prevalecendo para estados de seleção em cores forçadas. Nenhum evento, valor, armazenamento ou comportamento de autenticação/rede foi alterado.


### Escurecimento atrás da lista — 1.7.51

Substitui o fundo forçado escuro da 1.7.50. Os tokens `--select-menu-*` passam a apontar para a paleta normal da interface, e o hint `color-scheme: dark` dos seletores foi removido. A lista aberta respeita o tema escolhido.

Em `ui-theme.css` (folha global, não duplicada no CSS de painéis), `body:has(select:open)::after` desenha um scrim #0008 sobre a interface enquanto a lista está aberta. A regra real exclui `multiple` e `size` explícito; `dialog[open]:has(select:open)::after` cobre o conteúdo de um diálogo ativo. O picker nativo personalizável fica na camada superior, acima desse scrim. Pseudo-elementos decorativos usam `pointer-events: none`, sem elemento focalizável, listeners ou estado JavaScript. A seleção, Escape e clique externo continuam com o navegador. A opacidade é removida automaticamente quando `:open` deixa de corresponder.

O efeito depende de suporte a `appearance: base-select` e `:has(select:open)` e é desativado em cores forçadas. Em navegadores antigos sem suporte, o seletor permanece funcional sem escurecimento. O escurecimento é limitado ao documento da extensão, não altera sites/abas ou o restante da janela do navegador. Contrato de estado: [select e pseudo-classe :open](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/select).

Conferir no navegador real fechamento por Escape/clique externo, seleção por teclado e funcionamento em diálogos e perto das bordas do popup. O DOM simulado não comprova a composição da camada superior ou a pintura de pseudo-elementos.
