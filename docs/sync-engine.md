# Motor próprio de sincronização de favoritos

Os perfis de favoritos do **Google Drive** e, desde a 1.9.7, do **Git** executam o núcleo de `sync/engine` ao usar **Sincronizar**, as ações direcionais ou o agendamento já configurado. O painel de comparação introduzido em 1.5.19 foi removido. As funções de comparação sem escrita permanecem apenas como diagnóstico interno/testes.

Os perfis de **abas** e **favoritos** do Git e do Drive usam a mesma fila e o mesmo diário. Somente esses dois provedores são executáveis. Perfis de serviços retirados ficam desativados e disponíveis para backup ou remoção. O worker e a interface usam apenas a árvore de dependências do pacote de sincronização e a raiz do projeto.

## Migração dos perfis e das abas

O módulo lê diretamente `superSync:accounts` em objeto ou JSON, inclusive registros duplamente serializados. As gravações combinam o estado mais recente com os campos alterados sob o Web Lock da origem da extensão. Os valores de `bookmarks[id].cache` e `bookmarks[id].mappings` alimentam o primeiro plano. O desbloqueio verifica o hash e decifra todos os perfis antes da única gravação que também remove o bloqueio. O literal FLOCCUS é o salt histórico de verificação.

Cada janela corresponde a uma pasta, cada grupo a uma subpasta e cada aba a um item. As chaves locais continuam no formato window-ID, group-ID e ID da aba. O navegador controla os títulos das páginas. Para URL inalterada, o motor mantém o título confirmado e evita recarregar a página. A ordem dentro da janela e dos grupos segue os índices das abas. A ordem das janelas fica no mapeamento, pois o Chromium não oferece ordenação global de janelas.

Na primeira sincronização de uma sessão, o motor compara o identificador em `chrome.storage.session` com o último confirmado no perfil. Janelas e grupos são associados pela quantidade de URLs em comum, incluindo repetições. Dentro de cada contêiner, cada ocorrência de uma URL usa no máximo uma correspondência anterior. Em caso de empate, prevalece a ordem de leitura. Grupos sem nome usam o título vazio.

No modo bidirecional, a ausência de itens durante a restauração não conta como exclusão. Itens que ainda existem no servidor podem ser reabertos localmente. O modo de substituição explícita mantém a direção escolhida. O identificador é confirmado junto com o diário após a verificação local. Uma consulta de alterações não consome a restauração.

A leitura omite janelas privadas e a aba de reserva. Com a opção de ignorar abas fixadas, conserva a última versão sincronizada da aba e não escreve nela. Para criar grupos e janelas, usa uma aba temporária identificada por um marcador aleatório registrado no plano antes de abrir a aba. Uma alteração divergente interrompe a execução para evitar aplicar o restante do plano ao destino errado. Alterações compostas interrompidas no meio de chamadas do Chromium e retomada de uma continuação antiga em IndexedDB ainda exigem validação. Os dados antigos não são apagados no carregamento.


## Fluxo

1. Consultar o perfil salvo, a pasta local e o arquivo remoto.
2. Adquirir um bloqueio remoto temporário com condição de revisão; respeitar os bloqueios ainda ativos de outro dispositivo.
3. Aproveitar o cache/mapeamentos legados na primeira execução, quando consistentes com a pasta. Sem base anterior, mesclar os itens sem inferir exclusões.
4. Reconciliar base confirmada, árvore local e árvore remota, mantendo IDs e ocorrências duplicadas.
5. Persistir o backup e o plano antes de modificar o conteúdo.
6. Gravar o Drive condicionalmente e verificar os bytes retornados.
7. Aplicar operações locais individualmente, registrando o passo pendente antes da API e verificando o resultado antes do próximo checkpoint.
8. Conferir os dois lados, confirmar a nova base e liberar o bloqueio remoto.

