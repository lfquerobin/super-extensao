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
| webpack | Empacotamento local pela API Node | MIT |
| vue-loader, @vue/compiler-sfc | Compilação dos componentes Vue | MIT |
| css-loader, mini-css-extract-plugin | Resolução e extração dos estilos | MIT |

As versões e relações transitivas estão em [package-lock.json](../sync/package-lock.json). O build gera [avisos](../sync/THIRD-PARTY-NOTICES.txt) a partir dos pacotes de produção e da fonte. Os avisos extraídos dos bundles continuam em `sync/js/*.LICENSE.txt`. O compilador mantém o crédito a James Prevett e demais colaboradores do ZenFS em path.join. O escopo das respectivas obrigações na redistribuição desse trecho merece revisão específica.

## Lacunas de procedência

O pacote diff3 contém os textos MIT nos cabeçalhos de diff3.js e onp.js. A distribuição npm e o commit de origem de [clean-git-ref 2.0.1](https://github.com/TheSavior/clean-git-ref/tree/bf3c8afc8032bcdc6a53634c18b601dc6df478fb) e [minimisted 2.0.1](https://github.com/kt3k/minimisted/tree/95fdfb8d6efb9546c1117854fe3a58105f6332ce) identificam autores e licenças em package.json sem incluir arquivo de licença. O gerador identifica separadamente os textos padrão [Apache-2.0](https://spdx.org/licenses/Apache-2.0.json) e [MIT](https://spdx.org/licenses/MIT.json) do SPDX. Falta um aviso de copyright específico confirmado pelos autores desses dois pacotes. O texto do devtools-api vem da tag original já registrada em [avisos complementares](../scripts/licenses/README.md).

## Validação da migração

A suíte local usa dados sintéticos e um servidor Git HTTP em loopback. Verifica conflito entre escritores, manutenção de arquivos vizinhos, ancestralidade, armazenamento concorrente, desbloqueio atômico, alarmes, controle de acesso a comandos, notificações, sinal de cancelamento, verificação OAuth e recuperação após interrupções. Os testes de abas simulam as APIs do Chromium, com duplicatas, alteração de ordem, janelas, grupos, abas fixadas e aba de reserva. A simulação em `tests/sync-tabs.test.cjs` também reatribui IDs de abas e janelas com URLs repetidas. Nenhuma das duas execuções seguintes criou ou removeu abas ou reenviou o arquivo. A validação não autentica contas reais. Faltam testes de sessão real com IDs reatribuídos pelo navegador, interrupção no meio de chamadas compostas de agrupamento e migração de trabalho pendente em IndexedDB do mecanismo anterior.

O [histórico da migração para Vue 3](historico.md#sincronização-na-1738) conserva os comandos, versões de dependências e resultados da época.
