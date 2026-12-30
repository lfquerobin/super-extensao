# Interface de sincronização

## Componentização e Vue 3

As telas usam os componentes `Ui*` do catálogo comum para campos nativos, cartões, avisos, ações, formulários e navegação. Os controles validados e compostos passam pelos adaptadores `Sync*` em `sync/source/components/ui/engine.js`. Na 1.7.38, esses adaptadores usam Vue 3 e elementos HTML nativos, com valores/eventos explícitos, regras de validade nativa, slots e referências. Vue 2, Vuetify e Vuex foram removidos das dependências utilizadas pela extensão. A aparência da biblioteca fica em `ui/vue.css`; o layout das telas permanece em `sync/source/interface.css`.

O registro ocorre em `sync/source/index.js`. Para mudar um controle comum, altere o adaptador ou o catálogo, em vez de replicar a implementação em cada provedor. Na 1.7.39, perfis e conexões adotam gravação automática; backup, autorização e motores mantêm suas fronteiras existentes. [Catálogo, fontes e compilação](ui-components.md).

A aplicação em `sync/source` utiliza o motor em `sync/engine` para todos os perfis de Git e Google Drive. O controle de abertura, autorização e atualização do perfil usa os mesmos IDs e os mesmos campos dos dados anteriores.

## Telas

- **Perfis:** estado vazio, busca por nome/serviço/pasta, status, última sincronização, opções e sincronização manual. Enviar/receber uma única vez ficam em ações avançadas, com confirmação do sentido da operação. Cancelamento, autorização, execução forçada e logs continuam disponíveis conforme o estado do perfil.
- **Novo perfil:** seleção de serviço em cartões e assistente para nome, conexão, pasta e comportamento. Oferece somente Google Drive e Git, mantendo a seleção de favoritos ou abas do motor atual.
- **Backup:** importação e exportação de perfis. O JSON padrão omite credenciais. A opção protegida transfere senhas. Perfis existentes são selecionados ao abrir a tela.
- **Conexões:** configuração OAuth própria para Google Drive. As credenciais e o repositório Git ficam no perfil.

Tema e idioma acompanham as preferências compartilhadas. As telas internas não abrem outras abas. O login dos provedores continua usando o fluxo externo autorizado pelo respectivo serviço.

## Backup de perfis na 2.2.38

Confira a seleção antes de exportar. O JSON padrão contém uma lista de configurações. Por exemplo, `[{"type":"git","url":"https://example.org/pessoal.git","branch":"main"},{"type":"google-drive","bookmark_file":"favoritos.xbel","localRoot":"tabs"}]` é um arquivo válido. Mesmo sem senhas, nomes e caminhos podem identificar pessoas ou projetos. Evite escrever segredos nesses campos.

A lista permitida em `sync/source/backups.cjs` inclui nome, estratégia, intervalo, preferências de agendamento e comportamento e o indicador de abas. Git inclui endereço HTTP(S), branch, arquivo e formato. Drive e Dropbox incluem arquivo e formato. WebDAV acrescenta endereço e S3 também região e bucket. Nextcloud, Karakeep e Linkwarden conservam endereço e pasta remota. Endereços perdem usuário, senha, consulta e fragmento. Dados aninhados, cabeçalhos, chaves privadas, tokens de sessão e renovação, histórico, favoritos e IDs de pastas locais ficam fora. Os perfis originais permanecem intactos.

Para levar usuário e senha de acesso Git (inclusive um token pessoal cadastrado como senha) e senhas de criptografia Git/Drive, marque a opção protegida a cada download. Escolha uma senha exclusiva de 12 a 256 caracteres, com pelo menos 12 após aparar as extremidades. A extensão usa a senha exata em UTF-8, sem persistir ou registrar. Não há recuperação dessa senha nem fallback para texto claro.

