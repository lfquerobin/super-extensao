# Limpeza por site

## Limpeza profunda

Em **Limpeza → Limpeza profunda**, ative apenas os tipos necessários. A escolha é local ao dispositivo e vale para **Limpar agora** e para a limpeza automática, se habilitada. Selecionar um modo básico desliga as opções profundas. Uma atualização não as habilita.

| Opção | Alcance |
| --- | --- |
| Service workers | Registros de execução em segundo plano dos sites. Uma página aberta pode continuar sob controle até ser fechada. |
| Cache Storage | Cópias offline dos sites, separadas do cache HTTP. Para limpar ambos, selecione também Cache do navegador. |
| IndexedDB | Bancos de dados locais dos sites, inclusive rascunhos que ainda não chegaram ao servidor. |
| Arquivos privados | Armazenamento de arquivos gerenciado pelo navegador para sites. Os downloads na pasta do usuário permanecem. |
| Cache do leitor | Apenas o cache de arquivos públicos do GitHub. Independente dos filtros de sites. A biblioteca, o progresso, as credenciais e as imagens pessoais ficam preservados. |

Para os quatro tipos de sites, valem os modos atuais das listas de histórico, cookies, cache e armazenamento local, mesmo quando a categoria básica está desligada. Uma origem excluída em qualquer lista ativa fica protegida. Cada lista em modo de inclusão precisa conter a origem. Uma inclusão vazia impede a limpeza profunda de sites. Sem restrições, o alcance é global para sites comuns. Confira a prévia antes de confirmar. A comparação usa origem HTTP/HTTPS, host e porta, sem ampliar para outros subdomínios. As seis categorias básicas mantêm suas regras individuais.

O relatório discrimina origens verificadas, com dados e não verificadas. A extensão consulta as origens abertas e acessíveis em lotes de até 25, no documento principal, sem abrir abas. Abas da mesma origem contam uma vez por rodada. Não verifica conteúdo de arquivos. Dados encontrados na verificação imediata tornam o resultado parcial, inclusive se o próprio site os recriou. Ao fechar a última janela geralmente não há páginas para consultar. A conclusão da API, sozinha, não comprova ausência de resíduos. O cache do leitor pode ser verificado diretamente mesmo sem abas abertas.

## Verificação ao fechar a última janela

Quando a limpeza automática e pelo menos um dos quatro tipos profundos de sites estão ativos, a extensão acompanha todas as origens elegíveis observadas. Ela ignora abas anônimas e descartadas. A remoção segue o alcance escolhido nas listas. Se você acessar 100 origens elegíveis, todas as 100 poderão ser verificadas. Se voltar a apenas dez delas dentro do prazo, as outras 90 não terão uma verificação posterior.

1. Ao fechar, a extensão envia as solicitações de remoção. O cache público do leitor é consultado diretamente se selecionado. Para o histórico sem filtros de sites, a consulta procura até um registro no intervalo apagado e exibe 0 ou 1+. Se o navegador encerrar antes de concluir, a recuperação pode ocorrer na próxima abertura.
2. Se não houver uma aba acessível para verificar os dados de um site, a fila local mantém a pendência após reiniciar. A extensão não abre abas nem visita o site em segundo plano.
3. Na próxima visita elegível, a extensão consulta as categorias pendentes no documento principal, sem repetir a exclusão. Se uma consulta estiver indisponível, ela fica pendente para outra tentativa. Dados observados nessa etapa podem ter sido recriados pelo site.

Em **Limpeza → Geral**, expanda o histórico e o relatório correspondente. Confira as contagens de pendências, revisitas, dados encontrados na revisita e verificações encerradas sem consulta. Uma operação concluída não certifica a ausência de dados em todas as origens. O cache HTTP e os cookies não são verificados individualmente por esse mecanismo.

A fila guarda localmente os identificadores recentes e pendentes, com horário e referência ao relatório quando aplicável. Cada identificador deriva da origem e de um valor aleatório local. Não guarda a URL, o caminho ou a consulta. Alguém com acesso ao perfil pode testar origens conhecidas. Os registros expiram em até sete dias por etapa e são descartados na execução seguinte se o navegador estava fechado. Pausar ou desativar a limpeza automática, mudar o conjunto de categorias profundas ou o alcance efetivo dos filtros encerra as pendências anteriores. A fila não é sincronizada.

A validação automatizada usa dois sites locais em perfil descartável, fecha a última janela, reinicia o navegador e confere tanto o site limpo como o protegido. Essa verificação lógica não mede vestígios no disco, memória, backups ou dados mantidos por terceiros.

Na 2.2.32, o teste de escala no Chromium em Docker reutilizou 25 abas com portas locais distintas. Para reproduzir, execute `node scripts/check-deep-cleanup-native.cjs --origins=100` e repita com 500 e 1000. Cada origem recebeu dados nas quatro categorias profundas e um marcador de localStorage que deveria permanecer. Após fechar a última janela e reiniciar, o teste mediu a fila no armazenamento local e revisitou todas as origens.

