# Configurações entre dispositivos · 2.1.30

## Usar o arquivo que já existe

1. Atualize a extensão nos dois dispositivos. Abra uma Nova guia em cada um para migrar os dados anteriores do leitor Markdown.
2. Abra **Sincronização → Perfis → Configurar** no perfil de favoritos ou abas que você usa. A partir da versão 2.1.20, o perfil inclui automaticamente todas as configurações portáveis quando tem uma senha de criptografia válida. Se o perfil antigo ainda estiver sem senha, preencha **Senha das configurações** em **Dados do perfil**. Uma senha de arquivo de 12 a 256 caracteres também pode proteger as configurações.
3. Configure a mesma senha no outro navegador. Clique em **Sincronizar** primeiro no dispositivo de origem. Para receber alterações nas preferências de limpeza ou VPN, use **Autorizar neste dispositivo** nas opções do perfil de destino.
4. Use a sincronização normal para combinar alterações compatíveis. **Enviar uma vez** e **Receber uma vez** aplicam o sentido escolhido aos favoritos ou abas e às configurações. Confira a direção antes de confirmar.

O destino e os agendamentos são preservados. As configurações circulam em uma seção criptografada do XBEL ou HTML. Se também quiser proteger todo o arquivo de favoritos ou abas, configure a senha do arquivo em **Acesso ao serviço**.

## Conteúdo sincronizado

| Dados | Conteúdo |
| --- | --- |
| Aparência, módulos e controles | Tema, idioma, altura do popup, escolha entre popup e painel lateral, pastas acompanhadas pela limpeza e inclusão de subpastas, estado de limpeza, autoplay, abas, Nova guia e VPN, regras por site e preferências de limpeza e abas |
| Nova guia e imagens | Fundo, layout, widgets, CSS personalizado, notas, tarefas, links e localização do clima. As galerias ativas e inativas aceitam até 256 fotos por galeria e aproximadamente 6 MiB somados. Formatos PNG, JPEG, GIF, BMP, WebP e AVIF |
| Mapa e leitor | Preferências do mapa e do leitor, ícones e cores de pastas, contagem de aberturas, biblioteca de repositórios, tokens cadastrados, progresso, capítulos favoritos e repositórios recentes |
| Chaves e clientes | Client ID do Spotify e chaves cadastradas do Giphy e Unsplash |
| Spotify e VPN | Preferências do player e do fundo de álbum, conexão automática da VPN, Secure Core, notificações, última localização, servidores recentes, reconexão e regras de túnel dividido |
| Abas e perfis | Em perfis de abas, fixação, aba ativa, cor e recolhimento de grupos. Nos perfis de sincronização, destino, nome, agendamento, opções e credenciais de acesso ao Git |

A sincronização automática exclui o ID e o segredo OAuth do Google Drive. Para transferir o par, use o [backup manual criptografado](sync-interface.md) com um perfil do Drive selecionado. A sincronização ignora esses campos de arquivos antigos e os remove na próxima gravação normal do arquivo. Versões anteriores do arquivo podem conservar os valores. Atualize todos os dispositivos antes de sincronizar. Em **Conexões → Procurar credenciais anteriores**, é possível restaurar apenas o par do Google de um backup local anterior à mudança. A restauração geral de configurações preserva o par atual.

As sessões do Drive, Spotify e VPN, as senhas dos arquivos sincronizados, as chaves de criptografia do dispositivo e o interruptor do módulo **Sincronização** pertencem a cada instalação. O widget Links mantém os endereços que carregam credenciais no navegador de origem e sincroniza os outros endereços. Confirmar alterações de limpeza ou VPN permite que o perfil aplique essas preferências neste navegador. Mudanças de módulos podem recarregar a extensão.

Os tokens recebidos pela biblioteca do GitHub são protegidos pela chave própria de cada navegador. Remover um cadastro sincronizado também remove seu token nos dispositivos que recebem a exclusão. As cópias locais de recuperação protegem as chaves transferidas com criptografia no dispositivo. O histórico do Git pode conservar versões anteriores do arquivo remoto.

## Perfis separados

A opção **Novo perfil → Configurações da extensão** cria um documento JSON independente. Se já usa esse tipo de perfil e decidir migrar para o arquivo de favoritos, sincronize primeiro as preferências desejadas e pause os agendamentos do perfil anterior. O arquivo existente permanece disponível no destino.

Os perfis com o mesmo destino e a mesma origem de dados recebem as opções automaticamente. Perfis novos chegam em **Sincronização → Backup → Perfis recebidos**. Importe o perfil para conferir a pasta, informar a senha e entrar no serviço conforme necessário. O agendamento começa quando você o habilita no novo dispositivo.

A gravação automática das opções do perfil ocorre no navegador. O envio segue as opções de sincronização por alteração, inicialização e intervalo. Mudanças próximas são agrupadas por cerca de 2,5 segundos. Perfis manuais podem ser executados pelo próprio cartão. A opção de apenas notificar verifica as diferenças sem aplicá-las nas verificações automáticas.

## Conflitos e recuperação

O documento de configurações é criptografado com AES-GCM. A senha do perfil deriva a chave com PBKDF2. Os dados podem incluir notas, tarefas, fotos e chaves privadas de acesso a serviços. Use um destino privado e guarde a senha com segurança.

A sincronização compara a última versão compartilhada, os dados locais e o arquivo remoto. Listas de sites e capítulos favoritos combinam alterações independentes. Listas ordenadas são comparadas como uma unidade. Alterações incompatíveis no mesmo campo interrompem a operação.

O histórico local mantém até cinco cópias anteriores. Nas opções do perfil, escolha **Ver histórico local → Restaurar**. A restauração pausa os agendamentos e aplica a cópia ao navegador atual. O **Backup** de perfis transfere o cadastro das conexões.

## Verificação

Execute `npm test`, `npm run test:audit`, `npm run check:integrity` e `npm run check:ui` depois de compilar. O teste de integração Git usa workers compilados com APIs do navegador simuladas, IndexedDB em memória e um repositório temporário servido por HTTP local. Os testes verificam a transferência de preferências e chaves, a proteção dos checkpoints e a preservação das sessões locais.
