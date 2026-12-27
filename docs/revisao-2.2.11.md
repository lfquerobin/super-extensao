# Revisão da Super Extensão 2.2.11

A revisão partiu da árvore local em 2.2.10, com alterações em andamento no Google Drive, no motor de sincronização, na documentação e nos testes. Três agentes trabalharam em paralelo no mapa, nas telas gerais e nos painéis de sincronização e VPN. Os arquivos gerados foram recompilados a partir das fontes locais. Nenhum commit, push ou publicação foi feito.

## Principais correções

| Área | Problema reproduzido ou observado | Alteração e verificação |
|---|---|---|
| Mapa | Cada movimento do ponteiro percorria a coluna para calcular a borda mais próxima. A retenção de duas linhas podia ordenar todo o recorte. | A borda é calculada durante o layout e associada à coluna por WeakMap. Só as linhas retidas fora da janela são ordenadas. Há testes de larguras mistas, limites, identidade e paridade. |
| Nova guia | Um evento antigo em espera podia desfazer uma alteração local sem eco da API. Uma falha em structuredClone escapava do tratamento de gravação. | A fila descarta eventos anteriores à escrita da mesma chave e mantém os campos para nova tentativa em caso de erro. Um identificador por lote substitui os contadores e o histórico de versões por chave. Os dois novos testes falharam antes e passaram depois. |
| VPN | Sair da conta durante a gravação de regras podia disparar uma segunda chamada da fila antiga. A renderização também eliminava a seleção de texto. | No cenário testado, as chamadas caíram de duas para uma. A fila anterior é descartada e sua resposta tardia é ignorada. A requisição já enviada pode terminar. Seleção de 1 a 5, inclusive direção inversa, preservada. |
| Busca nas configurações | A ordenação repetia a normalização de títulos. Resultados desabilitados desviavam o foco para a aba. | A busca separa prefixos em uma passagem e mantém a ordem. Foco no rótulo quando disponível. O atalho deixa de cobrir o campo em janela estreita. |
| Popup e painéis | Gravações demoradas não tinham indicação clara. | O popup mostra andamento após 250 ms. Sync e VPN têm indicadores de progresso com nome acessível. Falhas continuam visíveis para nova tentativa. A criação de perfil e as ações destrutivas permanecem explícitas. |
| Layout | A navegação de sincronização ocupava 330 px em 320 px. O editor dependia da largura da janela. | Bordas e preenchimento entram na largura do Sync. O editor reorganiza tamanho, posição e preferências pela largura útil do painel. A alça do popup passou de 16 para 24 px. Reserva e bloqueio usam altura dinâmica. Removida a carga duplicada de CSS no bloqueio. |
| Ciclo de vida | O Chromium emitiu avisos de política para unload. | A limpeza usa pagehide e preserva os observadores quando a página entra no cache de navegação. Removido o segundo evento redundante de confirmação. Testado retorno do tema após suspensão e desligamento no encerramento definitivo. |

## Desempenho do mapa de favoritos

Tempos em ms por lote, menores são melhores. Node 24.24.0 no Windows, árvore sintética com 10 mil links. Cada célula representa a mediana de quatro execuções do benchmark, cada uma com oito amostras intercaladas por modo após aquecimento. Os checksums coincidiram entre versões e modos. A versão anterior usa mapLayout.ts de d1cd805, que não tinha alterações locais no início. Foi usado o mesmo script atualizado nas duas versões.

| Operação | Chamadas por lote | TS antes | TS depois | Blood antes | Blood depois |
|---|---:|---:|---:|---:|---:|
| Câmera | 131.072 | 1,251 | 1,441 | 4,394 | 4,515 |
| Corredor do ponteiro | 131.072 | 1,880 | 1,954 | 4,559 | 4,546 |
| Aproximação da prévia | 4.096 | 35,142 | 0,246 | 35,185 | 0,341 |
| Recorte simples | 32.768 | 14,553 | 15,229 | 8,568 | 8,454 |
| Recorte com duas linhas retidas | 32.768 | 39,114 | 26,194 | 28,419 | 16,759 |

O ganho da prévia vem de eliminar a varredura, inclusive em TypeScript. No recorte com retenção, o tempo com Blood caiu 41,0%. No recorte simples, a mediana TS aumentou 4,6% e os intervalos observados se sobrepõem. As medições de câmera e corredor também variaram sem alteração das funções. O custo da compilação e da montagem do layout fica fora desses lotes.