| Origens | Fila em bytes | Fechamento e reinício | Revisitas | Resíduos detectados / verificações |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 22.063 | 0,96 s | 3,30 s | 0 / 400 |
| 500 | 109.663 | 2,33 s | 15,44 s | 0 / 2.000 |
| 1.000 | 219.163 | 3,83 s | 32,02 s | 0 / 4.000 |

Os tempos são de uma execução por cenário e incluem o trabalho do navegador. O tamanho da fila não mede o consumo de RAM.

## Ciclo do worker na 1.9.47

O manifesto carrega `background.js`, que delega os eventos a [`src/cleanup/cleanup.js`](../src/cleanup/cleanup.js). A fila de janelas inclui as abertas pela notificação e conserva seus IDs. O comprovante de sessão impede outra execução em caso de fechamento duplicado, mesmo após reiniciar o worker. Na atualização, somente padrões ausentes são preenchidos. As chaves antigas `pendingClear` e `lastExitTime` continuam legíveis.

A rotina consulta `rules.js` e confere as APIs de todas as categorias antes da primeira chamada. Uma mudança no plano automático entre a preparação e o início da remoção exige nova avaliação. Uma falha após o início pode deixar o relatório parcial. Nesse caso, os tipos concluídos constam do relatório, e o filtro com falha nunca é retirado para tentar uma operação global. A opção de notificações avisa sobre falhas da limpeza automática. A limpeza manual mostra erros no próprio painel. O histórico permanece disponível para consulta.

Os testes em `tests/cleanup.test.cjs` usam estados sintéticos. O runner `scripts/check-cleanup-filters-native.cjs` também confere a conclusão do relatório e a propagação do resultado ao processo de cada página.

## Controles por site

Em Histórico, Cookies, Cache e Arm. Local, **Modo da lista** oferece as seguintes opções.

| Modo | Resultado quando o tipo está ligado em Geral |
| --- | --- |
| Excluir da limpeza — preservar a lista | Preserva os sites listados e limpa os demais. Sem sites, mantém a limpeza geral daquele tipo. |
| Incluir na limpeza — limpar somente a lista | Limpa apenas os sites listados e preserva os demais. Sem sites, não executa remoção daquele tipo. |

Cada tipo tem duas listas independentes. Trocar de modo mantém as duas listas e salva a escolha automaticamente. O seletor de modo em **Favoritos** controla o tipo escolhido em **Lista de destino**. A importação preserva os favoritos.

## Vincular uma pasta de favoritos

Em **Limpeza → Favoritos**, escolha o destino e o modo da lista. Em **Como importar**, escolha uma das opções.

- **Adicionar** preserva as entradas atuais. Para uma lista, use **Importar domínios** para copiar os favoritos atuais e **Adicionar novos domínios automaticamente** para acompanhar adições futuras. Remover um favorito mantém o domínio na lista.
- **Espelhar pasta** mantém os domínios da lista iguais aos da pasta. Remover o último favorito de um domínio também remove o domínio da lista. A edição manual fica bloqueada até desvincular. Se a pasta ficar vazia, uma lista de exclusão vazia deixa todos os sites sujeitos à limpeza.

Para usar a mesma pasta em Histórico, Cache, Cookies e Armazenamento local, marque **Vincular a mesma pasta às 4 categorias**. Escolha a pasta e indique se deseja incluir subpastas. A confirmação mostra as contagens e permite conferir os domínios que sairão das listas. Em **Adicionar**, o vínculo conjunto importa as entradas atuais e acompanha as futuras. Em **Espelhar pasta**, as quatro listas passam a acompanhar adições e remoções.

O vínculo conjunto afeta as quatro listas do modo escolhido. Ele preserva as listas do outro modo, os interruptores e a escolha de modo de cada categoria. Se aparecer **outro modo ativo**, a lista vinculada só será usada na limpeza quando esse modo for selecionado na categoria. Desvincular uma ou todas as listas preserva os domínios atuais.

A extensão confere as pastas ao iniciar e após mudanças nos favoritos. O perfil criptografado sincroniza o caminho, a opção de subpastas e o tipo de vínculo após autorização da limpeza no destino. IDs e registros de acompanhamento ficam em cada navegador. Se a pasta desaparecer, a extensão conserva a lista. Uma pasta recebida por sincronização precisa de uma correspondência única para iniciar o acompanhamento.

## Limpar a lista de exclusão — 1.7.42

No modo **Excluir da limpeza**, o botão **Limpar lista de exclusão** remove todas as entradas apenas do tipo escolhido. Ele fica desabilitado quando a lista está vazia e não aparece na inclusão. A confirmação avisa que os sites deixarão de ser preservados nas próximas limpezas; o botão não executa limpeza de cookies, cache ou localStorage naquele momento. A alteração é gravada automaticamente e não afeta os modos, as listas de inclusão ou os outros tipos.

Antes de gravar, a ação confere novamente o modo e a lista apresentada na confirmação. Se eles tiverem mudado, a remoção é recusada e pede revisão. Cancelar mantém os sites; falha de gravação mantém a lista e permite tentar novamente.

## Escopo dos dados