O objeto JSON protegido exige exatamente `format` igual a `super-sync`, `version` 1, `iterations` 600000 e três campos Base64 canônicos. Web Crypto deriva uma chave de 256 bits por PBKDF2-HMAC-SHA-256 com `salt` de 16 bytes. AES-GCM usa `iv` de 12 bytes e produz `ciphertext` com a etiqueta de 128 bits no fim. Salt e IV são aleatórios e independentes por arquivo. O conteúdo autenticado é uma lista em JSON UTF-8 ou, quando houver um perfil do Drive selecionado e o par completo em **Conexões**, um objeto com a lista em `profiles` e o par `googleClientId` e `googleClientSecret` em `google`.

Na importação, a extensão valida os perfis antes de restaurar o par compartilhado. Se houver credenciais locais diferentes, cancelar a substituição cancela a importação inteira. O JSON comum e backups antigos sem o par preservam as credenciais locais. Para importar o novo formato com o par, use a versão 2.2.36 ou posterior.

Importe apenas arquivos confiáveis. O leitor aceita listas antigas com senhas, descarta campos fora da política e verifica todo o lote antes da primeira criação. O limite de 1 MiB antes da leitura acomoda 100 perfis de 4 KiB cada, inclusive com Base64, e limita memória e processamento. Até 100 perfis por vez limitam as gravações sequenciais. Cada perfil aceita até 100 propriedades, textos portáveis de até 4096 unidades UTF-16, ID antigo de até 256 e intervalo de 1 a 525600 minutos. Esses limites acomodam endereços longos e superam a faixa do seletor de 5 a 1440 minutos. Divida lotes maiores pela seleção.

Somente o backup criptografado guarda o caminho de cada pasta em `folderPath`, uma lista de nomes exatos a partir da raiz. A lista vazia identifica **Todos os favoritos**. A importação busca uma única correspondência do caminho completo. Se o caminho for ambíguo na origem ou no destino, estiver ausente (inclusive em backups criptografados antigos) ou não existir neste navegador, escolha a pasta manualmente. Cancelar qualquer escolha interrompe o lote antes de gravar perfis ou credenciais. O JSON comum ignora caminhos e IDs locais.

Os novos perfis chegam sem agendamento. Abra cada perfil pelo botão de configuração, confira a pasta local para favoritos, autorize novamente o Drive e preencha as credenciais ausentes. Confira o destino e a estratégia antes de reativar a sincronização. Em falha parcial, a contagem indica os primeiros perfis criados na ordem do arquivo. Use **Tentar novamente** na mesma tela para continuar a partir do primeiro pendente. Se faltar apenas atualizar a lista, a tentativa repete só a leitura. A posição é mantida em memória até sair da tela. Selecionar um arquivo em uma nova sessão inicia outra importação.

## Compatibilidade e origem

Na 1.7.36, `sync/providers.cjs` define Google Drive e Git como os únicos provedores disponíveis. O worker bloqueia sincronização, verificação e agendamento dos demais; ao carregar/desbloquear, desativa seus gatilhos preservando configuração, credenciais e armazenamento. Perfis antigos aparecem desativados, permitem backup e remoção confirmada, mas não edição, autorização ou sincronização. Backups com qualquer serviço removido são recusados por inteiro antes de criar perfis. O campo OAuth Dropbox antigo é preservado no armazenamento, sem exibi-lo. Perfis históricos são lidos como dados. A leitura independe de adaptadores dos serviços removidos.

As chaves `superSync:`, os IDs de perfil, os formatos de importação/exportação, alarmes e mensagens `super-sync` foram mantidos. Atualizar a interface não exige migração nem recriação de perfis. A edição grava automaticamente alterações válidas, sem confirmação por Salvar. A fila serializa as gravações, mantém o último valor e aguarda a conclusão antes de navegar. Falhas mantêm o campo preenchido com opção de nova tentativa. Selecionar uma pasta já aplica seu ID; fechar o diálogo não desfaz a seleção. A senha de criptografia é um campo mascarado com gravação automática, inclusive ao limpá-lo. As telas de perfis e credenciais só montam após consultar o bloqueio do motor.

