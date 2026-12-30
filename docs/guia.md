# Guia da Super Extensão

[Instalação e atualização](../README.md#instalar-ou-atualizar) · [Privacidade](../PRIVACY.md) · [Desenvolvimento](desenvolvimento.md)

> [!IMPORTANT]
> A limpeza do histórico de navegação vem ativada. Para preservá-lo, desative **Limpeza** em **Módulos** antes de fechar a última janela.

## Guia rápido

| Para fazer isso | Onde encontrar |
| --- | --- |
| Escolher tema e idioma | Cabeçalho do popup ou das configurações |
| Escolher o que abre ao clicar no ícone | **Módulos → Visualização → Popup** (padrão) ou **Painel lateral** nos navegadores compatíveis. A escolha é salva automaticamente, acompanha o perfil de configurações criptografado e vale a partir do próximo clique. |
| Abrir a seção atual em uma página completa | **Abrir em uma guia** no popup |
| Buscar uma configuração | **Ctrl + K** na página de opções, depois **↑**, **↓** e **Enter** |
| Ativar ou desativar recursos | **Módulos** |
| Escolher o que apagar ao sair ou pausar a limpeza | **Limpeza → Geral** |
| Proteger sites ou limpar só os sites selecionados | **Limpeza → Histórico**, **Cookies**, **Cache** ou **Armazenamento local**. Cada tipo tem sua própria lista |
| Permitir ou bloquear reprodução por domínio | **Autoplay** |
| Proteger a última aba e configurar a aba reserva | **Abas** |
| Configurar Google Drive ou Git e transferir perfis | **Sincronização → Conexões**, **Novo perfil** e **Backup** |
| Conectar a conta Proton | **VPN → Entrar com a conta Proton** |
| Configurar regras da VPN por site | **VPN → Recursos → Tunelamento dividido** |
| Personalizar fundos e adicionar o Mapa de favoritos | Engrenagem da **Nova guia** |

As configurações são gravadas automaticamente. Se uma gravação falhar, corrija o campo ou use **Tentar novamente**. Para encerrar o navegador com a proteção da última aba ativa, feche a janela pelo **X** ou use **Sair**.

## Usar

[Preferências](#preferências-e-navegação) · [Mapa de favoritos](#mapa-de-favoritos) · [GitHub](#biblioteca-do-github) · [Spotify](#mini-player-do-spotify) · [Configurações](#sincronização-de-configurações) · [Favoritos e abas](#sincronização-de-favoritos-e-abas) · [VPN](#vpn) · [Nova guia](#nova-guia) · [Limpeza, Autoplay e Abas](#limpeza-autoplay-e-abas) · [Permissões](#permissões-e-dados)

### Preferências e navegação

Em **Módulos**, mantenha ligados apenas os recursos que você usa. Os seis módulos começam ativos em uma instalação nova. Alterar um interruptor salva e recarrega a extensão automaticamente. Recarregue páginas já abertas para atualizar as integrações. Os dados e as configurações são preservados para reativação.

Desligar a VPN desconecta e libera proxy, WebRTC e bloqueios de tráfego controlados pela extensão. Sincronização desligada não inicia o motor nem os agendamentos. Uma sincronização em andamento precisa terminar ou ser cancelada antes de mudar módulos. A Nova guia desligada abre uma página simples, sem dashboard, widgets ou conexões externas. A substituição da guia pelo manifesto permanece. Arquivos e permissões fixas continuam no pacote. [Funcionamento e limites](modulos.md).

Em **Limpeza → Geral**, o botão **Limpar agora** abre a prévia das categorias e dos sites afetados. A limpeza só começa depois da confirmação. Use **Pausar** para suspender a limpeza automática.

Na página de opções, a navegação fica na lateral quando houver espaço. A pesquisa aceita termos sem acentos, como `ultima aba`. Pressione **Esc** para voltar sem mudar de seção. A altura ajustável vale apenas para o popup.

Tema e idioma ficam no cabeçalho e atendem toda a extensão. Limpeza, Sincronização e VPN têm submenus fixos. O conteúdo interno continua rolável sem barras visíveis. Arraste a alça inferior para ajustar a altura do popup. A seção selecionada é preservada. A VPN também guarda sua página e rolagem.

A [biblioteca de componentes](ui-components.md) centraliza estrutura, botões, campos, grupos de ações, cartões, avisos e espaçamento. Popup, sincronização, VPN, editor da nova guia e aba de reserva consomem essa base por seus adaptadores. A sincronização usa Vue 3 e controles HTML nativos. A Nova guia usa React. Detalhes da migração e das dependências em [docs/sync-migration.md](sync-migration.md).

### Mapa de favoritos

Na **Nova guia**, abra o editor e selecione **Adicionar widget → Mapa de favoritos**. Posicione a estrela pelos ajustes de exibição do widget e passe o mouse sobre ela ou clique para abrir a árvore. Use as setas para percorrer os nós, **Enter** para ativar e **R** para voltar à raiz.

O mapa abre com os filhos diretos da pasta atual. Os títulos ficam completos em uma linha. Passe o ponteiro sobre um item para destacá-lo em primeiro plano, com o fundo escurecido. Passe sobre pastas sucessivas para seguir a prévia até o link desejado. Clique numa pasta para entrar nela. Para voltar, use a trilha, **Backspace** para subir um nível ou **R** para voltar à raiz. A câmera acompanha o deslocamento do mouse, inclusive sobre a pesquisa e o cabeçalho. Ao retornar à página, a câmera se alinha ao cursor em relação à raiz atual. Arrastar o fundo ou rolar com a roda do mouse ou o trackpad ajusta essa referência. Quando o sistema pede movimento reduzido, o mapa abre e fecha sem transição, a câmera se desloca sem suavização e o fundo não acompanha o cursor.

Use **Mover para…** ou pressione **M** sobre um favorito editável. Busque o destino pelo caminho, selecione com as setas e confirme com **Enter**. Em pastas de ordem manual, você pode escolher a posição de inserção. Em ordem alfabética, o mapa posiciona o item. **Esc** cancela a operação. **Home** e **End** levam ao primeiro e ao último item do nível.

Clique com o botão do meio em uma pasta para abrir em segundo plano apenas os links que estão diretamente nela. Acima de 5 desses links, o mapa pede confirmação antes de abrir as guias.

Na busca do mapa, selecione um favorito ou uma página do histórico com **↑** e **↓**. Pressione **Tab** para trazer o endereço ao campo de pesquisa. Edite a URL e pressione **Enter** para abri-la apenas dessa vez. **Esc** recupera o texto e a seleção da busca. O endereço original do favorito permanece intacto. Apague todo o endereço temporário para começar uma busca vazia. Você pode digitar um domínio como `rockstar.com` diretamente na busca ou durante a edição e pressionar **Enter** para abrir o site por HTTPS.

Com o cursor no fim da pesquisa, pressione **→** para pesquisar só no Google. Para voltar à busca do mapa, pressione **Home** e **←**. Enquanto edita uma URL temporária, as setas movem o cursor normalmente.

Na busca do mapa, os favoritos já abertos pelo mapa aparecem por número de aberturas, seguidos pelos demais favoritos, pastas e páginas do histórico. Entre os 100 resultados mais recentes que o navegador retorna, o mapa mostra primeiro as páginas mais visitadas. Em caso de empate, a visita mais recente tem prioridade. A opção de pesquisar no Google aparece por último, depois do histórico.

Em cada link, **Editar** atualiza o nome e o endereço nos favoritos do navegador. Para usar **Abrir em guia privada**, permita a execução da Super Extensão no modo privado nas configurações do navegador. O módulo de sincronização da Super Extensão leva essa preferência e a regra de ordenação das pastas incluídas no perfil do Google Drive ou Git.

Ao fechar o mapa, a capa do Spotify desaparece com o desfoque e a opacidade configurados. Ao reabrir na mesma guia durante a reprodução, o mapa reaproveita a capa já carregada.

A engrenagem do mapa permite ajustar o desfoque e a opacidade do fundo e ocultar os widgets da Nova guia enquanto o mapa estiver aberto.

#### Biblioteca do GitHub

No canto inferior direito do mapa, abra **GitHub → Adicionar**. Cole a URL ou digite `usuário/repositório`. O nome de exibição é opcional. Para um repositório privado, use um token de leitura do GitHub restrito ao repositório desejado e a **Contents**. Clique em **Adicionar** para incluir o repositório na biblioteca. As edições posteriores do nome são salvas automaticamente. A troca do token exige verificação. A extensão verifica o acesso ao abrir o projeto. **Abrir uma vez** permite consultar o conteúdo sem guardar o token.

Use a estrela para fixar um projeto no topo ou filtre por **Favoritos**. O menu de três pontos permite editar o nome, substituir ou esquecer a credencial e remover o cadastro da biblioteca. Remover um cadastro mantém os arquivos no GitHub. **Retomar leitura** usa o último capítulo registrado.

O token salvo é criptografado com AES-GCM, com uma chave de 256 bits não exportável no IndexedDB da extensão. Cada registro está vinculado ao endereço do repositório. A chave permite abrir os repositórios sem digitar outra senha. Quem tiver acesso ao perfil desbloqueado do navegador também poderá usá-los. Para invalidar o token, revogue-o no GitHub.

O perfil de sincronização com senha leva os cadastros, os tokens dos repositórios, o progresso e os capítulos favoritos na seção criptografada do arquivo. Cada dispositivo protege os tokens recebidos com sua própria chave local. Atualize todas as instalações antes de sincronizar a biblioteca.

Clique em **Abrir repositório** para navegar na branch padrão pelo próprio mapa. A raiz passa a ser o repositório e os ramos mostram as pastas com arquivos Markdown. Pressione **F** para buscar no repositório ou abra um capítulo pelo nó do arquivo. Os favoritos do navegador permanecem intactos.

Para consultar uma nota de rodapé sem sair do trecho, passe o ponteiro sobre a referência ou use **Tab** para colocar o foco nela.

Em **Aa → Rolagem do mouse**, escolha **Linha** (padrão) ou **Parágrafo**. Cada passo da roda avança ou recua suavemente. A preferência fica salva no dispositivo. O rodapé conta as palavras e os caracteres do texto renderizado com os espaços normalizados. O percentual acompanha a posição no capítulo. A previsão de término usa o ritmo da rolagem e desconsidera pausas acima de 30 segundos, saltos grandes e períodos em outra guia.

Em **Aa**, a largura proporcional acompanha o tamanho da fonte. A largura manual anterior continua disponível. O foco em três linhas é opcional. Use **Detalhes** para alternar o rodapé e **Esc** para sair da leitura imersiva. A posição é retomada pelo trecho mesmo se a largura mudar.

O leitor usa a aparência do mapa por padrão. Use **Aa** para ajustar o tema, o tamanho da fonte, as entrelinhas e a largura do texto. A estrela marca capítulos favoritos. **Esc** volta ao mapa do repositório. Clique em **GitHub** para acessar a lista, continuar lendo ou trocar de repositório. A seta no mesmo canto restaura a árvore do navegador.

O dispositivo guarda as preferências, os caminhos dos favoritos e a posição de leitura, inclusive para repositórios privados. Somente consultas sem token entram no histórico de repositórios e no cache offline. Para ler sem conexão, abra antes os capítulos públicos desejados. Imagens externas podem exigir conexão.

#### Mini-player do Spotify

O mini-player fica no canto superior esquerdo da raiz do Mapa de favoritos. Mostra capa, faixa, artista e progresso e permite pausar, retomar e mudar de faixa no dispositivo Spotify ativo.

Na engrenagem do mapa, marque **Mostrar mini-player do Spotify na raiz**. Crie ou abra um app no [Spotify Dashboard](https://developer.spotify.com/dashboard), cadastre a **URI de redirecionamento** exibida no mapa, informe o **Client ID** e clique em **Conectar Spotify**. Os controles exigem Spotify Premium e uma conta autorizada no app. O login usa PKCE. A sessão fica neste navegador. O perfil criptografado pode levar o Client ID e as opções visuais do Spotify. **Desconectar Spotify** remove a autorização local.

Clique na capa para abri-la no centro com a maior resolução fornecida pelo Spotify. Nas configurações do mapa, **Usar a capa do álbum como fundo do mapa** faz a arte ocupar a tela com o mesmo zoom e movimento do fundo normal, que volta suavemente ao pausar. A capa também aparece e some suavemente ao abrir ou fechar o mapa e ao ligar ou desligar a opção. Nas trocas de álbum, a nova capa entra sobre a anterior após carregar.

As consultas são feitas enquanto o mapa estiver aberto e a guia estiver visível. A lista de reprodução é consultada na raiz quando o cartão está ativo e em qualquer pasta quando o fundo por álbum está ativo. A reprodução continua no dispositivo Spotify ao fechar o mapa.

### Sincronização de configurações

Atualize a extensão nos dois dispositivos e abra uma Nova guia em cada um para migrar a leitura. Em **Sincronização → Perfis**, abra as opções do perfil de favoritos ou abas que você já usa. Se o perfil ainda estiver sem senha, configure a **Senha das configurações** em **Dados do perfil**. Use a mesma senha nos dois navegadores e sincronize primeiro no computador com as preferências desejadas.

O perfil conserva o arquivo, o destino e os agendamentos existentes. As configurações ficam em uma seção criptografada dentro do arquivo de favoritos ou abas. O perfil separado de configurações continua disponível para quem já usa `settings.json`. Ao migrar para um perfil combinado, pause o agendamento do perfil separado.

As preferências e as chaves cadastradas são incluídas automaticamente, exceto o ID e o segredo OAuth do Google Drive, que podem ser transferidos por backup criptografado de um perfil do Drive. Alterações remotas de limpeza e VPN exigem autorização em cada dispositivo. Consulte [o conteúdo sincronizado, os limites e a restauração](sync-settings.md).

### ID fixo

Desde a versão 2.2.37, a chave pública em `manifest.json` mantém o ID da extensão ao mudar a pasta de instalação. Na primeira migração, cadastre no Google Cloud a URI exibida em **Conexões** e autorize o Drive novamente. Para o Spotify, confira a URI no mapa e atualize o Spotify Dashboard antes de reconectar.

- Google Drive no Chromium — `https://bejianggboeiagdnagiaanhngmapnbdh.chromiumapp.org/`
- Spotify no Chromium — `https://bejianggboeiagdnagiaanhngmapnbdh.chromiumapp.org/spotify`

### Sincronização de favoritos e abas

Em **Sincronização → Novo perfil**, escolha o serviço e a pasta. A interface oferece somente **Google Drive e Git**, com favoritos, abas ou configurações conforme o perfil, agendamento, sincronização manual, backup de perfis e ações direcionais avançadas. Ações que substituem dados exigem atenção ao sentido escolhido.

Para Google Drive, configure ID e segredo do cliente OAuth próprios em **Conexões**, usando o endereço de redirecionamento exibido. Configure repositório, branch e credenciais do Git no próprio perfil.

Para criptografar o arquivo antes do envio, preencha **Senha de criptografia** no perfil Google Drive ou **Senha do arquivo sincronizado** no perfil Git. Use a mesma senha em cada dispositivo que sincroniza esse arquivo. Conserve uma cópia segura da senha. Revisões e commits anteriores podem conservar dados enviados em texto claro.

Se o Drive pedir outra autorização, use **Entrar novamente** no aviso do perfil e escolha a mesma conta do Google. Se o erro persistir, confira as credenciais em **Conexões**.

Na **1.7.36**, os demais serviços foram desativados no cadastro, na importação e na execução manual/automática. Perfis antigos permanecem disponíveis para exportação ou remoção. Suas credenciais e seus dados não são apagados. Um backup que contenha serviços desativados é recusado por inteiro antes de criar perfis.

Desde a 1.6.3, os perfis de favoritos do Google Drive usam `sync/engine` no botão **Sincronizar** e no agendamento existente. O núcleo faz leitura, reconciliação de três versões, escrita condicional, criptografia compatível, backup e aplicação local com checkpoints. Conflitos incompatíveis e exclusões grandes são interrompidos. As ações avançadas permitem escolher o sentido. O painel de comparação foi removido. Perfis com a raiz geral preservam as pastas permanentes e sincronizam seu conteúdo.

Os perfis existentes de favoritos em Google Drive ou Git são aproveitados, incluindo cache e mapeamentos quando consistentes. O motor da Super Extensão também processa abas. Cadastro, OAuth interativo e agendamento ficam em `sync/engine`. Pastas sobrepostas entre perfis são recusadas por enquanto. Os backups ficam no armazenamento local. Ainda não há tela de restauração.

Veja [a interface e a compatibilidade](sync-interface.md) e [o escopo do novo motor](sync-engine.md). O JSON padrão omite credenciais. Para transferir senhas, escolha a exportação criptografada e defina uma senha exclusiva para o arquivo. Guarde os arquivos em local privado. O backup de perfis não inclui favoritos ou histórico. Desde a 2.2.38, a opção criptografada inclui o caminho da pasta. A importação pede que você escolha a pasta se o caminho estiver ausente ou duplicado. Confira o destino antes de sincronizar.

### VPN

Abra **VPN** e entre na conta pela página oficial Proton. O proxy atende este navegador. A disponibilidade dos servidores e a autorização continuam sob controle do serviço e do plano da conta.

Servidores ficam agrupados por país, inicialmente recolhidos, com bandeiras locais, filtros, pesquisa e carregamento em lotes. Os controles locais aparecem antes da busca de servidores terminar. Conta e plano também podem consultar a rede. Em **Recursos → Tunelamento dividido**, escolha excluir sites ou incluir somente os sites listados, com subdomínios opcionais.

Se o servidor escolhido manualmente ficar indisponível, selecione outro. No modo mais rápido, a extensão pode escolher outro servidor após confirmar a indisponibilidade.

Em **VPN → Recursos**, importe domínios de uma pasta de favoritos. Confira a prévia e o modo selecionado antes de importar. A lista é aplicada automaticamente e os domínios repetidos são ignorados. No modo de exclusão, os sites da lista navegam fora do túnel quando a divisão está ativa.

O controle **Bloquear também sites que não usam VPN quando ela cair**, em Recursos, permite manter os sites fora da VPN acessíveis durante falhas. Começa ligado. Desligado, respeita o modo de inclusão/exclusão e subdomínios. A alteração é salva e aplicada automaticamente. Sites que exigem VPN continuam bloqueados até a confirmação da conexão.

Em caso de bloqueio, a página local permite consultar o estado, tentar reconectar ou confirmar a liberação sem VPN. Depois da reconexão, **Voltar à página** fica disponível para navegações GET interceptadas. A extensão não reenvia pagamentos nem formulários.

O indicador no ícone acompanha a aba ativa.

- **Verde com visto** — conexão confirmada e endereço da aba roteado para a VPN.
- **Azul com traço** — conexão confirmada e endereço fora do túnel.
- **Vermelho** — VPN interrompida ou bloqueio de segurança acionado. Abra o painel antes de continuar.
- **Ícone original** — sem conexão confirmada e sem bloqueio sinalizado.

O sinal fica no canto superior direito, preservando o badge de limpeza pausada. Ele é reaplicado após navegação/recarregamento e ativação da aba, mesmo quando a cor continua igual. Perda de controle do proxy restaura o ícone normal. Ele representa o roteamento configurado, sem medir tráfego ou verificar externamente o IP. Páginas internas não usam o túnel. Veja [uso e integração](proton-vpn.md) e [interface, indicador e limites](vpn-interface.md).

Para investigar uma falha da VPN, abra `chrome://extensions`, localize a Super Extensão e inspecione o **service worker**. Na aba Console, reproduza a tentativa e execute `getVpnDiagnostics()`. Os últimos 50 eventos registram somente horário, etapa, resultado e código conhecido, sem credenciais ou dados da conta. Falhas novas também aparecem como avisos `[Super VPN]`. Esse histórico é temporário e reinicia com o worker. `getLogs()` é o registro legado, dependente de debug, e pode estar vazio.

**A revisão encontrou e corrigiu riscos, mas não certificou ausência de vazamentos.** A [auditoria da 1.7.13](auditoria-vpn.md) registrou limitações do ambiente naquela rodada. Depois houve [medições parciais com conta real](vpn-validacao-pc.md) e [testes em perfis temporários](validacao.md). Permanecem limites na detecção assíncrona e no encerramento de sockets. Para exigir um kill switch de rede no sistema, use VPN/firewall do sistema operacional.

Veja a [arquitetura da VPN](vpn-engine.md) e o [histórico de alterações](historico.md#evolução-da-vpn).

### Nova guia

Abra o editor pela engrenagem ou com a tecla **S**. Use **Esc** para fechar. O botão **Super Extensão** abre os controles da extensão. A importação substitui a configuração do painel. Selecione novamente as imagens locais após importar.

Preferências usam `tabliss/config` em `storage.sync`. Imagens e cache usam IndexedDB. O perfil de configurações pode incluir as fotos locais do fundo ativo. Unsplash/GIPHY permitem configurar a chave nas opções do fundo, salva apenas neste dispositivo. Sem chave, exibem a orientação correspondente. [Carregamento de imagens e configuração](newtab-images.md). Provedores online dependem dos serviços e de suas cotas. O envio de erros do Tabliss ao Sentry foi desativado. Veja [as modificações](../newtab/MODIFICATIONS.md).

O widget de IP consulta `ipwho.is` quando adicionado ao painel. O valor pode ficar em cache pelo intervalo configurado e não confirma o roteamento da VPN. Consulte o [inventário dos widgets](newtab-engine.md) e o [histórico da Nova guia](historico.md#evolução-da-nova-guia).

### Limpeza, Autoplay e Abas

Desde a **1.7.57**, a limpeza registra o resultado por tipo de dado e mantém até 20 relatórios locais por sete dias. Uma execução interrompida preserva os tipos confirmados e marca a chamada sem resposta como não confirmada. O comprovante da sessão automática é salvo junto do resultado e fica separado do histórico exibido. Em **Geral**, abra **Histórico de limpeza** para consultar os resultados por tipo de dado. Falhas recentes aparecem diretamente no painel.

**Limpar agora** mostra o escopo antes da execução. Se o plano mudar, abra a prévia novamente.

Por padrão, apenas o histórico é selecionado para limpeza. A limpeza é tentada ao fechar a última janela. Se interrompida, há recuperação na próxima abertura. O resultado só é registrado após as APIs terminarem com sucesso. **Limpar agora** funciona mesmo com a automação pausada.

Ao fechar a última janela, inclusive com **Alt+F4**, a extensão tenta abrir uma janela temporária minimizada para aguardar a limpeza. Ela se fecha ao término da tentativa ou se perder a conexão com a extensão. Por precaução, a janela se fecha após quatro minutos. Se o navegador já estiver encerrando o processo, pode recusar a criação da janela.

Em **Geral → Histórico de navegação**, escolha o período. No modo **Preservar a lista**, com sites cadastrados, a limpeza mantém os últimos 7, 14 ou 28 dias apenas nesses sites e apaga todas as visitas nos demais. **De qualquer data** preserva todo o histórico dos sites da lista. Sem sites cadastrados nesse modo, o período vale para todo o histórico. No modo **Limpar somente a lista**, uma página com visitas recentes mantém também as antigas.

As abas **Histórico**, **Cookies**, **Cache** e **Armazenamento local** oferecem **Excluir da limpeza** (preservar a lista) e **Incluir na limpeza** (limpar somente a lista). No modo de exclusão, **Limpar lista de exclusão** remove todos os sites dessa lista após confirmação, sem limpar dados dos sites naquele momento. Cada tipo mantém duas listas independentes, salvas automaticamente. Uma inclusão vazia não apaga dados daquele tipo. Em Favoritos, escolha o tipo e o modo de destino antes de importar, sem alterar os favoritos. Cookies abrangem o domínio registrável inteiro. Histórico de navegação, cache e localStorage usam o endereço informado em HTTP/HTTPS, com entradas separadas para outros subdomínios e portas. Histórico de downloads e formulários continuam globais. [Funcionamento e validação](limpeza-por-site.md). **Última limpeza** e **Limpar agora** aparecem somente em **Geral**. Arquivos baixados, senhas salvas e histórico da Conta Google não são apagados.

Autoplay inicia com padrão **Bloquear**, com regras por domínio/subdomínio. Interação real libera mídia naquele quadro até a próxima navegação. Permitir na extensão continua sujeito às restrições nativas do navegador. Páginas internas e protegidas não aceitam os scripts.

A proteção da última aba mantém uma reserva criada pela extensão e preserva abas fixadas pelo usuário. Para encerrar e iniciar a limpeza, feche a janela pelo **X** ou saia do navegador. Não há garantia de a limpeza terminar antes do encerramento do processo.

## Permissões e dados

| Permissão | Uso |
| --- | --- |
| `browsingData` | Limpeza selecionada |
| `storage`, `alarms`, `notifications` | Preferências, agendamentos, recuperação e avisos |
| `sidePanel` | Exibir a extensão ao lado do site e mantê-la aberta ao trocar de aba |
| `background` | Permite que o navegador continue em segundo plano após fechar a última janela para realizar a limpeza |
| `favicon` | Ícones dos sites no Mapa de favoritos pela API interna do navegador |
| `declarativeNetRequest` | Regras de bloqueio durante a proteção e a recuperação da VPN |
| `tabs`, `tabGroups`, `bookmarks` | Abas, site atual, indicador VPN, sincronização e importação manual de domínios |
| `history` | Consultar o histórico local na busca do mapa de favoritos e limpar visitas por site ou período |
| `unlimitedStorage`, `identity` | Cache e autenticação OAuth |
| `proxy`, `privacy`, `idle` | VPN, proteção WebRTC e recuperação da conexão |
| `scripting`, `webRequest`, `webRequestAuthProvider` e acesso HTTP/HTTPS | Integração da VPN, autenticação do proxy e scripts de controle de mídia |

Limpeza, autoplay e proteção de abas são locais. Sincronização, VPN e widgets online usam os serviços configurados. Os módulos preservam os espaços de armazenamento `superSync:`, `superVpn:` e `tabliss/config`, separados das preferências locais de limpeza/abas/autoplay. O Google Drive usa o token de acesso em memória e armazena o token de renovação no perfil local. Os backups, checkpoints e logs de erro omitem esses tokens.

O worker restringe as áreas de armazenamento local, sincronizada, de sessão e de políticas administradas aos contextos confiáveis da extensão. O script do Autoplay recebe somente a decisão de bloqueio para o quadro atual. O leitor do GitHub mantém até 96 entradas públicas de até 2 MiB cada. Requisições com token não consultam nem alimentam esse cache.

No Git, use a URL HTTPS final do repositório. Mesmo com redirecionamentos habilitados, a extensão não segue desvios em envios de dados, requisições com autorização ou conexões configuradas para usar credenciais do navegador.