Cookies são tratados pelo domínio registrável inteiro. Assim, incluir `accounts.exemplo.com` para limpar pode apagar cookies de `exemplo.com` e de seus outros subdomínios. A preservação segue o mesmo escopo e não garante todos os logins. Cache e localStorage usam origens HTTP/HTTPS, mantendo portas não padrão; outros subdomínios e portas precisam de entradas próprias. Um caminho na URL não restringe a limpeza a uma página.

Em **Geral → Histórico de navegação → Apagar visitas**, escolha **De qualquer data** (padrão) ou visitas com mais de **7**, **14** ou **28 dias**. A opção anterior de 30 dias passa para 28 dias. O período é contado em intervalos de 24 horas a partir do início da limpeza. Sem restrição de sites, a limpeza por período remove as visitas antigas mesmo que a página tenha sido acessada novamente.

Com uma lista ativa, a extensão filtra URLs HTTP e HTTPS pela origem, incluindo a porta.

- **Preservar a lista** com sites cadastrados apaga todas as visitas fora da lista. Com 7, 14 ou 28 dias, a limpeza também remove as visitas anteriores ao limite em todo o histórico, inclusive nas páginas revisitadas. **De qualquer data** mantém todas as visitas aos sites da lista.
- **Limpar somente a lista** mantém os demais sites intactos. A [API de histórico](https://developer.chrome.com/docs/extensions/reference/api/history) remove todas as visitas de uma URL ao usar `deleteUrl`. Por isso, nesse modo, uma URL com qualquer visita recente é preservada por inteiro quando há limite de idade.

As URLs consultadas não são incluídas nos relatórios nem na sincronização. A categoria Limpeza sincroniza as listas, o modo e o período (`historyDays` igual a 0, 7, 14 ou 28).

O histórico de downloads e os formulários continuam sendo limpos globalmente quando selecionados. Arquivos baixados e senhas salvas são preservados.

## Persistência e execução

| Tipo | Modo | Lista preservada | Lista a limpar |
| --- | --- | --- | --- |
| Histórico | `historyCleanupMode` | `excludedHistorySites` | `includedHistorySites` |
| Cookies | `cookieCleanupMode` | `excludedSites` | `includedSites` |
| Cache | `cacheCleanupMode` | `excludedCacheSites` | `includedCacheSites` |
| localStorage | `localStorageCleanupMode` | `excludedLocalStorageSites` | `includedLocalStorageSites` |

O modo ausente continua sendo `exclude`. `rules.js` concentra o contrato, a normalização e o plano de remoção. Modos inválidos ou listas corrompidas interrompem antes de qualquer exclusão. O plano usa `excludeOrigins` ou `origins`, nunca ambos, e mantém operações globais separadas das filtradas. Uma inclusão vazia não é enviada como filtro vazio nem convertida em limpeza geral.

Limpar agora usa o snapshot confirmado com seus modos e listas. Clientes antigos que não enviam os novos campos mantêm a política armazenada, para não ampliar uma inclusão existente. Automação e retomada usam o mesmo plano. Tipos sem alvos não aparecem como limpos no relatório; quando não há nenhuma operação, não são incrementados o contador nem a data de sucesso.

A interface serializa alterações, preserva a lista correta em adições/remoções e ignora leituras atrasadas. Importação em andamento que perde seu destino por troca de modo não escreve nem na lista anterior nem na nova; pode ser iniciada novamente no destino escolhido. Falhas ao salvar o modo mostram erro e restauram a seleção efetivamente armazenada. Se a leitura do novo destino falhar, o editor permanece bloqueado e oferece Tentar novamente, impedindo editar a lista anterior sob o modo novo.

## Validação em 15/11/2026

**556 testes passaram**, sem falhas ou testes ignorados. A suíte cobre combinações de modos nos três tipos, listas antigas, inclusão vazia, dados inválidos, relatório de tipos efetivamente removidos, snapshots manuais, tradução, persistência automática, isolamento de listas, importação/duplicados e respostas atrasadas. `check:ui`, `check:integrity` e `git diff --check` passaram.

O runner `scripts/check-cleanup-filters-native.cjs` validou as APIs reais no Edge 157.0.4341.60 em perfil descartável, com dois sites locais: inclusão apagou cookies, cache HTTP e localStorage somente do site listado; exclusão preservou esse site e limpou o outro. O cache foi conferido por contagem de requisições ao servidor local, e os dados das duas origens foram consultados depois da conclusão. Inclusão vazia preservou ambos os sites, as listas de exclusão e os registros de sucesso anteriores. As capturas em `work/ui-review` foram inspecionadas. Não foram usados dados pessoais, contas reais ou perfil habitual do navegador.

## Validação da 1.7.42

**560 testes passaram**, incluindo confirmação, cancelamento, isolamento entre os três tipos, preservação da inclusão, mudança de modo/lista durante a confirmação e falha de gravação com nova tentativa. No Edge 157.0.4341.60, com perfil descartável e sites locais, o runner confirmou cancelar e executar o botão, mantendo a inclusão, as outras exclusões, os dados dos sites e o registro da última limpeza. A captura do diálogo foi inspecionada; os testes reais de inclusão/exclusão e lista vazia também passaram.
