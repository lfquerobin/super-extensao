# Independência da árvore do Floccus

A versão de referência é 1.9.46, commit `31867d1`. A origem histórica do Floccus é a versão 5.13.0, commit `05decdc731415cab2614bf8cf240833b815e7e30`, sob MPL-2.0. Veja [avisos de origem](../sync/MODIFICATIONS.md) e [licença](../sync/LICENSE.txt).

## Caminhos ativos

- O worker principal carrega `sync/js/background-script.js`, gerado de `sync/engine/background-entry.js`. O despachante registra o módulo e recebe os eventos do Chromium. A inicialização espera a leitura do estado. A fila por perfil converge para o mesmo núcleo no Git e Drive, para abas ou favoritos.
- O popup e `sync/html/options.html` usam `sync/js/options.js`. A entrada é `sync/source/index.js`. O assistente, cartões e configurações usam o catálogo da equipe, Vue 3, componentes compartilhados, autorização e armazenamento próprios.
- A configuração `scripts/sync-webpack.cjs` compila os dois grafos, rejeita o diretório vendor e valida a versão do Vue. A rota `super-sync`, chaves `superSync:`, alarmes, nomes de estratégia, IDs e campos do backup continuam compatíveis. O salt histórico FLOCCUS permanece necessário para abrir perfis protegidos. Os nomes antigos do Git e do formato Netscape existem apenas nos dados, créditos e testes.
- Os comandos atuais ficam em [motor](sync-engine.md) e [interface](sync-interface.md). As referências a comandos de compilação anteriores nesta página são históricas.

## Dependências diretas

| Pacote | Papel | Licença declarada |
| --- | --- | --- |
| Vue, Vue Router | Reatividade, componentes e navegação local por hash | MIT |
| humanize-duration | Tempo desde a última sincronização em português e inglês | Unlicense |
| @mdi/font | Fonte de ícones e estilos | Apache-2.0, com termos adicionais no pacote |
| isomorphic-git | Protocolo Git, commits, árvores e transporte web | MIT, com aviso LGPL-3.0-or-later no trecho path.join |
| @isomorphic-git/lightning-fs | Sistema de arquivos temporário com armazenamento em memória | MIT |
| htmlparser2 | Eventos do leitor de favoritos HTML | MIT |
| fast-xml-parser, instalado na raiz | Leitura e escrita XBEL | MIT |
| buffer, stream-browserify, process | APIs requeridas pelo Git no navegador | MIT |
| webpack, webpack-cli | Empacotamento local | MIT |
| vue-loader, @vue/compiler-sfc | Compilação dos componentes Vue | MIT |
| css-loader, mini-css-extract-plugin | Resolução e extração dos estilos | MIT |

As versões e relações transitivas estão em [package-lock.json](../sync/package-lock.json). O build gera [avisos](../sync/THIRD-PARTY-NOTICES.txt) a partir dos pacotes de produção e da fonte. Os avisos extraídos dos bundles continuam em `sync/js/*.LICENSE.txt`. O compilador mantém o crédito a James Prevett e demais colaboradores do ZenFS em path.join. O escopo das respectivas obrigações na redistribuição desse trecho merece revisão específica.

## Lacunas de procedência

