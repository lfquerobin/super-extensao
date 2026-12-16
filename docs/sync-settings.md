# Configurações entre dispositivos · 2.1.7

## Primeira sincronização

1. Depois de atualizar, abra uma Nova guia em cada instalação para migrar os dados anteriores do leitor Markdown. Evite abrir o mesmo capítulo em dois computadores durante a migração.
2. No dispositivo de origem, crie um perfil em **Sincronização → Novo perfil → Google Drive ou Git → Configurações da extensão**. Escolha um arquivo exclusivo com extensão `.json`. No Git, confira também o repositório e a branch.
3. Use uma senha de criptografia de 12 a 256 caracteres. Guarde-a em local seguro. No Git, o token de acesso ao repositório e a senha de criptografia têm funções diferentes.
4. Confira a seleção de categorias. Clique em **Sincronizar**. Repita o cadastro no outro dispositivo com o mesmo destino e senha. Autorize a importação de alterações de limpeza e VPN apenas em dispositivos onde elas sejam apropriadas.
5. A sincronização normal combina preferências compatíveis. Para substituir valores locais pelos do primeiro dispositivo, escolha **Receber uma vez** nas ações avançadas. Confira o sentido da transferência e as categorias antes de confirmar.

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
| Leitura | Capítulo atual, posições e favoritos, inclusive caminhos privados |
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
