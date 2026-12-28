# Nova guia da Super Extensão

## Inventário dos plugins — 1.9.48

O manifesto abre `newtab/index.html`. O carregador verifica o interruptor antes de executar o código compilado de `src/main.tsx`. O catálogo em `engine/catalog.ts` fornece os IDs e as descrições. A associação efetiva a cada painel e componente está em `src/plugins/bindings.ts`. Os caminhos na tabela partem de `newtab/src/plugins`.

| IDs no armazenamento | Implementação e dependências |
| --- | --- |
| `background/colour`, `background/gradient`, `background/image` | `local/backgrounds.tsx`, fotos locais em IndexedDB e URLs de objeto com descarte no desmonte |
| `background/giphy`, `background/unsplash` | `backgrounds/giphy`, `backgrounds/unsplash`, `backgrounds/shared`, serviços externos via HTTPS, chaves somente locais |
| `widget/css`, `widget/message`, `widget/notes` | `local/text.tsx`, estilo em portal React, edição de texto sem apagar entradas antigas adicionais |
| `widget/greeting`, `widget/time`, `widget/workHours` | `local/clocks.tsx`, relógios digital e analógico, turnos noturnos e fuso. O seletor usa os fusos de Intl e conserva aliases e offsets já gravados |
| `widget/github`, `widget/search` | `local/web.tsx` e `local/search.ts`, biblioteca github-calendar e 12 destinos de pesquisa |
| `widget/ipInfo` | `widgets/ipInfo`, serviço ipwho.is, último resultado em cache |
| `widget/quote`, `widget/literature-clock` | `local/reading.tsx`, quotes.rest, 12 frases locais de Bastidores do código em português e inglês, com troca a cada hora e coleção de literatura de lbngoc no GitHub. Os créditos históricos do relógio literário estão em `widgets/literatureClock/index.ts` |
| `widget/links`, `widget/todo` | `widgets/links`, `widgets/todo`, atalhos de teclado e edição de itens |
| `widget/weather`, `widget/nba` | `widgets/weather`, `widgets/nba` e `widgets/useRemoteCache.ts`, serviços Open-Meteo e nba.rickyg.io |
| `widget/bookmark-map` | `widgets/bookmarkMap`, implementação já própria, favoritos do navegador e integração opcional com Spotify |

O ID `widget/js` é histórico e exclusivo da web. Não há implementação desse plugin no bundle Chromium. Os arquivos `index.ts` de compatibilidade reexportam as entradas do registro. As chaves `tabliss/config`, `tabliss/cache`, o banco antigo `tabliss` e o nome de exportação `tabliss.json` mantêm compatibilidade. O endpoint de desculpas é uma dependência de rede do widget de citações. A indisponibilidade dele não impede a compilação ou a abertura do painel.

### Bibliotecas e procedência

Licenças conforme os manifestos dos pacotes instalados. As versões e relações transitivas estão em `newtab/package-lock.json`. O build produz avisos em `newtab/main.js.LICENSE.txt`.

| Finalidade | Pacotes e licenças |
| --- | --- |
| Interface e isolamento de falhas | react, react-dom, react-error-boundary, normalize.css e feather-icons (MIT). Ícones vetoriais do pacote Feather, marca do projeto e fontes do sistema |
| Datas e internacionalização | date-fns e date-fns-tz (MIT), react-intl (BSD-3-Clause) |
| Plataforma, busca e calendário | webextension-polyfill (MPL-2.0), core-js, tlds e github-calendar (MIT) |
| Tipagem e testes | typescript e fake-indexeddb (Apache-2.0), node:test, @types/node, @types/react, @types/react-dom e @types/webextension-polyfill (MIT) |
| Compilação | webpack, ts-loader, css-loader, mini-css-extract-plugin, sass e sass-loader (MIT), dotenv (BSD-2-Clause) |