O pacote diff3 contém os textos MIT nos cabeçalhos de diff3.js e onp.js. A distribuição npm e o commit de origem de [clean-git-ref 2.0.1](https://github.com/TheSavior/clean-git-ref/tree/bf3c8afc8032bcdc6a53634c18b601dc6df478fb) e [minimisted 2.0.1](https://github.com/kt3k/minimisted/tree/95fdfb8d6efb9546c1117854fe3a58105f6332ce) identificam autores e licenças em package.json sem incluir arquivo de licença. O gerador identifica separadamente os textos padrão [Apache-2.0](https://spdx.org/licenses/Apache-2.0.json) e [MIT](https://spdx.org/licenses/MIT.json) do SPDX. Falta um aviso de copyright específico confirmado pelos autores desses dois pacotes. O texto do devtools-api vem da tag original já registrada em [avisos complementares](../scripts/licenses/README.md).

## Validação da migração

A suíte local usa dados sintéticos e um servidor Git HTTP em loopback. Verifica conflito entre escritores, manutenção de arquivos vizinhos, ancestralidade, armazenamento concorrente, desbloqueio atômico, alarmes, controle de acesso a comandos, notificações, sinal de cancelamento, verificação OAuth e recuperação após interrupções. Os testes de abas simulam as APIs do Chromium, com duplicatas, alteração de ordem, janelas, grupos, abas fixadas e aba de reserva. A simulação em `tests/sync-tabs.test.cjs` também reatribui IDs de abas e janelas com URLs repetidas. Nenhuma das duas execuções seguintes criou ou removeu abas ou reenviou o arquivo. A validação não autentica contas reais. Faltam testes de sessão real com IDs reatribuídos pelo navegador, interrupção no meio de chamadas compostas de agrupamento e migração de trabalho pendente em IndexedDB do mecanismo anterior.

# Integridade da interface — 1.7.38

**Registro histórico da 1.7.38.** Na 1.7.39, perfis, OAuth, criptografia e regras passaram a gravar automaticamente; veja [a política atual](ui-components.md) e [a validação](validacao.md).

Migração concluída em 15/11/2026 sobre a 1.7.37 (`301d601`).

## O que mudou

A sincronização usa Vue 3.5.45 e Vue Router 4.6.5. Campos, seletores, switches, rádios, botões e formulários usam HTML nativo com a biblioteca comum. Vue 2, Vuetify 2, Vuex 3, Vuelidate e seus loaders foram removidos das dependências do motor. O estado usa `reactive` com a fachada de comandos existente. Rotas continuam por hash.

Google Drive e Git continuam sendo as únicas opções. IDs, `superSync:`, credenciais, cache, alarmes, mensagens e formatos de backup foram preservados. A edição mantém um rascunho até Salvar; cancelar a edição da criptografia também limpa o segredo temporário. A autorização Google apresenta falhas no formulário, permite nova tentativa e só aplica as credenciais ao salvar o perfil. OAuth continua usando a implementação de autorização existente.

Na Nova guia, foram removidos `@sentry/browser`, seu inicializador e a captura de exceções. O limite de erros local dos widgets e a tela `Crashed` permanecem. Configurações, widgets e backups não mudaram de formato.

## Fontes, compilação e licenças

- `sync/source`: aplicação e telas atuais.
- `ui/vue*.js` e `ui/vue.css`: componentes Vue 3/HTML nativo compartilhados.
- `sync/package.json` e lockfile: dependências da interface e de sua compilação; a versão interna 1.0.0 identifica esse pacote independente. A versão instalada 1.7.38 está no manifest e nos três campos de versão do projeto raiz.
- `scripts/sync-webpack.cjs`: compila interface e worker, resolve `@sync-engine` para o legado e rejeita Vue 2/Vuetify/Vuex/compat no grafo gerado.
- `vendor/floccus-source`: núcleo de compatibilidade, conectores e fonte histórica. Suas antigas telas e configurações webpack não integram o pipeline atual.
- `sync/THIRD-PARTY-NOTICES.txt`: licenças completas das dependências de produção da interface e da fonte MDI distribuída, regeneradas por `build:sync`. A licença ausente no pacote npm de `@vue/devtools-api` foi obtida da tag exata da origem; proveniência em `scripts/licenses/README.md`.

Execute `npm ci`, `npm run setup:sync` e `npm run setup:vpn`, depois `npm run build:sync` e `npm run build:sync-engine`. Para a Nova guia, use `setup:newtab` e `build:newtab`. Os artefatos compilados são versionados; a instalação não depende de Node.js. As fontes e licenças MPL originais permanecem disponíveis.

## Auditoria de dependências

Fotografia de `npm audit` em 15/11/2026; contagens de pacotes sinalizados, não de falhas comprovadamente exploráveis no bundle:

| Árvore | Produção | Incluindo ferramentas de desenvolvimento |
| --- | --- | --- |
| Nova interface `sync` | 0 | 0 |
| Nova guia (snapshot anterior à extração da 1.7.55) | 0 | 58: 17 baixos, 15 moderados, 26 altos |
| Compatibilidade `vendor/floccus-source` | 6 moderados | 36: 11 baixos, 17 moderados, 8 altos |

Os seis alertas de produção classificados pelo npm na compatibilidade são `@capacitor/cli`, `glob`, `minimatch`, `rimraf`, `uuid` e `xcode`, associados à cadeia de ferramentas nativas herdadas. Não são dependências Vue/Sentry. O novo compilador seleciona o código do motor necessário ao Chromium; a classificação npm não é uma análise de alcance do bundle. Os alertas de ferramentas ainda exigem uma etapa própria de manutenção e não foram ocultados com overrides ou `audit fix --force`.

As árvores raiz e VPN não receberam dependências novas nesta etapa; seus resultados anteriores estão em [auditoria-integridade.md](auditoria-integridade.md). Zero alertas numa árvore não equivale a certificação de segurança de toda a extensão.

## Evidências e limites

**514 testes passaram**, sem falhas ou testes ignorados. Foram recompilados interface, worker e Nova guia. `check:ui` e `check:integrity` passaram; a integridade estática conferiu 61 arquivos referenciados e as versões do projeto.

Testes DOM executam o bundle de produção: perfis existentes, senha Git, booleanos e intervalos, rascunho/Salvar, criptografia/cancelamento, arquivo Blob de exportação e importação pela seleção de arquivo, navegação por hash e serviços recusados. A autorização Google usa respostas sintéticas de permissão negada e de sucesso com PKCE/state, troca de token e identidade; preserva a criptografia e não persiste o access token.

No Edge 157.0.4341.60, com perfil temporário e dados fictícios, passaram a extensão completa/worker, painéis, dois provedores, ausência de proxy sem login, Nova guia/editor e recuperação de fusos corrompidos. O runner da interface validou árvore hierárquica, seleção exata, cancelamento/Escape/foco, assistente e temas claro/escuro. As capturas em `work/ui-review` foram inspecionadas. O runner da Nova guia confirmou notas, imagem local, widgets, idioma em duas abas, importação/exportação e persistência após reiniciar. Nenhum erro de página foi observado.

Esta rodada não autentica contas reais Google/Git/Proton, não executa sincronização remota com dados pessoais e não substitui a validação com dois navegadores reais. Os testes nativos usam Playwright/Edge com perfis isolados. Artefatos temporários e relatórios brutos ficam em `work`, fora do Git.