Os campos de Git e Drive compartilham a tela de opções. Os controles comuns estão em `components/profileControls.js`. O catálogo bilíngue em `catalog.cjs` e as mensagens de produto em `messages.js` atendem inglês e português brasileiro. O login valida origem, caminho e estado da resposta e troca o código de uso único com PKCE S256. O token de acesso permanece na memória durante a consulta do nome do usuário.

A integração UI e worker usa `store/actions.js`, `bridge.js` e `engine/controller.cjs`. Os créditos e termos históricos de componentes adaptados do Floccus permanecem em `sync/LICENSE.txt` e `sync/MODIFICATIONS.md`. A tela de cadastro separa os campos compartilhados das credenciais específicas de cada provedor e descarta os segredos ao trocar de serviço. Os cartões calculam o estado do perfil a partir dos registros persistidos, permitem cancelar uma sincronização em curso e solicitam confirmação para aplicar um sentido único. Os dois componentes foram reimplementados para a API atual.

## Compilar

Na raiz, com Node.js 20 ou superior:

```sh
npm ci
npm run setup:sync
npm run setup:vpn
npm run build:sync
npm test
```

`setup:vpn` instala as dependências já utilizadas pelo compilador compartilhado de estilos dos painéis. Não é necessário recompilar a VPN.

`build:sync` gera `sync/js/options.js`, `sync/js/options.css` e os recursos de fonte, copia `sync/source/interface.css` para `sync/theme.css` e recompila `popup-panels.css`. O worker é recompilado separadamente por `npm run build:sync-engine`, a partir de `sync/engine/background-entry.js`. Os arquivos compilados ficam no repositório; instalar a extensão descompactada não exige Node.js.

Para alterar as telas, edite `sync/source`. A configuração em `scripts/sync-webpack.cjs` rejeita a entrada de arquivos do diretório vendor no grafo. O comando `setup:sync` usa o lockfile do próprio pacote.

## Validação

A suíte Node inclui testes DOM do bundle de produção com JSDOM e APIs Chromium simuladas: navegação, idioma, Google Drive/Git, configuração OAuth isolada, leitura de perfis existentes, gravação automática, edição rápida, falhas/nova tentativa e navegação durante gravação, seleção na exportação, confirmação de sincronização direcional, criação Git e recusa de cadastro/importação de serviços removidos, e bloqueio das telas quando o motor está protegido.

Na 1.7.38, o Edge com perfil temporário validou a extensão completa, árvore de pastas, cancelamento/Escape, foco, assistente e temas claro/escuro. Testes DOM do bundle exercitam também senha Git, criptografia, navegação por hash, arquivo de backup/importação e autorização Google com respostas sintéticas de permissão, PKCE, token e identidade. Autenticação e sincronização com contas reais continuam pendentes nesta rodada. [Evidências e limites](validacao.md).

## Núcleo próprio Google Drive (1.6.0)

O botão **Sincronizar**, as ações direcionais e o agendamento usam o núcleo próprio nos perfis atendidos, sem um painel de diagnóstico adicional. O worker é gerado por `npm run build:sync-engine`; a interface continua em `npm run build:sync`. Após alterar o núcleo, execute os dois comandos e os testes. Reconciliação, backup, recuperação, criptografia e limitações estão em [sync-engine.md](sync-engine.md).

Tema e foco usam a [base compartilhada](ui-components.md), revisada em 1.6.3. Confira o [registro de validação](validacao.md) para distinguir testes DOM, relatos do usuário e cenários ainda pendentes.

A 1.7.36 também desativa a contagem de visitas herdada dos serviços removidos, limpa seus estados transitórios pendentes e remove a permissão opcional `history`, não usada por Google Drive/Git. A limpeza do histórico continua pela API `browsingData`.