Mantida a política de usar o WASM local do experimento Blood 0.0.20 em colunas regulares, com fallback TypeScript. O modo integral foi medido para comparação. Câmera e corredor ficaram mais rápidos em TypeScript. O binário existente foi exercitado sem atualizar o compilador. Para repetir, execute `node scripts/benchmark-blood-map.cjs` na raiz. O [V8 documenta o aquecimento e a compilação sob demanda](https://v8.dev/docs/wasm-compilation-pipeline). Veja também o [projeto oficial Blood](https://github.com/anomalyco/blood).

Na busca em português, a instrumentação de String.normalize no JSDOM mediu 373 → 91 chamadas para “a”, 101 → 70 para “limpeza”, 49 → 49 para “ultima aba” e 47 → 47 para “inexistente”. Os resultados mantiveram ordem e texto, com 44, 23, 2 e 0 itens respectivamente. São contagens de operações, sem estimativa de latência percebida.

## Validação e abrangência

| Verificação | Resultado |
|---|---|
| Primeira execução local | 971 de 975. As quatro falhas eram dependências ausentes da VPN, incluindo PostCSS, fflate e Babel. Dois arquivos de teste nem chegaram a carregar. Instalação pelo lockfile com scripts desativados. |
| Suíte Node no Windows | 999 de 999, sem pulos, em duas execuções completas após a instalação. Última em 88,1 s. |
| Auditorias em Docker | 212 de 212, duas execuções. Última em 21,1 s, imagem node:24-bookworm, projeto somente leitura, sem rede externa. |
| Testes internos da nova guia | TypeScript compilado e 39 de 39 testes Jest em cinco suítes. |
| Compilação e integridade | Nova guia, Sync, VPN, painéis e traduções regenerados. Componentes, origens, integridade de 84 arquivos e git diff --check passaram. Versão 2.2.11 no manifesto, version_name, pacote, raiz do lockfile e pacote raiz do lockfile. |
| Renderização em Docker | Chromium headless 158.0.8127.0, com APIs simuladas, 50 verificações de largura nos dois tamanhos. Após a correção do Sync, nenhum excesso à direita detectado. |

As verificações de largura percorreram os dez destinos de navegação do popup e das opções em dois tamanhos e as páginas de reserva, bloqueio da VPN, nova guia com editor aberto, Sync e VPN independentes. Opções e páginas independentes foram verificadas em 320 e 1.280 px, popup em 420 e 600 px. O editor mediu 294 e 458 px por dentro, com largura de conteúdo igual à largura visível. Os testes de DOM complementam a cobertura de perfis, conexões, backup, recuperação, autenticação, servidores, proteção, regras, favoritos, leitor, widgets, temas e idiomas. O teste de largura não garante ausência de sobreposição ou legibilidade em todos os estados.

Os cenários simulados incluem falha de quota e remoção parcial, escrita concorrente, autorização cancelada, revalidação do Drive, conflito de dois dispositivos em Git HTTP local, falhas de rede, catálogo vencido, respostas 304, 403 e 503, negação de permissões, dados malformados e recuperação de sessão. Em 100 consultas simultâneas ao catálogo com 503, a auditoria observou uma requisição, uma leitura de cache e nenhuma gravação. A auditoria de 10 mil edições recebeu um lote de dez chaves com os últimos valores.

### Como repetir

Com as dependências dos quatro projetos instaladas pelos respectivos lockfiles, rode na raiz os comandos abaixo. O último usa a montagem do diretório atual no PowerShell.

~~~powershell
node --test --test-concurrency=2 tests/*.test.cjs
node scripts/check-integrity.cjs
node scripts/check-origins.cjs
node scripts/build-ui.cjs --check
node scripts/check-ui-components.cjs
npm test --prefix newtab
docker run --rm --network none --mount "type=bind,src=$pwd,dst=/project,readonly" -w /project node:24-bookworm node --test --test-concurrency=2 tests/audit-*.cjs
~~~

### Documentação oficial consultada

- [Chrome Storage](https://developer.chrome.com/docs/extensions/reference/api/storage) para alterações entre contextos e tratamento assíncrono da persistência.
- [Ciclo de vida do Chrome](https://developer.chrome.com/docs/web-platform/deprecating-unload) para pagehide e restauração pelo cache de navegação.
- [W3C sobre refluxo em 320 px](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html), [tamanho de alvos](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) e [foco em diálogos](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) para a revisão de layout e teclado.

## Extensão instalada no Chromium

O segundo ambiente usou Playwright 1.56.1 e Chromium 141.0.7390.37 em Docker, sem rede externa, com perfis temporários. Para isolar a mudança no mapa, a medição anterior substituiu somente os quatro arquivos distribuídos da nova guia (main.js, main.css, integration.js e integration.css) pelos de d1cd805 em uma cópia local da extensão. O restante, inclusive o manifesto, permaneceu igual.

| Mediana | Antes, Blood em colunas | Depois, Blood em colunas | Depois, só TS |
|---|---:|---:|---:|
| Primeira pintura de conteúdo após aquecimento | 40 ms | 36 ms | 40 ms |
| Busca em 10 mil links | 39 ms | 37 ms | 34 ms |
| Refinamento | 36 ms | 36 ms | 36 ms |
| Quadros por segundo | 45,0 | 43,9 | 43,9 |
| p95 da duração do quadro | 50 ms | 50 ms | 50 ms |
| Script por sequência | 242 ms | 247 ms | 235 ms |
| Layout por sequência | 280 ms | 289 ms | 276 ms |

O comando usado com CHROMIUM_PATH e NODE_PATH apontando para o Chromium e o Playwright do contêiner, respectivamente, foi `node scripts/measure-newtab.cjs --map --motion`. MEASURE_ROOT seleciona a árvore de comparação e BLOOD_MAP_OFF=1 força TypeScript. Foram cinco medições por cenário, com 90 quadros e 16 eventos de ponteiro por quadro na sequência de movimento. As três execuções terminaram com a mesma geometria, 1.624 nós e 36 links visíveis, sem erros de página. A faixa de FPS foi 42,86–48,22 antes e 40,60–48,22 depois com Blood. Não há evidência de ganho de fluidez. Estilo, layout e renderização ainda merecem investigação. O heap JavaScript do mapa após coleta foi 11.062, 9.539 e 11.050 KiB, respectivamente, em uma leitura por cenário. Essa amostra exclui memória linear WASM e não permite concluir redução de memória total.

### Testes nativos

Passaram 15 roteiros de scripts/check-*-native.cjs, contando cada roteiro uma vez após as repetições.

- accessibility, design-system, interface e motion verificaram foco, cores forçadas, movimento reduzido, temas, backup, seleção de pastas e assistente de perfil.
- options, cleanup-filters e modules verificaram a passagem de 100 sites e de um rascunho, filtros reais de cookies, cache e armazenamento em origens de teste, reinício e reativação dos módulos.
- newtab, reader e extension verificaram 16 painéis de widgets, cinco fundos offline, imagens locais, idiomas em duas abas, navegação do leitor, painel lateral, restauração, ações no mapa e ativação do WASM. O teste de contraste da nova guia mediu razão mínima de 10,41 para texto e 7,55 para ícones nas combinações amostradas.
- vpn, vpn-account, vpn-auth, vpn-return e vpn-route verificaram proxy local, desafio 407 simulado, troca de plano, reinício, rotas e retorno sem repetir POST. Três roteiros que iniciam o navegador diretamente não abriram DevTools na primeira tentativa como root. Foram repetidos com um lançador temporário que iniciou Chromium sem o sandbox interno apenas no contêiner isolado, sem rede externa e com perfil descartável.

Dois ajustes nos testes eliminaram interferências do ambiente. A simulação dos módulos passou a abrir a página antes de navegar para garantir a interceptação da primeira requisição. A interface do Sync passou a servir recursos locais por uma origem sintética única, eliminando avisos de CORS em ícones. Ambos os roteiros passaram após as correções.

## Pendências

- Medir p95, consumo total e custo de layout com aceleração gráfica no Helium e no Chromium de uso diário. O ambiente headless tem variação entre rodadas. Não há justificativa para estender Blood à câmera ou ao corredor com estes dados.
- Fazer validação assistiva com leitor de tela e uma revisão humana dos estados menos frequentes. A cobertura automatizada não certifica conformidade integral com WCAG.
- Validar OAuth, contas reais e infraestrutura remota em ambiente autorizado antes de uma publicação. A revisão utilizou respostas sintéticas e serviços locais. Não houve acesso a contas pessoais ou publicação.