Fechar o popup não cancela a execução: ela fica no worker. Se ele for interrompido, o diário permite reconhecer uma gravação remota já concluída e operações locais já aplicadas. Uma criação cujo retorno não foi persistido é identificada pelo resultado exato esperado, sem criar outra cópia. Se os favoritos mudarem fora de uma operação local pendente, a mesclagem padrão recalcula o plano a partir do último checkpoint local confirmado. Antes do envio, descarta apenas o plano não aplicado; após um envio confirmado, preserva o mapeamento e usa o checkpoint como base para manter tanto as edições locais quanto as alterações remotas ainda não baixadas. Isso também recupera diários antigos presos em `SyncLocalTreeChanged`. Operações locais pendentes ambíguas, alterações remotas incompatíveis e conflitos de mesclagem continuam interrompendo a recuperação em vez de sobrescrever dados.

## Conflitos, direção e exclusões

Alterações em campos distintos do mesmo item são mescladas. Edição concorrente do mesmo campo, exclusão contra edição, conflito de ordem e ciclos de pastas interrompem o plano antes de sua aplicação. A interface mostra o erro no perfil; o usuário pode ajustar os itens ou escolher **Enviar uma vez / Receber uma vez** nas ações avançadas.

Essas ações direcionais usam o mesmo núcleo. A proteção de exclusão permanece ativa conforme `failsafe`: bloqueia exclusão de todos os itens e exclusões acima de `max(5 itens, 20% da árvore)`. Execução forçada não ignora essa proteção nem um bloqueio remoto ativo.

Pastas sobrepostas entre perfis são recusadas por enquanto, para impedir motores ou perfis diferentes de escreverem na mesma árvore sem um modelo comum de propriedade.

## Preferências do Mapa de favoritos

Perfis de favoritos do Google Drive e Git sincronizam **Abrir em guia privada** por item e o **modo de ordenação** por pasta. As preferências acompanham os IDs da sincronização, inclusive ao renomear ou mover um item. Edições simultâneas em preferências diferentes são mescladas e mudanças incompatíveis na mesma preferência geram conflito. As opções gerais de aparência, ponteiro, abertura automática e Spotify ficam no perfil local.

Essas preferências ficam no mesmo arquivo dos favoritos, em metadados próprios da Super Extensão, cobertos pela criptografia opcional do arquivo. Um cliente externo que regrave o arquivo pode descartar os metadados. Cada navegador continua controlando a permissão de abrir guias privadas.

## Formato e concorrência no Git

O perfil existente determina repositório, branch, caminho e formato do arquivo. O núcleo lê XBEL ou HTML e usa os IDs e mapeamentos que conseguir validar. As credenciais do Git autenticam o acesso ao repositório. O formato do arquivo é o escolhido no perfil.

Com **Senha do arquivo sincronizado**, o Git recebe o mesmo envelope AES-GCM usado no Drive, envolvendo o XBEL ou HTML inteiro. A primeira sincronização com a senha converte um arquivo existente em texto claro mesmo quando nenhum item mudou. Atualize todos os dispositivos antes de ativar a opção e configure a mesma senha em cada perfil. Uma senha ausente ou incorreta interrompe a sincronização do arquivo criptografado. Commits anteriores continuam no histórico do repositório.

Cada publicação usa como pai o commit lido para montar o plano. O transporte confere a revisão anunciada pelo servidor no push, e o servidor rejeita a atualização se a branch mudar durante o envio. O núcleo refaz o plano até duas vezes após uma rejeição por mudança da branch. Edições incompatíveis no mesmo item aparecem como conflito no perfil.

O diário registra o identificador do commit antes do push. Se a resposta sumir, a próxima execução reconhece o conteúdo exato ou comprova que o commit consta do histórico lido. Se houver mudanças posteriores e nenhum passo local em dúvida, o diário permite recalcular a partir do último checkpoint. Quando a confirmação não for possível com o histórico disponível e o conteúdo já tiver mudado, o perfil sinaliza conflito de recuperação e conserva os dados e os backups. A leitura para **Verificar alterações** também funciona em branch ainda inexistente.

Os perfis de favoritos com pastas locais sobrepostas seguem a mesma restrição do núcleo do Google Drive. O transporte usa isomorphic-git sobre HTTP, com objetos de árvore em memória. Ele altera apenas o caminho configurado. O leitor de HTML Netscape usa eventos do htmlparser2, valida a estrutura e preserva IDs e o marcador highestId. [Mudanças da origem](atualizacoes-origens.md).