O editor e dashboard preservam o núcleo de sessões, os créditos históricos e os avisos GPL. Foram substituídos a composição visual, os estilos, a interface de importação e exportação, os controles de fontes e posições, os contextos de relógio, estado e mensagens e a ligação React ao banco. A lista de assuntos do Unsplash conserva os IDs do serviço e usa 25 rótulos novos em português e inglês. Os catálogos ativos de mensagens em `src/locales/lang` são específicos da Nova guia. Os textos anteriores de catálogo em `src/locales/ui-pt-BR.json`, os termos das categorias do serviço e os requisitos de apresentação das marcas ainda exigem revisão antes de uma declaração de autoria integral. Conteúdo remoto, marcas e serviços pertencem aos respectivos fornecedores. A atribuição do GIPHY passou a texto. A adequação da apresentação aos requisitos atuais dos provedores ainda precisa ser verificada.

O importador em `engine/legacy-layout.ts` converte formatos anteriores à v2 com IDs estáveis por posição. Os dois conversores sem chamadas em `src/db/migrations` foram removidos. O carregamento v2 e v3 permanece em `engine/formats.ts`. A migração do cache aguarda as gravações de configuração e imagens antes de retirar a origem.

### Verificação com dados sintéticos

- `tests/newtab-editor.test.cjs` importa um layout v3 para cada um dos 21 IDs ativos, edita a apresentação, exporta, reimporta e verifica a remoção isolada. Os casos verificam o contrato do editor, sem cobrir cada combinação de opções internas.
- `tests/newtab-images.test.cjs` cobre também edição de notas antigas com campos extras, descarte de respostas de citações atrasadas e liberação de URLs em StrictMode.
- `node scripts/check-newtab-native.cjs`, com Playwright em NODE_PATH e CHROMIUM_PATH apontando para Edge 159.0.4402.55, passou em perfil temporário. Cenários de nota preexistente, dois idiomas em duas abas, atalhos, edição, imagens locais, importação válida e inválida, exportação e reinício. Os 16 painéis de widgets foram abertos, reposicionados, recarregados e removidos. Os cinco fundos foram selecionados. Interceptação de HTTP e HTTPS no contexto de teste. A comparação do editor com a linha de base mostrou a nova descrição de notas, mantendo a disposição dos controles.
- A rodada nativa acima precedeu a substituição final dos estilos, contextos e adaptadores. Os 29 testes do editor e dashboard e os 23 testes de imagens e componentes passaram após essa mudança. A validação isolada cobre a página real empacotada com manifesto de teste. Não exercita contas, cotas, conteúdo remoto real, todo o histórico de perfis ou todos os controles de cada provedor. Importar um layout válido substitui o cache conforme o contrato anterior. As fotos locais continuam fora do JSON.

## Registro histórico — versão 1.7.55

A Nova guia usa um pacote, um ponto de entrada Chromium e um build próprios. Estado, armazenamento, ações e validação ficam em `newtab/engine`. Os componentes React dos widgets, provedores, traduções e adaptadores incorporados do Tabliss são mantidos em `newtab/src`, com atribuição GPL-3.0.

## Responsabilidades

