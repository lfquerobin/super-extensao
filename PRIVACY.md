# Privacidade na Super Extensão

> [!IMPORTANT]
> Ao fechar a última janela, a instalação padrão tenta apagar o histórico de navegação. Se quiser mantê-lo, desative **Limpeza** em **Módulos** antes de fechar a janela.

A extensão usa recursos do navegador para ler e alterar favoritos, abas e dados de navegação, substituir a nova guia e controlar o proxy. Também pode executar scripts em páginas HTTP e HTTPS. Consulte a [lista de permissões por recurso](https://github.com/lfquerobin/super-extensao/blob/main/docs/guia.md#permissões-e-dados).

Em **Módulos**, deixe ativos os recursos que usa. Desligar um módulo preserva suas configurações e dados. As permissões fixas do manifesto continuam concedidas e a página de nova guia continua sob controle da extensão. O acesso a janelas anônimas depende de autorização separada no navegador.

## Dados no navegador

| Recurso | Dados e finalidade |
| --- | --- |
| Limpeza | As listas de sites, categorias e pausas controlam o que apagar. A extensão guarda até 20 relatórios locais por sete dias, além do estado de recuperação de tarefas interrompidas. Com a [verificação automática](docs/limpeza-por-site.md#verificação-ao-fechar-a-última-janela) da limpeza profunda de sites, a fila local guarda identificadores derivados das origens por até sete dias. O relatório registra contagens, sem endereços, nomes de bancos ou arquivos. |
| Autoplay e Abas | As regras por site, a identificação de abas e o estado das janelas orientam o controle de mídia e a proteção da última aba. |
| Nova guia | A busca do mapa consulta o histórico local sem copiar os resultados para o armazenamento da extensão. O navegador guarda a disposição do painel, as opções de widgets, notas, tarefas, links e preferências do mapa. Imagens locais e caches usam IndexedDB. |
| Sincronização | Os perfis guardam destinos, opções, credenciais e, conforme a configuração, senhas de criptografia. Cópias de recuperação e registros de operações podem incluir favoritos e endereços de abas. |
| VPN | A extensão mantém a sessão Proton, credenciais temporárias do proxy, preferências de conexão e regras por site no perfil local. |
| Leitor do GitHub | A biblioteca guarda repositórios, nomes, caminhos, favoritos e progresso, inclusive de projetos privados. Consultas autenticadas ficam fora do cache de leitura offline. |

O idioma e as preferências da Nova guia usam também o armazenamento sincronizado do navegador. A sincronização nativa do navegador pode transferir esses dados entre instalações, independentemente dos perfis do módulo **Sincronização**.

O worker restringe o acesso às áreas local, sincronizada, de sessão e de políticas administradas aos contextos confiáveis da extensão. Os scripts executados em sites recebem apenas as respostas das funções que utilizam. Essa restrição não isola páginas internas entre si nem protege o perfil de quem tem acesso ao computador desbloqueado.

Os comandos de sincronização e de VPN são aceitos nas telas de configuração correspondentes. A página de bloqueio da VPN pode consultar a proteção, tentar a reconexão ou desconectar. O login usa as origens `https://account.proton.me` e `https://account.protonvpn.com`.

## Quando há conexões externas

Cada serviço recebe as requisições do recurso correspondente e pode ver o endereço IP de saída e outros dados da conexão.

- **Google Drive ou Git.** Os perfis enviam e recebem os arquivos de favoritos, abas e configurações conforme os agendamentos ou comandos escolhidos. O arquivo pode incluir títulos, URLs, pastas e grupos. O Google Drive usa a autorização da conta Google. O Git usa o repositório e as credenciais configurados no perfil.
- **Proton VPN.** O login acontece na página da Proton. A extensão recebe a sessão, consulta a conta e os servidores e encaminha o tráfego selecionado pelo proxy do navegador. O tunelamento dividido pode deixar sites fora da VPN. O indicador mostra a regra aplicada à aba, sem medir o IP de saída. [Funcionamento e limites da VPN](https://github.com/lfquerobin/super-extensao/blob/main/docs/guia.md#vpn).
- **GitHub e Spotify.** O leitor consulta a API do GitHub para obter o repositório e os capítulos. O widget de atividade envia o nome de usuário a `api.bloggify.net` para montar o calendário. O mini-player autorizado consulta o Spotify e envia comandos de reprodução. A sessão e o Client ID do Spotify ficam no dispositivo.
- **Imagens e widgets.** Unsplash e GIPHY recebem as consultas dos fundos escolhidos. As chaves desses serviços ficam no dispositivo. O clima consulta o Open-Meteo com a localidade ou as coordenadas. O widget de IP consulta `ipwho.is`. Placar, citações e relógio literário podem consultar `nba.rickyg.io`, `quotes.rest` e `raw.githubusercontent.com`. Imagens remotas podem fazer outras requisições aos servidores que as hospedam.
- **Pesquisa.** Uma busca enviada pelo painel vai para o mecanismo configurado. A pesquisa externa do Mapa de favoritos usa o Google.

## O que pode acompanhar uma sincronização

A [sincronização de configurações](https://github.com/lfquerobin/super-extensao/blob/main/docs/sync-settings.md) usa uma seção criptografada com senha. Confira a proteção do restante do arquivo de favoritos ou abas separadamente. Use um destino privado e limite as permissões de acesso.

O documento criptografado inclui as preferências portáveis, as galerias de fotos, o progresso de leitura, os recentes da VPN e do leitor e os cadastros de perfis e repositórios. Também inclui os tokens cadastrados na biblioteca, as credenciais de acesso a destinos Git, o Client ID do Spotify e as chaves dos provedores de imagens. Cada dispositivo mantém suas próprias sessões de login e chaves de cofre. As fotos podem conter metadados originais.

A partir da versão 2.2.14, o ID e o segredo OAuth do Google Drive ficam no navegador e são usados para a autorização com o Google. A sincronização ignora esses campos em arquivos antigos e os remove na próxima gravação das configurações no destino. Atualize todos os dispositivos. Você pode recuperar o par em **Conexões** usando backups locais. Desde a versão 2.2.36, o backup manual criptografado também inclui o par completo quando você seleciona um perfil do Drive. A importação pede confirmação antes de substituir credenciais diferentes. Tokens de acesso e renovação do Google ficam fora do backup. Desde a versão 2.2.38, o backup criptografado também inclui os nomes das pastas que formam o caminho selecionado em cada perfil de favoritos. O JSON comum omite esse caminho.

Desmarcar uma categoria preserva o conteúdo que já foi enviado. Cópias antigas podem persistir no histórico do Git, em backups ou no serviço remoto. Para remover essas cópias, revise o destino e seu histórico separadamente.

## Como controlar o acesso

1. Antes de limpar dados, confira **Limpeza → Geral** e a prévia de **Limpar agora**. A limpeza manual continua disponível com a automação pausada. Histórico, cookies, cache e armazenamento local têm listas independentes. Ao preservar sites por um período, todas as visitas fora da lista são apagadas, e as visitas antigas também são apagadas nos sites da lista.
2. Para interromper transferências, confira os agendamentos e desative **Sincronização**. Para encerrar uma sessão de serviço, use a opção de sair ou desconectar. Se uma credencial foi exposta, revogue-a no provedor.
3. Na biblioteca do GitHub, escolha **Abrir uma vez** para consultar sem salvar o token. O token salvo usa AES-GCM com chave local não exportável. Quem usa o perfil desbloqueado pode acessar os repositórios autorizados. Esquecer o token local mantém válida a autorização no GitHub.
4. Guarde as exportações de perfis em local privado. O JSON padrão omite credenciais. A exportação criptografada pode incluí-las.
5. No Git, prefira a URL HTTPS final do repositório. A opção de redirecionamento vale apenas para consultas GET sem corpo, cabeçalho de autorização ou credenciais do navegador. Se o servidor exigir um redirecionamento para autenticar ou enviar dados, atualize a URL do perfil.

Para comunicar uma possível exposição, siga a [política de segurança](https://github.com/lfquerobin/super-extensao/blob/main/SECURITY.md).