## Formato e concorrência no Drive

O leitor preserva nomes, URLs, IDs, metadados `desc`/`info` e atributos XBEL. O cabeçalho DTD padrão produzido pelo Floccus é tratado como texto inerte e removido antes do parsing: nenhuma DTD é carregada. Declarações de entidades e DTDs não reconhecidas são recusadas.

A criptografia existente é preservada: PBKDF2/SHA-256, 250 mil iterações, AES-GCM com IV de 16 bytes, leitura do envelope JSON `salt`/`ciphertext` e do formato base64 anterior com nome do arquivo como salt. Uma senha incorreta interrompe a operação.

A leitura utiliza a API Drive v3. Escrita e bloqueios usam a revisão `etag` do recurso v2 com `If-Match`; a ausência/rejeição da condição não autoriza gravação incondicional. Novos arquivos recebem um ID pré-gerado persistido no plano, evitando criar outro arquivo após uma resposta perdida. Após gravar, o conteúdo é lido novamente e conferido. Arquivos homônimos não são escolhidos nem excluídos automaticamente.

Referências de protocolo: [files.update v2](https://developers.google.com/drive/api/reference/rest/v2/files/update), [files.patch v2](https://developers.google.com/drive/api/reference/rest/v2/files/patch), [files.generateIds v3](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/generateIds) e [criação de arquivos](https://developers.google.com/workspace/drive/api/guides/create-file). O comportamento efetivo com uma conta real continua pendente de validação.

O bloqueio remoto é renovado durante checkpoints longos. A liberação também é tentada após cancelamento; se a rede impedir a limpeza, o bloqueio expira após 15 minutos. O motor nunca libera deliberadamente o bloqueio de outro proprietário.

## Persistência e recuperação

Cada perfil atendido usa `chrome.storage.local["superSync:engine[<id>]"]`:

- `tree`, `mapping`, `highestId`, `fileId`: base confirmada e identidade dos itens.
- `journal`: plano, direção, payload remoto e operação local pendente.
- `migrationBackup`: primeiro snapshot local/remoto desse escopo.
- `backups`: os dois snapshots anteriores mais recentes.
- `history`: até 30 registros resumidos de sucesso, sem credenciais.
- `leaseOwner`: identificador do bloqueio remoto, sem tokens.

Os backups e checkpoints contêm favoritos e ficam no armazenamento local da extensão; o conteúdo remoto mantém a criptografia quando ela já estava habilitada. Eles não são anexados à exportação de perfis. Ainda não existe uma tela de restauração desses backups. Excluir o perfil remove esse estado; **redefinir o cache** descarta o plano/base e mantém os backups, permitindo uma nova mesclagem conservadora. Evite redefinir o cache como primeira resposta a um conflito sem conferir os dados.

O worker retoma diários não cancelados após sua reinicialização. Cancelamento explícito marca a operação pausada. As operações existentes de cadastro e OAuth permanecem; perfis Google Drive e Git existentes usam o núcleo próprio pelo fluxo habitual.

Mudar pasta, arquivo ou autorização altera o escopo e impede aplicar uma recuperação antiga ao perfil novo. Quando não há operação pendente, o novo escopo inicia com mesclagem conservadora. Bloquear os perfis interrompe novas mutações nos checkpoints.

### Arquivos protegidos e endereços recusados

Depois de confirmar uma sincronização criptografada de favoritos ou abas, o motor registra essa condição no estado local do perfil. Se o arquivo remoto reaparecer em texto claro ou a senha for removida, a sincronização para. Restaure a versão criptografada e confira a senha. Para perfis anteriores, o motor também consulta a cópia remota mais recente do mesmo escopo quando disponível. Um novo perfil sem histórico ainda permite converter o arquivo inicial em texto claro. Redefinir o estado local remove essa referência.

Na retomada, o motor verifica a senha do documento pendente antes de substituir o plano. Se o navegador recusar explicitamente o endereço de um favorito e a árvore permanecer intacta, o motor pausa o diário e evita repetir a gravação enquanto o documento remoto for idêntico. Corrija o endereço na origem e execute a sincronização novamente. Para abas, o motor identifica antes do envio as páginas que não pode abrir. Uma página interna que já estava aberta pode continuar na mesma aba.

O leitor XBEL recusa conteúdo desconhecido dentro de favoritos e marcação aninhada nos títulos para evitar perda silenciosa durante a gravação. Os diagnósticos da sincronização usam códigos de erro conhecidos e etapas cadastradas. A inicialização da interface não registra a exceção bruta.

## Código e compilação

| Arquivo | Responsabilidade |
| --- | --- |
| `tree.cjs` | XBEL e snapshots |
| `model.cjs` | Identidade, reconciliação, ordem e proteção de exclusões |
| `google-drive.cjs` | OAuth em memória, leitura, escrita condicional e bloqueios |
| `crypto.cjs` | Envelope criptográfico compatível e identificação do escopo |
| `local.cjs` | Operações de favoritos e recuperação por checkpoint |
| `runner.cjs` | Planejamento, backup, execução e confirmação |
| `background-entry.js` | Fila de execução, status e cancelamento |
| `profiles.cjs`, `controller.cjs`, `schedule.cjs` | Persistência, eventos, mensagens, alarmes e retentativas |
| `authorize.cjs` | Autorização Google com PKCE S256 e verificação do retorno |
| `git.js`, `html.cjs` | Git HTTP, leitura e escrita Netscape |
| `tabs.cjs` | Janelas, grupos, abas protegidas e operações locais |

Na raiz:

```sh
npm ci
npm run setup:sync
npm run setup:vpn
npm run build:sync-engine
npm run build:sync
npm test
```

`build:sync-engine` recompila `sync/js/background-script.js`; `build:sync` recompila a interface e os estilos. A instalação descompactada usa os arquivos já gerados, sem Node.js.

## Validação e limites

A suíte cobre envio/recebimento, edições concorrentes, movimentação, ordem, exclusões, identidade na migração, arquivos novos, criptografia compatível, dois dispositivos simulados e falhas antes/depois dos checkpoints de armazenamento. O transporte de produção é exercitado contra respostas HTTP simuladas, incluindo precondição rejeitada e limpeza do bloqueio após cancelamento.

Ainda faltam testes com uma conta Google real, interrupção real do worker, volume elevado, restauração por interface, validação do Git em dois perfis de navegador e migração de sessões de abas em dispositivos reais. A raiz geral do navegador é suportada: as pastas permanentes são identificadas pelos papéis nativos e mantidas na posição original, com títulos canônicos compatíveis com o motor anterior. Apenas seu conteúdo é modificado. Itens comuns soltos na raiz do arquivo remoto são acomodados em Outros favoritos; a mudança é persistida no XBEL. Pastas permanentes ausentes no remoto são mantidas localmente, e tentativas de aninhá-las são recusadas antes de escrever conteúdo. Favoritos gerenciados por política continuam recusados; para esses casos selecione uma pasta modificável. Os limites de 20 MB, 100 mil nós e profundidade limitada permanecem. A aplicação local privilegia checkpoints por operação; o desempenho de importações grandes precisa ser medido.

[Validação pendente](validacao.md) · [Roteiro](../PROXIMOS-PASSOS.md)

### Diagnóstico de comunicação

`SyncGoogleNetworkFailed` indica falha antes de uma resposta HTTP válida. `SyncGoogleRequestFailed` mantém o status HTTP de uma resposta recusada. Ambos registram a etapa segura da operação, sem IDs de arquivos, nomes de favoritos, URLs ou credenciais no novo diagnóstico. O fetch padrão é vinculado ao contexto global do worker. Esses testes usam respostas simuladas; a causa exata do erro relatado sem etapa/HTTP não pode ser determinada apenas pelo log antigo.

Os arquivos de diagnóstico são exportados pela interface com nome `super-extensao-sincronizacao-<versão>-<data>-completo.log` ou `-anonimizado.log`. A opção completa conserva os dados existentes do histórico; a anonimizada aplica a anonimização do logger antes de exportar.