Na rodada Windows da **1.7.19**, o bundle real passou pelo editor, widgets, imagem local, duas abas, importação/exportação e reinício no Edge 157.0.4341.46, com dados fictícios e perfil temporário. Reprodução em `scripts/check-newtab-native.cjs`; resultados e limites em [validacao.md](historico.md#execução-no-windows-1719). A conferência dos dados existentes no perfil pessoal continua pendente. O checklist histórico abaixo registra a situação anterior à execução.

| Parte | Implementação ativa |
| --- | --- |
| Estado reativo, defaults e transações em memória | `newtab/engine/database.ts` e `events.ts` |
| Modelo, posições e configuração inicial | `newtab/engine/model.ts` |
| Fundos, widgets, ordenação, aparência e foco | `newtab/engine/settings.ts` |
| Validação, exportação v3 e conversão v2 | `newtab/engine/formats.ts` |
| Fila de gravação, erros e mudanças externas | `newtab/engine/persistence.ts` |
| Adaptadores de storage da extensão e IndexedDB | `newtab/engine/browser-storage.ts` |
| Coordenação da migração legada e dados associados | `newtab/engine/migration.ts`; acesso à antiga base fica na fachada de plataforma |
| Ligação React e ciclo de vida do documento | `newtab/src/lib/db` e `newtab/src/db` |
| Composição, tema, posições, ordem e foco do dashboard | `newtab/dashboard/Dashboard.tsx` e `newtab/engine/dashboard.ts` |
| Montagem/descarte de instâncias, guardas de escrita e carregamentos | `newtab/engine/plugin-session.ts`, ligado pelo dashboard próprio |
| Editor de fundos/widgets, aparência, sistema, importação/exportação/reset | `newtab/editor`; adaptador em `newtab/src/views/settings/Settings.tsx` injeta componentes visuais e serviços |
| Catálogo: IDs, nomes, descrições, disponibilidade e ordenação | `newtab/engine/catalog.ts`; `newtab/src/plugins/bindings.ts` conecta as implementações locais |
| Componentes dos widgets e provedores | `newtab/src/plugins` |
| Controles do dashboard | `newtab/src/views/dashboard/Overlay.tsx` |
| Inicialização e build | `newtab/src/main.tsx`, `newtab/src/views/App.tsx` e `scripts/build-newtab.cjs` |

O build resolve React e as bibliotecas dos widgets pelo lockfile de `newtab`. O pacote usa somente o destino Chromium. A extensão distribui os 5 fundos e 16 widgets desse destino. Os provedores online continuam dependendo de seus serviços externos.

## Dashboard e sessões — 1.7.44

A projeção agrupa os widgets por posição, preserva a ordem e mantém o mesmo snapshot em alterações apenas de dados/cache. O dashboard próprio observa os bancos existentes e monta fundo, slots, widgets e overlay. O adaptador injeta o catálogo e a apresentação de erros/controles; o núcleo não importa arquivos do fornecedor. O editor e o dashboard usam a mesma instalação do React.

Cada instância recebe setters e loader de uma sessão própria. Remover/trocar o widget ou fundo invalida gravações; desmontar ao entrar em foco ou fechar o documento descarta a sessão e libera seus carregamentos pendentes sem contagem negativa. Respostas antigas não voltam a gravar após reutilizar o ID de uma sessão descartada. O limite de erro também inclui a resolução do catálogo, isolando provedores ausentes. Configuração/aparência não desmontam componentes cuja identidade e posição permaneçam iguais. Mudar de posição pode remontar o componente, como antes.

Isso não transfere as rotinas internas de cada widget/provedor: timers, requisições, URLs de objetos e efeitos continuam sob seus componentes React e seus cleanups existentes. A sessão bloqueia gravações tardias, mas não cancela genericamente todo transporte de rede. Desde a 1.7.45, os painéis do editor usam o mesmo protocolo de sessão próprio; seu `useApi` legado não é usado pelo editor ativo.

## Editor e catálogo — 1.7.45

`newtab/editor` possui composição e interação dos painéis de fundos/widgets, posições/aparência/fontes, idioma/fuso e importação/exportação/reset. As ações são ligadas diretamente ao banco e ao motor próprios por `editorActions`; novas escolhas validam tipo e disponibilidade no catálogo. Nenhum botão Salvar/Aplicar foi adicionado. Importar, remover, exportar e resetar continuam sendo ações explícitas.

`catalog.ts` possui os 5 fundos e 16 widgets Chromium, mais o widget JavaScript exclusivo do destino web. Recebe somente implementações pelo mapa de bindings, valida a presença das implementações e recalcula a ordenação pelos nomes traduzidos a cada listagem. A seleção ativa de tipos desconhecidos em dados antigos é preservada: o editor continua acessível, permite trocar um fundo desconhecido e remover widgets desconhecidos sem apagar silenciosamente seus dados. Os módulos nos caminhos antigos são fachadas de compatibilidade, sem uma segunda implementação do editor/catálogo.

Os painéis de configuração dos plugins usam sessões próprias: fechamento, remoção e troca invalidam setters tardios e liberam os indicadores pendentes. A edição de blur/luminosidade confere o ID do fundo atual antes de alterar o banco. Fechar o editor invalida leituras de arquivo e confirmações de reset que ainda estejam aguardando resposta. Importação válida continua no JSON v3/v2; exportação continua em `tabliss.json`, sem imagens locais. Arquivo inválido produz erro e preserva o estado anterior. Campos opcionais usam valores controlados desde o início, evitando a transição uncontrolled/controlled.

Ainda são injetados do adaptador os componentes visuais compartilhados, traduções, logo, ícones, confirmação, apresentação de erros e seletor de fuso. Isso não extrai as implementações internas dos widgets/provedores, nem muda sua rede/cache/timers. A partir da 1.7.55 esses componentes são resolvidos pelo pacote local da Nova guia.

## Compatibilidade e correções

- As chaves `tabliss/config/*`, a base `tabliss/cache`, o object store `changes`, IDs e valores binários existentes são mantidos. Não há renomeação/cópia obrigatória da configuração nem solicitação de recriar o dashboard.
- Importação/exportação continua usando JSON v3, com conversão de arquivos v2 já suportados. Não inclui imagens locais: elas permanecem no cache do dispositivo, como antes. Conversores históricos v1 são mantidos como referência no código da Nova guia.
- Antes de alterar o estado, a importação valida e copia o conteúdo. Arquivos desconhecidos, de versão futura, com estrutura inválida ou chaves perigosas não limpam as configurações/imagens existentes e não modificam o objeto recebido. Dados de plugins ficam em `data/<id>`; não é validação de todos os formatos internos de cada widget.
- As alterações de uma transação em memória ficam visíveis antes das notificações, evitando que um observador leia apenas metade de uma reordenação ou troca de configuração. Reset restaura os mesmos defaults locais.
- A persistência agrupa a última alteração por chave e serializa gravações nativas. Captura os valores antes de aguardar operações anteriores; uma falha antiga não repõe um valor que já tenha uma escrita nova enfileirada. Erros continuam visíveis no fluxo existente e alterações pendentes podem ser reenviadas por `flush` ou por uma próxima edição.
- O adaptador de extensão limita o escopo ao prefixo completo com `/`, acompanha mudanças de outras abas e evita eco de escrita. Mudanças de outros módulos ou de nomes parecidos não são importadas/removidas. Idioma continua compartilhado pela chave já usada por `SuperPreferences`.
- IndexedDB confirma a gravação pela conclusão da transação, não pelo sucesso de uma requisição isolada. Reabrir a mesma base preserva Blobs de imagens.
- O registro legado `persist:data` só é removido depois de confirmar a nova configuração e o cache migrado. Falhas preservam a origem; a base antiga de cache não é apagada automaticamente. Configuração atual existente prevalece. Uma preferência global de idioma, sozinha, não impede a migração do layout. Inicializadores concorrentes compartilham a execução; um layout criado enquanto o cache antigo era lido não é substituído.
- A inicialização aguarda a migração e encaminha falhas ao aviso existente. Cache indisponível continua sendo uma degradação quando não há imagens legadas que dependam dele; não é tratado como sucesso na migração dessas imagens.

A fila é local a cada documento. Não implementa transação atômica entre `storage.set` e `remove`, merge de conflitos entre dispositivos, diário de retomada após encerrar o processo nem garantia de conclusão de escrita durante o fechamento do navegador. O flush de saída é uma tentativa, não confirmação durável de tudo. Essas limitações não devem ser confundidas com o núcleo de sincronização de favoritos ou com a proteção da VPN.

## Checklist do perfil pessoal — pendente

A solicitação histórica de 12/11 previa testes em casa. Em 17/11, o usuário autorizou as etapas 2 e 3, implementadas nas versões 1.7.44 e 1.7.45. Os cenários nativos da 1.7.19 permanecem como evidência histórica; os dados existentes no perfil pessoal ainda precisam ser conferidos.

Roteiro manual para a 1.7.55

- [ ] Confirmar a versão instalada e registrar navegador/versão e commit dos arquivos carregados.
- [ ] Abrir a Nova guia com a configuração existente e conferir fundos, widgets, textos/notas, posições e aparência.
- [ ] Abrir o editor, adicionar/reordenar/remover um widget de teste e mudar sua posição/aparência; fechar e reabrir a Nova guia para conferir persistência.
- [ ] Conferir imagens locais já salvas; testar uma imagem de exemplo e reabrir a página, sem apagar o cache existente.
- [ ] Abrir duas abas da Nova guia e conferir propagação de alterações de configuração e idioma, sem escritas em ciclo ou perda de uma edição nova.
- [ ] Exportar uma cópia da configuração antes dos testes de importação. Em um perfil de teste, importar JSON válido e depois um arquivo inválido/de versão futura; o inválido deve produzir erro sem alterar a configuração nem as imagens do perfil.
- [ ] Reiniciar o navegador e conferir configurações, notas e imagens novamente. A exportação JSON não inclui as imagens locais.
- [ ] Registrar o resultado de cada cenário e eventuais mensagens de erro, sem compartilhar configurações privadas ou chaves de serviços.

Os 418 testes abaixo são evidência histórica da etapa 1. A evidência das etapas 2 e 3 fica em [validacao.md](validacao.md); a conferência do perfil pessoal segue pendente.

## Evidência e reprodução

Na 1.7.55, a instalação das dependências e a compilação funcionaram sem o antigo diretório do Tabliss. Passaram 580 testes do projeto e 26 do pacote da Nova guia. O bundle foi exercitado com uma nota já salva, abertura do editor pelo dashboard e mudança de idioma. O Chromium do ambiente bloqueou a criação do socket ao iniciar; a conferência no navegador com o perfil pessoal está pendente.

A suíte completa passou **418 testes**, incluindo 21 novos contratos de banco/ações, importação v2/v3 sem perda por arquivo inválido, filas/falhas/respostas antigas, isolamento e mudanças entre abas, IndexedDB com imagens binárias, migração confirmada e inicialização do bundle de produção em DOM simulado. A implementação IndexedDB é exercitada com `fake-indexeddb` já disponível no ambiente de testes do Floccus; não foi adicionada dependência de execução à Nova guia.

Compilação da Nova guia, TypeScript do núcleo isolado, TypeScript da aplicação adaptada, UI e whitespace passaram. A inicialização do bundle de produção foi exercitada com armazenamento legado e troca de idioma; não equivale a teste no Helium/perfil pessoal. Ainda faltam conferir editor, importação/exportação, várias abas, imagens locais e fechamento/reinício no navegador real.

Na raiz completa do projeto:

```sh
npm ci
npm run setup:newtab
npm run setup:sync
npm run build:newtab
npm test
node_modules/.bin/tsc -p newtab/tsconfig.engine.json
newtab/node_modules/.bin/tsc --noEmit -p newtab/tsconfig.json
npm test --prefix newtab
npm run check:ui
```

As fontes/interfaces de compatibilidade mantêm a atribuição Tabliss e GPL-3.0. `newtab/LICENSE.txt` e `newtab/main.js.LICENSE.txt` continuam acompanhando os arquivos distribuídos. A extração não remove obrigações de licença nem constitui uma distribuição oficial do Tabliss.
