# Configurações entre dispositivos · 2.1.9

## Usar o arquivo que já existe

1. Atualize a extensão para a versão 2.1.8 ou posterior em todos os dispositivos antes de sincronizar. Versões antigas ou outros editores podem descartar os metadados ao regravar o arquivo. Abra uma Nova guia em cada dispositivo para migrar os dados anteriores do leitor Markdown.
2. No dispositivo de origem, abra as opções do perfil de favoritos ou abas em **Sincronização**. Na seção da pasta, ative **Sincronizar configurações neste arquivo**. Em um novo perfil, a mesma opção aparece junto à seleção do destino.
3. Mantenha o arquivo atual. Em perfis existentes do Drive com senha de criptografia válida, a extensão pode reutilizá-la. Se surgir um campo de senha adicional, escolha uma senha de 12 a 256 caracteres para as configurações. Use a mesma senha nos demais dispositivos. O token Git continua exclusivo para acessar o repositório.
4. Escolha as categorias, confira a gravação automática e clique em **Sincronizar**. No outro dispositivo, ative a opção no perfil correspondente e sincronize. Autorize a importação de mudanças de limpeza e VPN apenas onde forem apropriadas.
5. A sincronização normal combina alterações compatíveis. **Enviar uma vez** e **Receber uma vez** também substituem os favoritos ou abas na direção escolhida. Confira o sentido da transferência antes de confirmar.

O perfil conserva o destino, o formato, a pasta e o agendamento. O motor insere uma seção criptografada no final do XBEL ou HTML, junto aos metadados de ordenação e abertura privada. Favoritos ou abas e configurações usam a mesma gravação remota. Desativar essa opção mantém intacta a seção que já foi enviada. O histórico de configurações restaura somente as preferências selecionadas e pausa os agendamentos do perfil inteiro.

## Biblioteca do GitHub

Atualize todos os dispositivos para a versão 2.1.9 ou posterior antes de sincronizar os cadastros. O nome e o endereço dos projetos privados fazem parte da categoria de leitura. Para mantê-los locais, desmarque essa categoria. O acesso autenticado exige cadastrar o token em cada dispositivo. Esquecer a credencial remove apenas o token local. A remoção de um cadastro sincronizado também remove a credencial local correspondente quando a exclusão chega a outro dispositivo. Uma restauração recupera o cadastro, mas exige informar novamente a credencial removida.

## Perfis separados

A opção **Novo perfil → Configurações da extensão** continua disponível para manter um arquivo JSON independente. Se já usava um perfil separado, sincronize primeiro os valores desejados e pause os agendamentos dele antes de ativar as mesmas categorias no arquivo de favoritos. A extensão não apaga nem importa automaticamente um arquivo `settings.json` anterior.

A gravação automática das opções do perfil é local. O envio de configurações segue as opções de sincronização por alteração, inicialização e intervalo. Mudanças próximas são agrupadas por cerca de 2,5 segundos. **Sincronizar todos** agenda os perfis com alguma opção automática habilitada. Um perfil manual pode ser executado pelo próprio cartão. A opção de apenas notificar verifica as diferenças sem aplicá-las nas verificações automáticas.

## Categorias

| Categoria | Conteúdo |
| --- | --- |
| Aparência e idioma | Tema, altura do popup e idioma compartilhado |
| Módulos | Limpeza, autoplay, abas e Nova guia. A ativação da sincronização e da VPN continua local |
| Limpeza | Ativação, tipos de dados, notificações, modos e listas de sites |
| Autoplay | Regra global e decisões por site |
| Abas | Proteção da última aba, escopo e organização da Nova guia |
| Nova guia | Fundo, disposição e opções compatíveis dos widgets, incluindo notas, tarefas, links e localização do clima |
| Mapa | Velocidade, abertura automática, desfoque, opacidade e visibilidade dos widgets |
| Spotify | Exibição do player e fundo de álbum |
| Leitor | Tema, dimensões, espaçamento, rolagem e foco |
| Repositórios, progresso e capítulos favoritos | Identificadores, nomes, favoritos e indicação de acesso restrito, capítulo atual, posições e caminhos privados. O token e a chave ficam no dispositivo |
| VPN, opcional | Preferências de conexão automática, Secure Core, notificações, recentes, reconexão e regras de túnel dividido |
| Imagens, opcional | Galeria do fundo local ativo, até 256 imagens e 3 MiB somados antes da codificação. PNG, JPEG, GIF, BMP, WebP e AVIF preservam os metadados originais |

Ao sincronizar imagens, inclua a Nova guia ou selecione o fundo de fotos locais nos dois navegadores. Reabra as guias depois da transferência. Alterações de módulos ou das preferências da VPN podem recarregar a extensão. Confira a conexão da VPN após a mudança.

Tokens, sessões, chaves dos provedores, Client ID do Spotify, histórico de repositórios, caches, pausas, relatórios e diagnósticos ficam fora do documento. CSS personalizado e estilos vinculados a IDs locais de pastas permanecem no dispositivo. A ordenação das pastas e a abertura privada acompanham o perfil de favoritos. O idioma e o painel continuam usando também o armazenamento sincronizado nativo do navegador.

## Conflitos e recuperação

O arquivo reúne as categorias em um documento versionado com criptografia AES-GCM e chave derivada por PBKDF2. O perfil mantém a senha localmente. Os dados que o usuário inclui em notas, tarefas, links e fotos podem ser sensíveis. Use um destino privado. Desmarcar uma categoria preserva o conteúdo remoto já enviado. O histórico do Git também pode conservar versões anteriores.

A comparação usa a última versão compartilhada, os dados locais e o arquivo remoto. Listas de sites e estrelas combinam alterações independentes. Listas ordenadas são comparadas como uma unidade. Quando os dois dispositivos alteram o mesmo campo de formas incompatíveis, a operação para. Confira os lados antes de usar **Enviar uma vez** ou **Receber uma vez**, pois a direção escolhida vale para todas as categorias selecionadas.

O histórico local guarda até cinco cópias anteriores com dados das categorias selecionadas. Nas opções do perfil, escolha **Ver histórico local → Restaurar**. A restauração pausa os agendamentos desse perfil e altera apenas o dispositivo atual. Verifique o resultado e sincronize manualmente antes de reativá-los. Remover o perfil apaga seu histórico local. O backup de perfis serve para transferir o cadastro das conexões e tem finalidade distinta.

## Verificação

Execute `npm test`, `npm run test:audit`, `npm run check:integrity` e `npm run check:ui` depois de compilar. O teste em `tests/sync-git-http.test.cjs` usa dois workers compilados em contextos JavaScript isolados com APIs do navegador simuladas, IndexedDB em memória e um repositório Git temporário servido por HTTP local. Os testes em `tests/settings-devices.test.cjs` simulam os provedores para validar interrupções, credenciais, conflitos, consentimento e recuperação.
