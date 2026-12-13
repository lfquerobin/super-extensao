# Procedência da sincronização e da VPN

Revisão de 12/12/2026, a partir de `1802ac2`. As referências foram os arquivos de [Floccus 5.13.0](https://github.com/floccusaddon/floccus/tree/05decdc731415cab2614bf8cf240833b815e7e30) e [Proton VPN 1.3.6](https://github.com/ProtonVPN/proton-vpn-browser-extension/tree/71d7d86f164a2ee8e50ce5a389c9e5cbe0fd6883). A análise leu os arquivos de referência sem executar os projetos.

## Método e resultados

A triagem complementar à [comparação de fontes](atualizacoes-origens.md) usou o analisador do TypeScript. Foram examinados arquivos JS, CJS e TS de `engine`, `runtime` e `source` e os blocos de script dos componentes Vue. Foram excluídos os arquivos de declarações locais. Nas referências, a seleção incluiu JS, TS, TSX e Vue abaixo de 1 MB, fora das pastas de testes, fixtures, dependências e distribuição.

Para cada função com corpo, interface ou tipo, a análise percorreu a árvore em pré-ordem. Numerou os identificadores pela ordem de aparição e manteve os nomes de propriedades acessadas por ponto, os campos de interfaces, os números e as strings. A comparação procurou tanto estruturas inteiras a partir de sete nós como sequências de 17 nós. A inspeção manual das correspondências separou regras funcionais de operações comuns e contratos. Os totais abaixo incluem funções aninhadas e tipos.

| Módulo | Arquivos locais | Estruturas locais após a revisão | Estruturas de referência |
| --- | ---: | ---: | ---: |
| Sincronização | 45 | 581 | 2.327 |
| VPN | 178 | 1.142 | 1.394 |

### Sincronização

- As telas de conta e backup repetiam a extração do último elemento de um caminho, como nas [opções](https://github.com/floccusaddon/floccus/blob/05decdc731415cab2614bf8cf240833b815e7e30/src/ui/views/AccountOptions.vue) e na [importação](https://github.com/floccusaddon/floccus/blob/05decdc731415cab2614bf8cf240833b815e7e30/src/ui/views/ImportExport.vue) do Floccus. Agora [folderTitle](../sync/source/folders.js) separa o título antes de decodificá-lo. Assim, a barra em `Café / 100%` permanece no nome da pasta. A tela de conta descarta consultas de títulos anteriores quando a pasta muda. O backup inicializa a seleção de perfis em um único observador.
- Permanecem operações simples, como ler o identificador de rota, comparar o estado gravado e serializar caracteres HTML. Os rótulos das pastas especiais, o formato Netscape e os metadados de identificadores são necessários para interpretar backups existentes.
- A comparação exata de valores em [catalog.cjs](../sync/source/catalog.cjs) e [messages.js](../sync/source/messages.js) com os respectivos catálogos do Floccus encontrou 14 correspondências entre 240 entradas em português do Brasil e 19 entre 240 em inglês. As mais longas têm três palavras, como “Falha na sincronização”. Os nomes de fornecedores e termos comuns foram mantidos.

### VPN

- A antiga classe de preferências repetia a precedência de valores de [FeatureWrapper](https://github.com/ProtonVPN/proton-vpn-browser-extension/blob/71d7d86f164a2ee8e50ce5a389c9e5cbe0fd6883/source/js/vpn/features/FeatureWrapper.ts). O [motor de preferências](../vpn/engine/features.ts) agora resolve a política por composição, separada do armazenamento. Uma opção bloqueada nunca consulta a escolha privada do usuário. A política administra o valor ou, quando ele estiver ausente, usa o padrão local.
- A [atualização de localização](../vpn/runtime/vpn/updateLocation.ts) mantinha a estrutura de [agendamento da referência](https://github.com/ProtonVPN/proton-vpn-browser-extension/blob/71d7d86f164a2ee8e50ce5a389c9e5cbe0fd6883/source/js/vpn/updateLocation.ts). Agora cada instância do worker registra o agendamento uma vez. Mudanças de conexão e disparos do temporizador compartilham o tratamento de uma consulta pendente, evitando encerrar a sessão duas vezes pelo mesmo erro.
- Permanecem campos de política, tipos de sessão e mensagens, formatos de cache, contratos de consulta de servidores, listas de rede local e nomes de recursos. A compatibilidade com o serviço depende de parte desses identificadores.
- A comparação dos valores dos 35 [catálogos regionais](../vpn/locales) com os respectivos arquivos de tradução do Proton encontrou 30 equivalências entre 525 mensagens. Foram 26 em `connecting` e quatro em `offline`. Termos de estado como “Conectando” continuam em uso. Essa contagem cobre os catálogos do worker. Os textos da interface foram inspecionados separadamente e incluem nomes do serviço, como Secure Core.

Os testes de regressão estão em [sync-ui](../tests/sync-ui.test.cjs), [vpn-account-features](../tests/vpn-account-features.test.cjs) e [vpn-adapters](../tests/vpn-adapters.test.cjs). A busca estrutural pode perder funções divididas, trechos reorganizados, equivalências entre linguagens e texto montado em tempo de execução. A contagem de frases iguais tampouco estabelece a autoria de uma tradução.

## Distribuição e avisos

Este inventário técnico conserva as licenças históricas. A determinação do alcance de cada licença em um pacote específico depende dos arquivos distribuídos e de como são combinados.

- **Floccus.** Se houver distribuição de fontes cobertos pela [MPL 2.0, seções 3.1 a 3.4](https://www.mozilla.org/en-US/MPL/2.0/#responsibilities), inclusive modificações, mantenha a MPL nos arquivos cobertos, preserve os avisos e informe como obter a licença. Ao oferecer a versão compilada, indique como obter esses fontes em prazo razoável, por custo de até o valor de distribuição. Para combinar com software sob licença secundária, confira as condições da seção 3.3 e a existência de avisos de incompatibilidade. Consulte [licença](../sync/LICENSE.txt), [histórico](../sync/MODIFICATIONS.md) e [dependências](../sync/THIRD-PARTY-NOTICES.txt).
- **Proton.** Ao distribuir uma obra modificada coberta pela [GPLv3, seções 1, 4, 5 e 6](https://www.gnu.org/licenses/gpl-3.0.txt), inclua a licença, preserve avisos e indique alterações e datas. A seção 5 trata do licenciamento da obra coberta como um todo e distingue agregações de obras independentes. Para download de código objeto pela modalidade 6(d), ofereça acesso equivalente e sem custo adicional ao fonte correspondente, incluindo os scripts necessários à compilação e instalação. Se o fonte ficar em outro servidor, mostre instruções claras junto ao download e mantenha a disponibilidade. Consulte [licença](../vpn/LICENSE), [histórico](../vpn/MODIFICATIONS.md) e [dependências](../vpn/THIRD-PARTY-NOTICES.txt).

A revisão não determina se a extensão inteira forma uma única obra derivada. O conjunto de arquivos entregue e a modalidade de oferta precisam ser avaliados para cada distribuição.
