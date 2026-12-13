# Histórico de versões e validações

Cada registro descreve o código, o ambiente e as limitações da época. Para repetir os testes, use o [roteiro de validação atual](validacao.md). As tarefas em aberto estão em [Próximos passos](../PROXIMOS-PASSOS.md).

- [Resultados de 1.9.51 a 1.9.47](#resultado-da-1951)
- [Revisões de 1.9.41 a 1.9.36](#histórico-da-1941)
- [Verificações anteriores](#verificações-anteriores)
- [Sincronização na 1.7.38](#sincronização-na-1738)
- [Evolução da VPN](#evolução-da-vpn)
- [Evolução da Nova guia](#evolução-da-nova-guia)

## Resultado da 1.9.51

Foram recompilados os templates, a Sincronização, a interface da VPN, os estilos dos painéis e a Nova guia. Passaram os 770 testes da raiz, os 39 da Nova guia, a conferência dos [componentes compartilhados](ui-components.md) e a integridade de 69 arquivos. Há testes para as variantes de aviso, entrada de senha, edição de texto com IME, gravação automática, erro de validação sem nova tentativa e prevenção de controles duplicados.

Em perfis temporários do Helium 159.0.8154.58 e do Edge 159.0.4402.55, o teste nativo conferiu os 18 interruptores e seus rótulos, os formulários de cookies, cache e armazenamento local, foco inicial em Cancelar e retorno ao disparador após Escape. Também verificou os painéis de Sincronização e VPN, o editor da Nova guia e a reserva restaurada. No Helium foi feita uma revisão visual em português dos painéis Geral, Cache e Módulos no tema escuro.

No Edge, passaram a atualização desde a 1.9.46 e a rodada offline de 16 widgets e cinco fundos, incluindo importação e reinício. Não houve login em contas externas. As verificações automáticas de duplicação cobrem os padrões descritos na biblioteca e não equivalem a uma avaliação visual de todos os estados.

## Resultado da 1.9.50

Passaram 761 testes, a conferência da UI e a integridade de 68 arquivos. Os testes cobrem a desativação com a reserva como única aba, a restauração sem registro de sessão, a proteção individual desligada e a navegação pendente para outro endereço.

O teste de restauração tardia de `scripts/check-extension-native.cjs` passou no Edge 159.0.4402.55 e no Helium 159.0.8154.58. Em outro perfil descartável do Helium, selecionei `Never` em `chrome://flags/#close-window-with-last-tab`, desliguei Abas pelo canal de controle da extensão e reiniciei o navegador. A página de reserva aberta sozinha passou a `chrome://newtab/` sem ficar fixada. A navegação seguinte preservou o ID da aba.

O fechamento manual por Ctrl+W continua sem confirmação. No navegador sem interface gráfica, o atalho simulado não fechou a aba e a remoção direta por API encerrou a janela de teste. A extensão não tenta manter janelas abertas quando Abas está desligado.

## Resultado da 1.9.49

Passaram `build:i18n`, `build:newtab`, `build:sync`, `build:vpn`, `check:ui` e `check:integrity` (68 arquivos). A suíte principal passou nos 758 testes, sem falhas nem omissões. A Nova guia passou nos 39 testes.

No Edge 159.0.4402.55, `check-newtab-native`, `check-extension-native` e `check-upgrade-native` passaram em perfis descartáveis, sem contas reais. A atualização partiu da versão 1.9.46.

A [comparação de origens](atualizacoes-origens.md) repetiu os resultados da 1.9.48. A análise de 544 arquivos de texto e dos recursos selecionados não encontrou arquivos idênticos aos das referências. Esse resultado não comprova autoria exclusiva, especialmente porque o pacote original da Kuuloa 2.0.9 continua sem verificação direta.

## Resultado da 1.9.48

Os builds de Nova guia, sincronização e VPN passaram, assim como a conferência de UI e a integridade dos 68 arquivos. A suíte principal passou em 750 testes, sem omissões, e a Nova guia em 39. O teste da categoria antiga de citações cobre cache anterior, troca de idioma, virada da hora e ausência de requisições. A [comparação de origens](atualizacoes-origens.md) registra versões, método e limites.

No Edge 159.0.4402.55, os três scripts de validação nativa passaram em perfis descartáveis. A rodada incluiu os painéis, 16 widgets, cinco fundos, importação, reinício e atualização desde a 1.9.46. Não foram usadas contas pessoais nem validados serviços reais nesta rodada.

## Resultado da 1.9.47

A referência de partida foi `31867d1`, versão 1.9.46. Os 685 testes iniciais, a conferência de UI e a integridade passaram. Os builds de Nova guia e VPN encontraram um caminho temporário incompatível com o Webpack no sandbox Windows. O helper `scripts/build-directory.cjs` usa a pasta ignorada `work` quando o caminho contém uma exclamação. Uma rodada concorrente esgotou memória em processos de teste. A validação final separou os builds e manteve dois processos para os testes.

Foram instalados os quatro lockfiles com `npm ci --ignore-scripts` em uma cópia de trabalho sem `vendor` e sem os bundles de entrada da validação. Foram executados `build:ui`, `build:i18n`, `build:newtab`, `build:sync`, `build:sync-engine` e `build:vpn`. A cada revisão de fonte foi refeito o build correspondente. Os arquivos gerados vieram dessa cópia. Na raiz, `npm test` passou em 749 testes sem falhas ou omissões, `npm test --prefix newtab` passou em 39 testes de cinco suítes, `check:ui` passou e `check:integrity` conferiu 68 arquivos e a verificação de origens. Consulte o [inventário](atualizacoes-origens.md).

### Edge 159.0.4402.55 no Windows

Use Node 24, Playwright disponível em `NODE_PATH` e o executável em `CHROMIUM_PATH`. Os runners abaixo ficam em `scripts/` e criam perfis descartáveis. Foram usados apenas dados sintéticos, com servidores de teste ou rede bloqueada conforme o cenário.

| Runner | Resultado observado |
| --- | --- |
| `check-extension-native.cjs` | Instalação limpa, worker, popup, Git e Drive, painel VPN desconectado, proxy sem controle indevido, fuso inválido e editor passaram. |
| `check-upgrade-native.cjs` | A instalação 1.9.46 obtida do Git foi substituída no mesmo caminho e perfil. ID da extensão, preferências, listas, perfil desativado, mapeamentos e links permaneceram. Uma tarefa antiga foi editada, persistida e relida. Requer o commit de referência no histórico local. |
| `check-cleanup-filters-native.cjs` | Duas origens HTTP locais, inclusão, exclusão, lista vazia e confirmação da remoção de exceções passaram. Após leituras prematuras na primeira rodada, o teste aguarda a gravação do modo, o contador da operação e a propagação do resultado para a página. As verificações de cookies, cache, armazenamento e origem protegida foram mantidas. Duas repetições seguidas passaram. |
| `check-modules-native.cjs` | Desligar e reativar módulos, autoplay, aba de reserva, liberação do proxy e manutenção das preferências passaram. |
| `check-newtab-native.cjs` | Os 21 plugins ativos abriram offline. Também passaram imagens locais, duas abas, troca de idioma, edição por teclado, exportação, rejeição de formato futuro, importação e reinício. O mapa tem cobertura adicional na suíte da raiz. |
| `check-vpn-native.cjs`, `check-vpn-auth-native.cjs`, `check-vpn-return-native.cjs` | Passaram 10 cenários de proteção e proxy, quatro verificações de desafio 407 e cinco de retorno. A página de erro após falha do proxy e a simulação de troca de controle usam abas separadas para evitar colisão de navegações. Zero requisições diretas antes da liberação no cenário de bloqueio. |

### Limites da evidência

Os testes de Git usam também um repositório descartável por HTTP local. Drive, autenticação e a conta Proton usam respostas simuladas. Os resultados não certificam ausência de vazamentos em uma VPN real, nem cobrem todas as políticas empresariais, interrupções de agrupamento de abas, continuações históricas em IndexedDB, todas as configurações de provedores online ou revisão por falantes nativos. A leitura de formatos antigos e a validação no Edge abrangem os exemplos documentados. Não foram usados perfis pessoais.

## Histórico da 1.9.41

Na **1.9.41**, as duas execuções da suíte passaram com 685 testes cada. A verificação da interface e a de integridade também passaram. O limite de dois processos reduziu a pressão de memória observada no teste do Mapa de favoritos. A causa da falha de alocação continua sem confirmação.

| Versão | Cobertura da revisão de dezembro de 2026 |
| --- | --- |
| 1.9.41 | Importação de listas no Autoplay, campos de senha do backup e concorrência da suíte |
| 1.9.40 | Contraste, foco, tradução e mensagens de erro |
| 1.9.39 | Edição de até 5.000 regras, preservação de foco e rolagem |
| 1.9.38 | Backup de perfis com e sem senha, validação e retomada após falha |
| 1.9.37 | Popup e opções em larguras estreitas e amplas, com zoom de 100% e 125% |
| 1.9.36 | Gravações lentas, alterações rápidas, falha e nova tentativa |

As verificações isoladas não comprovam o comportamento de contas e redes reais. Veja as [pendências](../PROXIMOS-PASSOS.md), o [checklist manual](validacao.md#checklist-manual) e o [registro completo anterior à reorganização](https://github.com/lfquerobin/super-extensao/blob/0a85932b2a9efafe39ad1eb44700582f9751061e/docs/validacao.md).

## Evidências por versão

<details>
<summary>Versão 1.9.41 — correções finais, 12/12/2026</summary>

Base `bb046af` (1.9.40), Windows, Node.js 24.20.0. Dados fictícios e perfil descartável, sem serviços externos.

### Autoplay e backup no DOM simulado

Antes da correção, o teste pelo formulário com `[null,true,123,["site.example"]]` detectou uma gravação indevida. Agora o formulário rejeita a lista inteira antes de criar chaves. A amostra, lista mista, objetos inválidos, lista aninhada ou vazia, JSON inválido, falha de leitura e arquivo acima de 1 MiB não gravaram Autoplay nem produziram sucesso. Estado anterior preservado, seletor limpo e aviso traduzido em PT-BR e inglês. Lista válida no limite simulado e objeto com `siteSettings` mantiveram normalização, mesclagem e ações após reabrir.

No pacote Vue recompilado, o teste novo usa Web Crypto do Node no JSDOM. Conferiu proteção explícita, campos compartilhados, Enter, bloqueio durante processamento, foco ao pedir senha, erro sem criar perfil e nova tentativa concluída. O teste de exportação padrão continua verificando a ausência de credenciais.

### Helium Chromium 159.0.8154.58 headless

Extensão descompactada 1.9.41 em `popup.html`, com resolução externa bloqueada. O Autoplay recusou a amostra e a lista mista, exibiu o aviso em português e preservou a regra anterior. Após nova seleção com o mesmo nome e conteúdo válido, o erro desapareceu e a regra normalizada coexistiu com a anterior após recarregar. No Backup, exportação protegida de perfil Git fictício, seleção do arquivo gerado, senha incorreta e nova tentativa com sucesso.

Na revisão da 1.9.40, os campos de senha mediam 21 px, raio zero, fonte de 13,33 px e borda de 2 px. Agora, nas oito combinações de claro/escuro, 360/880 px CSS e zoom de 100%/125% confirmado pela API de abas, exportação e importação coincidiram com a senha de Conexões. Altura de 40 px, raio de 8 px, fonte de 12 px. Borda sólida #786D84 no claro e #887E94 no escuro. Foco programático com contorno sólido #3E324C e #E8E5EC, respectivamente. A 100%, borda de 1 px e foco de 2 px. A 125%, o CSS computado nos três campos indicou 0,8 e 1,6 px CSS (1 e 2 pixels físicos).

### Suíte e memória

Medições sequenciais na base. Pico aproximado pela soma de WorkingSet64 dos processos Node visíveis a cada 250 ms, incluindo memória compartilhada. Durações do executor Node.

| Execução | Aprovados | Tempo | Pico (MiB) |
| --- | ---: | ---: | ---: |
| Mapa isolado | 1/1 | 16,28 s | 323 |
| Padrão original | 683/684 | 82,22 s | 23.380 |
| Concorrência 2, base original | 684/684 | 63,85 s | 603 |

A execução padrão reproduziu `RangeError: Array buffer allocation failed` no Mapa. Uma primeira rodada com concorrência 2 coincidiu com a edição do teste de Autoplay e falhou nessa regressão ainda sem correção. A tabela usa a medição refeita com o teste original.

O teste do Mapa desmonta a raiz React, fecha a janela e restaura referências globais em `finally`. Verifica a remoção do listener de alteração. A inspeção dos efeitos, temporizadores e esperas não revelou vazamento específico. A diferença de memória apoia limitar `npm test` a dois processos, sem comprovar a causa da falha. Nenhuma alteração no Mapa.

`npm run build:sync` concluído. No JavaScript gerado apenas as duas classes mudaram. Os quatro arquivos de teste direcionados passaram (44/44), assim como `check:ui` e `check:integrity` (67 arquivos). Duas execuções consecutivas de `npm test` passaram em 685/685, sem omissões, em 56,57 s e 46,29 s. Aos 684 testes da base somou-se um de backup e o de Autoplay foi ampliado.

</details>

<details>
<summary>Versão 1.9.40 — acabamento visual e acessibilidade, 12/12/2026</summary>

Base `681fb39` (1.9.39). Windows, Node.js 24.20.0, Helium Chromium 159.0.8154.58 headless e Playwright 1.65.1. Perfis descartáveis, dados de teste, resolução de nomes externos bloqueada na extensão e serviços simulados. Medições de geometria e CSS computado. As razões abaixo usam luminância relativa sRGB das cores sólidas, sem estimar a composição sobre imagens.

### Contraste antes e depois

| Par | Escuro | Claro |
| --- | --- | --- |
| Borda antiga sobre superfície, mantida nos cartões | #3B3443 / #1B181F · 1,47:1 | #DCD6E1 / #FFFFFF · 1,42:1 |
| Borda de campo sobre superfície | #887E94 / #1B181F · 4,56:1 | #786D84 / #FFFFFF · 4,86:1 |
| Mesma borda sobre fundo | #121015 · 1,58 → 4,91:1 | #F6F4F7 · 1,30 → 4,45:1 |
| Mesma borda sobre elevada | #25212B · 1,32 → 4,10:1 | #EEEBF0 · 1,21 → 4,12:1 |
| Mesma borda sobre seleção | #302936 · 1,18 → 3,65:1 | #E9E2EF · 1,12 → 3,84:1 |
| Foco de campo sobre superfície, sem mudança | #E8E5EC · 14,08:1 | #3E324C · 11,90:1 |
| Foco primário, antes igual ao preenchimento | #121015 / #E8E5EC · 1 → 15,17:1 | #F6F4F7 / #3E324C · 1 → 10,88:1 |

No switch ligado o contorno coincidia com o preenchimento (1:1). O anel agora fica a 2 px da trilha, com o contraste do foco sobre a superfície. Desligado, o indicador sobre a trilha tem 4,91:1 e 4,45:1, respectivamente. Textos principal e secundário sobre a superfície continuam em 14,78 e 8,16:1 no escuro e 18,91 e 6,63:1 no claro. O limiar de 3:1 se refere a limites e estados essenciais de controles ativos.

### Chromium

**Matriz A** — PT-BR e inglês × escuro e claro × 100% e 125% × 360, 416, 425, 520, 620 e 880 px CSS nas opções. Em `scripts/check-popup-layout.cjs`, 48 combinações sem falhas de geometria, com zoom conferido pela API de abas, tolerância de 1 px, foco programático, rolagem e teste do centro dos controles. **Matriz B** — os mesmos idiomas, temas e zoom em 360 e 880 px CSS nas páginas independentes. A largura de rolagem da raiz coincidiu com a largura interna. As interações adicionais são amostras.

| Superfície | Condição e evidência | Limite |
| --- | --- | --- |
| Popup real | `openPopup`, 100%, 425 × 481 em PT-BR escuro e 520 × 481 nas outras três combinações. Idioma com a nova borda, sem excesso horizontal. Reabriu a 440 px de altura | Sem zoom independente de 125% no popup da barra |
| Opções | A, navegação, seletores compactos, alça por teclado e arraste | Sem janela visível nesta rodada |
| Limpeza | A, cinco seções. Campos de modo e destino com 40 px, intervalo de 6 px e raio de 8 px. A 360 px, erro de domínio, lista longa, Tab, Shift+Tab, Escape e retorno ao preset Forte | Sem executar limpeza |
| Autoplay | A. A 520 px, nome do switch, alternância por Espaço, campo de 40 px, seletor desabilitado com opacidade 0,5 e botão de 36 px com brilho 1,1 no hover e 0,95 pressionado. Remoção compacta de 30 px com domínio no nome e foco de 2 px | Sem reprodução de mídia externa |
| Abas | A, Tab e Shift+Tab no interruptor de proteção com nome traduzido | Sem fechar a última janela |
| Módulos | A, foco e nome do switch de Limpeza | Sem recarregar módulos nesta rodada |
| Sincronização | A, Vue sem perfis, criação e conexões. A 600 px e 100%, perfil fictício, busca com um único contorno de 2 px no rótulo, assistente e retorno de foco na árvore | Sem conta remota |
| VPN | A, boas-vindas, botão de entrada com nome acessível e foco contrastante | Sem login, lista autenticada ou túnel |
| Nova guia | B, React, editor por S e Tab, seletor de 40 px. Botão vetorial de 46 px com opacidade 0,5 em repouso | Sem avaliar todas as imagens e widgets |
| Aba reserva | B, título traduzido e tema ativo. Página informativa sem controles | Abertura direta |
| Bloqueio VPN | B, bloqueio simulado, Tab, Enter, Escape na confirmação e foco de volta a Liberar | Sem liberação de rede |

Em PT-BR escuro e inglês claro, Espaço abriu o seletor do Autoplay na superfície do tema com fundo preto de alfa 0,533 atrás da lista. Escape removeu a camada e manteve o foco no seletor. Emulação de movimento reduzido resultou em transições de 0 s. Em cores forçadas, o switch alternou entre cores do sistema com posição distinta e foco Highlight. Sem leitor de tela ou teste do seletor legado do sistema.

Com cores forçadas, a camada de escurecimento ficou sem conteúdo mesmo com o seletor aberto. No Mapa de favoritos recompilado, PT-BR, 520 px e 100% nos dois temas, o painel de busca teve um único contorno de 2 px, a seleção por seta ganhou uma barra de 3 px e Escape devolveu o foco a Buscar favoritos. O seletor de ordenação manteve 17,81 px de altura na área compacta da pasta, com a nova borda sobre superfície opaca.

**Mensagens.** Na base, JSON inválido do Autoplay revelou um marcador fictício e o diagnóstico do parser em inglês. Depois, o mesmo arquivo mostrou “Arquivo de regras inválido.” ou “Invalid rules file.”. Um arquivo válido removeu o aviso e apresentou a regra. A Sincronização já usava mensagens traduzidas na 1.9.38. No pacote compilado com APIs simuladas, repetimos erro de arquivo e exportação e reimportação protegidas nos dois idiomas sem alerta nativo. O console registrou o aviso de política de unload.

### Automação e pendências

Passaram os 29 testes direcionados da etapa e 14 de salvamento do popup. DOM simulado e análise de CSS cobrem contraste, separação de bordas, foco, estados de carregamento, vazio, sucesso, erro, nova tentativa e tradução do alerta ao mudar de idioma. Arquivo ilegível, malformado, vazio de regras ou grande demais não gravou regras. O Webpack rejeitou o caractere de exclamação no caminho temporário do sandbox. A recompilação fora dele passou. Passaram `build:panels`, `build:newtab`, `check:ui`, `check:integrity` (67 arquivos) e `npm test` (684 testes, inclusive Mapa de favoritos, sem falha de memória).

As etapas 1.9.36 a 1.9.39 já registram salvamento em série, responsividade, proteção dos backups e preservação de foco nas listas. Permanecem fora desta validação funcional o encerramento e recuperação no navegador pessoal, a convergência Git entre perfis reais e a recuperação de conexão VPN real.

</details>

<details>
<summary>Versão 1.9.39 — listas de domínios e foco, 12/12/2026</summary>

Windows, Node.js 24.20.0, Edge Chromium 159.0.4402.55 headless, Playwright 1.62.1, janela de 520 × 700. Comparação com `17032a3` (1.9.38). O script opcional `node scripts/check-domain-lists.cjs` exige Playwright e Edge. Para a base, execute o mesmo script a partir da pasta da versão anterior com `--baseline`. Cada execução usa perfil descartável, popup local, rede externa bloqueada e APIs simuladas.

**Autoplay no navegador.** Domínios determinísticos de site00000.test em diante. Tempos em ms desde o evento change no seletor central até o valor esperado na gravação e na lista, com dois quadros de animação para incluir uma oportunidade de pintura. A primeira edição aparece separada. As demais colunas mostram mediana e intervalo de cinco alternâncias. A última coluna mede até a notificação do armazenamento simulado, incluindo preparação e cópia dos dados.

| Regras | Primeira antes → depois | Antes | Depois | Mediana até notificação antes → depois |
| ---: | ---: | ---: | ---: | ---: |
| 10 | 19 → 19 | 20 (13–20) | 20 (20–60) | 0 → 0 |
| 100 | 154 → 176 | 40 (40–50) | 20 (20–20) | 1 → 0 |
| 1.000 | 259 → 16 | 256 (240–274) | 20 (20–20) | 12 → 1 |
| 5.000 | 1.405 → 78 | 1.275 (1.188–1.487) | 59 (50–69) | 43 → 8 |

Houve uma gravação por edição nas duas versões. Antes, o MutationObserver contou duas remoções e duas inserções por linha a cada edição. O foco voltava a outro SELECT pelo rótulo. A perda para BODY ao editar não se reproduziu nessa base. Depois, o seletor original, a primeira linha e a rolagem permaneceram, sem inserções, remoções ou mutações de atributos na lista. A alteração nativa da propriedade value foi conferida separadamente. O teste de regressão contou uma chamada de renderização.

O PerformanceObserver registrou seis tarefas longas com 1.000 regras (233–260 ms) e seis com 5.000 (1.152–1.442 ms) na base. Depois, houve apenas quatro com 5.000 (50–63 ms). A primeira edição de 100 regras ficou 22 ms mais lenta e uma repetição de 10 levou 60 ms. Não houve aumento das medianas. Mantivemos todas as linhas acessíveis por teclado sem virtualização. A medição cobre edição, sem estimar o custo da montagem inicial ou isolar a pintura da lógica de renderização.

**Repouso.** Com 100 regras, alternamos Abas e Autoplay por 60 ciclos. Após 3,5 s de repouso e coleta explícita de lixo pelo CDP em 0, 20, 40 e 60 ciclos, a base manteve 3.579 nós e 300 listeners. Na nova versão foram 3.585 nós e 300 listeners em todos os pontos. O heap JS usado em bytes passou por 2.025.712, 2.040.964, 2.045.496 e 2.045.496 na base e 2.041.540, 2.055.956, 2.060.488 e 2.060.488 depois. Não observamos crescimento contínuo nesse intervalo.

**Interações no Edge.** Com 30 regras, Enter removeu itens do meio, início e fim em Autoplay, Limpeza (Cookies) e VPN com motor simulado. O foco seguiu para o próximo botão ou o anterior no fim. Os nomes acessíveis incluíram o domínio. A rolagem central permaneceu em 624 px nos três casos e o fim acompanhou o novo limite de 1.060 px. A Limpeza preservou a ação durante a gravação e a VPN reaproveitou a lista ao recriar o painel. Também testamos filtro, troca para inglês e tema claro, inclusão, falha e nova tentativa no Autoplay e atualização de outra página por uma ponte de armazenamento fictícia. A VPN foi montada a partir das fontes com adaptador de teste.

**Automação.** Passaram os 67 testes direcionados de listas, fluxos, Limpeza e VPN e os 13 de salvamento do popup. A cobertura inclui troca de idioma, opções, texto externo, controles desabilitados, callbacks, filtro sem leituras, foco na lista vazia, edições rápidas na mesma regra, resposta antiga e alterações externas. Passaram `build:vpn-ui`, `check:ui`, `check:integrity` (67 arquivos), `npm test` (680 testes, inclusive Mapa de favoritos) e `git diff --check`. O popup carrega o componente diretamente. A VPN o incorpora em `vpn/interface.js`. Os templates não mudaram.

**Limites.** Sem perfil pessoal, serviços, favoritos, histórico, credenciais ou proxy reais. Não medimos a latência do armazenamento real do Chromium nem executamos leitor de tela.

</details>

<details>
<summary>Versão 1.9.38 — privacidade dos backups de perfis, 12/12/2026</summary>

Windows, Node.js 24.20.0 e Edge Chromium 159.0.4402.55. Na base `3a92fb2` (1.9.37), o teste do pacote confirmou senha Git legível no JSON. Com a interface em português, `{bad` mostrou um alerta nativo com o diagnóstico em inglês do parser.

**Automação.** Passaram 26 testes direcionados de interface, sincronização, logs e migração e quatro de política de backup. Os marcadores de Git, Drive, serviços antigos, URLs e objetos aninhados ficaram fora dos bytes em claro e os perfis originais permaneceram intactos. Foram exercitados seleção parcial, JSON seguro, legado, proteção com resultados distintos, senha incorreta seguida da correta, adulteração, versão e parâmetros inválidos, arquivo vazio, malformado e acima do limite, tipos, quantidade e lote misto desativado. Testes de gravação e recarga cobrem retomada sem duplicação, inclusive erro na segunda gravação pelo adaptador do pacote. A senha ausente foi preenchida e persistida no editor.

**Navegador.** O runner `scripts/check-interface-native.cjs` carregou o pacote compilado em perfil descartável com APIs simuladas e rede externa bloqueada. Em PT-BR/escuro e inglês/claro, Enter, Espaço e Tab acionaram o seletor, a proteção e as ações de exportar/importar. O mesmo arquivo inválido apresentou erro traduzido com foco duas vezes em cada idioma. O download protegido foi reimportado. Nenhum diálogo nativo de alerta, erro de página ou transbordamento horizontal no contêiner de Backup. O console registrou aviso de política de unload. O Edge precisou rodar fora do sandbox após falha de inicialização do Crashpad.

**Suíte.** `npm run build:sync`, `check:ui`, `check:integrity` (67 arquivos), versão nos quatro campos e `git diff --check` passaram. O motor e o worker não mudaram. O primeiro `npm test` passou em 673 de 674 com esgotamento de memória no Mapa de favoritos. Com concorrência 2, o Mapa passou e o novo teste de falha parcial precisou injetar a falha antes da inicialização do adaptador. Após corrigir a simulação, uma rodada com outras verificações simultâneas teve falhas no Mapa e em dois arquivos de testes VPN, com erros de alocação de memória. A execução final isolada de `node --test --test-concurrency=2 tests/*.test.cjs` passou nos 675 testes, sem falhas ou ignorados.

**Limites.** Não foram usados perfil pessoal, contas, proxy, favoritos ou sincronização reais. A retomada exige permanecer na tela. O agendamento fica desligado até revisão. A senha do arquivo não é recuperável. [Política e limites do formato](sync-interface.md#backup-de-perfis-na-1938).

</details>

<details>
<summary>Versão 1.9.37 — responsividade do popup e das opções, 12/12/2026</summary>

Windows, Node.js 24.20.0, Helium Chromium 159.0.8154.58 e Playwright 1.65.1. A comparação partiu de `21dd891` (1.9.36). Cada execução nativa usou perfil temporário, dados fictícios e resolução de nomes externos bloqueada.

**Medições no navegador.** As larguras estão em pixels CSS. Na página de opções de 520 × 700 a 125%, as bordas direitas de Idioma, Módulos e Modo da lista passaram de 498, 495,2 e 500 para 404, 399,2 e 404. A 100% ficaram em 498, 495 e 500 nas duas versões.

| Cenário | Zoom | innerWidth × innerHeight | scrollWidth antes | scrollWidth depois |
| --- | ---: | ---: | ---: | ---: |
| Opções | 100% | 520 × 700 | 520 | 520 |
| Mesma janela de opções | 125% | 416 × 560 | 520 | 416 |
| Popup real via openPopup, headless | 100% | 425 × 481 | 520 | 425 |
| Popup real via openPopup, janela visível | 100% | 520 × 580 | sem medição | 520 |

**Matriz das opções.** Em cada combinação de PT-BR ou inglês, tema claro ou escuro e zoom de 100% ou 125%, os valores de `innerWidth` foram 360, 416, 425, 520, 620 e 880. O corpo mediu respectivamente 360, 416, 425, 520, 520 e 620. O teste ajustou a viewport para cada largura e usou `chrome.tabs.setZoom` e `getZoom` para alterar e confirmar o zoom real. Altura interna de 700 e 560 e razão de pixels de 1 e 1,25, respectivamente.

Nas 48 combinações, o teste percorreu Geral, Cookies, Cache, Armazenamento local, Favoritos, Autoplay, Abas, Sincronização (perfis, criação e conexões), VPN sem conta e Módulos. Conferiu larguras de rolagem e de cliente, deslocamento horizontal, retângulos antes e depois do foco e o elemento no centro do controle após rolagem vertical. Nenhuma falha com tolerância de 1 px. Os seletores de modo e destino mantiveram altura de 40 px, raio de 8 px e intervalo de 6 px. O cabeçalho usa controles compactos para preservar espaço para o painel.

**Interação.** Em 360 px, a alça respondeu a End, seta para cima, Home e seta para baixo, entre 360 e 600 px. No diálogo do modo Forte, Tab e Shift+Tab alternaram as ações e Escape devolveu o foco. Foram medidos o erro de domínio inválido, a lista com 30 domínios longos e os painéis de Sincronização, VPN e Módulos na altura mínima. Após arrastar a alça de 360 para 440 px nas opções, o popup real reabriu com 440 px tanto em headless quanto com janela visível.

**Regressão.** Passaram os 30 testes direcionados, os 670 de `npm test`, `check:ui`, `check:integrity` e `git diff --check`. A mudança de interface ficou em `popup.css`, sem alterar templates nem fontes compiladas. Para repetir a matriz, disponibilize o módulo Playwright para o Node, defina `CHROMIUM_PATH` com o executável compatível com extensões e execute `node scripts/check-popup-layout.cjs`. A opção `--visible` abre a janela.

**Limites.** A matriz completa foi executada em headless nas opções. A janela visível serviu para conferir a abertura, telas estreitas e interações específicas. Os tamanhos da barra dependem do ambiente. Não foram usados perfis pessoais, contas autenticadas, serviços remotos, túneis VPN ou limpeza real.

</details>

<details>
<summary>Versão 1.9.36 — salvamento automático, 12/12/2026</summary>

Windows, Node.js 24.20.0 e Edge Chromium 159.0.4402.55. Base da comparação em `56429dd` (1.9.35). Os testes seguraram a primeira escrita até entregar as edições seguintes, sem depender de intervalos fixos.

**Antes.** Permitir seguido de Bloquear terminou em Permitir. Escuro → Claro → Sistema terminou em Escuro. O idioma chegou a duas escritas simultâneas. Uma falha ao ativar o cache deixou a opção marcada com o valor persistido falso e o cabeçalho de sucesso. Abas já terminava em `every`.

**Testes automatizados.** Os 123 testes direcionados passaram, incluindo os de Sincronização e VPN. O pico por fluxo foi uma escrita em Autoplay, Abas, Tema, Idioma e na sequência de preset e cache. A reabertura simulada confirmou Bloquear, `every`, Sistema e inglês. A integração cobriu domínio inválido seguido de válido, dois domínios e uma regra externa, troca de painel e idioma, falha antiga, rejeição final e repetição. O erro do cache desapareceu tanto com nova edição quanto com repetição, sem pedido de limpeza. Os testes também cancelaram os diálogos de cookies e do modo Forte.

**Navegador.** Popup gerado em Edge headless com perfil descartável, dados fictícios e APIs simuladas. Espaço acionou o cache, a falha apareceu em português, a troca para inglês traduziu a ação e Enter repetiu a gravação. Os temas claro e escuro mudaram o atributo do documento. Ao trocar para Abas durante a escrita de Autoplay, a sequência gravada foi Permitir → Bloquear. Nenhuma mensagem de limpeza foi enviada.

**Verificações.** Catálogos e interface regenerados. Versão igual nos quatro campos. `check:ui`, `check:integrity` e `git diff --check` passaram. O primeiro `npm test` passou em 668 de 669 testes. O Mapa de favoritos falhou com `RangeError: Array buffer allocation failed`. A repetição com `node --test --test-concurrency=2 tests/*.test.cjs` passou em 669 de 669, inclusive o Mapa, sem modificar esse módulo.

**Limites.** O popup confirma a persistência de Autoplay e Abas. A ponte de mídia e a reconciliação das abas reagem ao armazenamento sem devolver confirmação ao popup. Não foram exercitados o Helium, a reprodução em sites reais, o fechamento nativo de janelas, contas, proxy ou limpeza real. As filas são locais ao contexto da interface e não oferecem transação entre processos.

</details>

## Verificações anteriores

### Sincronização entre navegadores

Em novembro de 2026, o usuário confirmou o funcionamento do Google Drive com a raiz geral e, depois, a convergência de favoritos entre dois navegadores. Concorrência, reinício e grandes volumes ainda exigem ensaios específicos.

### Repetição no Helium: regras por site e recuperação

Na 1.7.19, as medições externas no Helium confirmaram o roteamento esperado para inclusão, exclusão e subdomínios após recuperação da conexão. As regras originais foram restauradas. Consulte os [cenários e limites da VPN](vpn-validacao-pc.md).

### Execução no Windows 1.7.19

No Edge 157 com perfil temporário, o teste de proxy local confirmou o bloqueio antes da conexão, após queda e após reinício, sem pedidos diretos antes da liberação explícita. Na Nova guia, o teste com dados fictícios cobriu edição de widgets, imagem local, idioma em duas abas, importação, exportação e persistência após reinício.

## Sincronização na 1.7.38


**Registro histórico da 1.7.38.** Na 1.7.39, perfis, OAuth, criptografia e regras passaram a gravar automaticamente; veja [a política atual](ui-components.md) e [a validação](validacao.md).

Migração concluída em 15/11/2026 sobre a 1.7.37 (`301d601`).

### O que mudou

A sincronização usa Vue 3.5.45 e Vue Router 4.6.5. Campos, seletores, switches, rádios, botões e formulários usam HTML nativo com a biblioteca comum. Vue 2, Vuetify 2, Vuex 3, Vuelidate e seus loaders foram removidos das dependências do motor. O estado usa `reactive` com a fachada de comandos existente. Rotas continuam por hash.

Google Drive e Git continuam sendo as únicas opções. IDs, `superSync:`, credenciais, cache, alarmes, mensagens e formatos de backup foram preservados. A edição mantém um rascunho até Salvar; cancelar a edição da criptografia também limpa o segredo temporário. A autorização Google apresenta falhas no formulário, permite nova tentativa e só aplica as credenciais ao salvar o perfil. OAuth continua usando a implementação de autorização existente.

Na Nova guia, foram removidos `@sentry/browser`, seu inicializador e a captura de exceções. O limite de erros local dos widgets e a tela `Crashed` permanecem. Configurações, widgets e backups não mudaram de formato.

### Fontes, compilação e licenças

- `sync/source`: aplicação e telas atuais.
- `ui/vue*.js` e `ui/vue.css`: componentes Vue 3/HTML nativo compartilhados.
- `sync/package.json` e lockfile: dependências da interface e de sua compilação; a versão interna 1.0.0 identifica esse pacote independente. A versão instalada 1.7.38 está no manifest e nos três campos de versão do projeto raiz.
- `scripts/sync-webpack.cjs`: compila interface e worker, resolve `@sync-engine` para o legado e rejeita Vue 2/Vuetify/Vuex/compat no grafo gerado.
- `vendor/floccus-source`: núcleo de compatibilidade, conectores e fonte histórica. Suas antigas telas e configurações webpack não integram o pipeline atual.
- `sync/THIRD-PARTY-NOTICES.txt`: licenças completas das dependências de produção da interface e da fonte MDI distribuída, regeneradas por `build:sync`. A licença ausente no pacote npm de `@vue/devtools-api` foi obtida da tag exata da origem; proveniência em `scripts/licenses/README.md`.

Execute `npm ci`, `npm run setup:sync` e `npm run setup:vpn`, depois `npm run build:sync` e `npm run build:sync-engine`. Para a Nova guia, use `setup:newtab` e `build:newtab`. Os artefatos compilados são versionados; a instalação não depende de Node.js. As fontes e licenças MPL originais permanecem disponíveis.

### Auditoria de dependências

Fotografia de `npm audit` em 15/11/2026; contagens de pacotes sinalizados, não de falhas comprovadamente exploráveis no bundle:

| Árvore | Produção | Incluindo ferramentas de desenvolvimento |
| --- | --- | --- |
| Nova interface `sync` | 0 | 0 |
| Nova guia (snapshot anterior à extração da 1.7.55) | 0 | 58: 17 baixos, 15 moderados, 26 altos |
| Compatibilidade `vendor/floccus-source` | 6 moderados | 36: 11 baixos, 17 moderados, 8 altos |

Os seis alertas de produção classificados pelo npm na compatibilidade são `@capacitor/cli`, `glob`, `minimatch`, `rimraf`, `uuid` e `xcode`, associados à cadeia de ferramentas nativas herdadas. Não são dependências Vue/Sentry. O novo compilador seleciona o código do motor necessário ao Chromium; a classificação npm não é uma análise de alcance do bundle. Os alertas de ferramentas ainda exigem uma etapa própria de manutenção e não foram ocultados com overrides ou `audit fix --force`.

As árvores raiz e VPN não receberam dependências novas nesta etapa; seus resultados anteriores estão em [auditoria-integridade.md](auditoria-integridade.md). Zero alertas numa árvore não equivale a certificação de segurança de toda a extensão.

### Evidências e limites

**514 testes passaram**, sem falhas ou testes ignorados. Foram recompilados interface, worker e Nova guia. `check:ui` e `check:integrity` passaram; a integridade estática conferiu 61 arquivos referenciados e as versões do projeto.

Testes DOM executam o bundle de produção: perfis existentes, senha Git, booleanos e intervalos, rascunho/Salvar, criptografia/cancelamento, arquivo Blob de exportação e importação pela seleção de arquivo, navegação por hash e serviços recusados. A autorização Google usa respostas sintéticas de permissão negada e de sucesso com PKCE/state, troca de token e identidade; preserva a criptografia e não persiste o access token.

No Edge 157.0.4341.60, com perfil temporário e dados fictícios, passaram a extensão completa/worker, painéis, dois provedores, ausência de proxy sem login, Nova guia/editor e recuperação de fusos corrompidos. O runner da interface validou árvore hierárquica, seleção exata, cancelamento/Escape/foco, assistente e temas claro/escuro. As capturas em `work/ui-review` foram inspecionadas. O runner da Nova guia confirmou notas, imagem local, widgets, idioma em duas abas, importação/exportação e persistência após reiniciar. Nenhum erro de página foi observado.

Esta rodada não autentica contas reais Google/Git/Proton, não executa sincronização remota com dados pessoais e não substitui a validação com dois navegadores reais. Os testes nativos usam Playwright/Edge com perfis isolados. Artefatos temporários e relatórios brutos ficam em `work`, fora do Git.

## Evolução da VPN

A **1.7.56** compila a VPN pelo pacote local em `vpn/` e inicializa o worker MV3 pelo ponto de entrada da Super Extensão. Os adaptadores GPL-3.0 do Proton ficam em `vpn/runtime`. A conta, a autorização e os servidores continuam sendo do serviço Proton.

A **1.7.31** compartilha os fluxos completos de importação e edição de domínios, a lista de regras do autoplay e as confirmações dos módulos. Também cancela desafios do próprio proxy durante a restauração inicial quando o endpoint ainda não pode receber credenciais. A correção desse caso passou em navegador nativo com proxy fictício local; ainda falta confirmar o cenário no perfil pessoal.

A **1.7.25** extrai consulta/cache de conta, política Free/pago e resolução das configurações de recursos para o núcleo próprio. Preserva as chaves e preferências existentes, ordena remoção do cache no logout e descarta respostas de uma sessão anterior. Endpoints, formatos, traduções e adaptadores Proton continuam presentes. O worker compilado foi validado em perfil temporário com dados fictícios; falta repetir a conta real.

**Motor 1.7.17:** máquina de estados, restauração, novas tentativas e gerenciamento de credenciais temporárias, transporte HTTP e catálogo/seleção próprios; operações de proxy ordenadas e confirmadas no navegador, descarte de conexões tardias após desconectar, recuperação por alarmes e persistência/rotação de tokens próprias. WebRTC e a coordenação de login também usam o núcleo próprio. A página oficial e os contratos/adaptadores do serviço permanecem. [Arquitetura e limites](vpn-engine.md).

A **1.7.17** atualiza as dependências compatíveis da VPN e substitui o empacotador vulnerável. A árvore npm da VPN fica sem alertas críticos/altos; ainda há alertas baixos/moderados nas ferramentas de desenvolvimento. [Versões, licenças, auditoria e reprodução](vpn-dependencias.md).

A **1.7.16** corrige o redirecionamento indevido para o aviso mesmo com a VPN conectada: a permissão de sessão e o bloqueio declaram explicitamente os tipos de recurso, incluindo navegação principal. Regras antigas sem essa cobertura não contam como liberação confirmada.

A **1.7.15** adiciona uma página local de proteção para novas navegações durante o bloqueio. Ela permite consultar o estado, tentar recuperar a conexão ou confirmar a liberação sem VPN. O aviso obrigatório e o painel também abrem essa página. A página não repete a navegação nem envia formulários automaticamente.

A **1.7.14** limita esperas de armazenamento e mensagens ao worker, mostra estado não confirmado e permite consultar novamente. Gravações nativas continuam ordenadas mesmo depois de expirar o prazo da interface; logout não é ultrapassado por uma gravação atrasada. Comandos de resultado desconhecido não são reenviados automaticamente. [Prazos e limites](vpn-engine.md#prazos-de-io--1714).

A **1.7.13** adiciona bloqueio de emergência: durante falhas detectadas, a rede dos sites é pausada, inclusive os excluídos, e aparecem aviso obrigatório de privacidade, ícone vermelho e ação para liberar explicitamente sem VPN. A página de conta Proton e chamadas da extensão ficam como exceções de recuperação. A nova permissão `declarativeNetRequest` é necessária. WebTransport fica bloqueado enquanto a proteção está armada.

Na **1.7.12**, o worker coordena o login com estado aleatório de validade de 15 minutos e consumo único; logout e uma nova tentativa invalidam respostas antigas. As escritas de proteção WebRTC são ordenadas e confirmadas. Abas de login abertas antes desta atualização precisam ser reabertas pelo botão **Entrar**. A revisão minuciosa em navegador continua pendente.

Na **1.7.11**, a escolha manual é preservada ao recuperar a conexão; verificações de saúde não trocam automaticamente um servidor escolhido pelo ID. Se ele estiver indisponível, escolha outro manualmente. O modo mais rápido mantém o failover quando há indisponibilidade confirmada.

## Evolução da Nova guia

Na **1.7.55**, a Nova guia passou a usar seu próprio pacote e build. A inicialização, os controles do dashboard, os widgets e os provedores ficam em `newtab/`. Os widgets adaptados mantêm a atribuição Tabliss e a licença GPL-3.0. As chaves e formatos usados para abrir layouts e imagens existentes são preservados.

Na **1.7.48**, o botão Super Extensão da Nova guia volta a ter fundo translúcido e desfoque, com maior opacidade ao passar o mouse ou focar pelo teclado, mantendo a nova paleta e logo.

Na **1.7.45**, o editor completo (fundos, widgets, aparência, idioma/fuso e importação/exportação/reset) usa `newtab/editor`; registro, nomes, descrições, disponibilidade por plataforma e ordenação do catálogo usam `newtab/engine/catalog.ts`. A lista acompanha o idioma atual. Os componentes funcionais dos widgets/provedores ainda são adaptadores do Tabliss, assim como os controles visuais compartilhados, ícones e seletor de fuso. Os painéis de cada plugin recebem sessões próprias, com descarte de gravações tardias; fechar o editor invalida importações e confirmações de reset pendentes. IDs, formatos JSON e imagens existentes são preservados.

Na **1.7.44**, a composição do dashboard, agrupamento/ordenação visual e o ciclo de montagem/descarte dos widgets usam `newtab/dashboard` e o núcleo próprio. Sessões descartadas ignoram gravações tardias e liberam seus indicadores de carregamento; um provedor ausente não derruba os demais widgets. Editor, catálogo, componentes e provedores continuam adaptados do Tabliss. Layout, IDs e armazenamento existentes são preservados.

Na **1.7.37**, fusos inválidos no backup são recusados antes de alterar configurações/imagens; dados antigos corrompidos usam o horário local para manter o dashboard e o editor acessíveis. A varredura passou 506 testes e validações nativas com perfil temporário. As dependências selecionadas foram corrigidas sem troca de versão principal; permanecem alertas nas bibliotecas legadas e ferramentas. [Relatório de integridade e limites](auditoria-integridade.md).

A **1.7.36** incorpora correções selecionadas do Tabliss: novo serviço HTTPS do widget de IP, com validação/erros e cache existente preservado; alinhamento dos links recolhidos; números do relógio com largura fixa; link do calendário para o perfil GitHub; e localização das fotos Unsplash com compatibilidade para o formato anterior. O widget de IP consulta `ipwho.is` somente quando adicionado ao dashboard, e sua informação pode permanecer em cache pelo intervalo configurado; ele não comprova o roteamento da VPN. [Avaliação das origens](atualizacoes-origens.md).

A **1.7.18** extrai estado, configuração, persistência, ações de fundos/widgets e importação/exportação para `newtab/engine`. O dashboard, editor e componentes dos widgets continuam baseados no Tabliss 2.6.0 adaptado. Mantém PT-BR/inglês, os dados existentes e o fundo inicial local. [Escopo, compatibilidade e limites da extração](newtab-engine.md). A engrenagem abre o editor; o botão **Super Extensão** abre os controles da extensão. A importação substitui a configuração do dashboard; imagens próprias precisam ser selecionadas novamente.
