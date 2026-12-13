# Motor de sincronização após a 1.9.46

A compilação do worker e da interface independe da árvore do Floccus. O motor lê os registros anteriores, mantém serviços aposentados desativados e executa abas e favoritos no mesmo núcleo. Reconstrução e limitações constam em [motor](../docs/sync-engine.md), [interface](../docs/sync-interface.md) e [origens](../docs/sync-migration.md).

A base histórica foi Floccus 5.13.0, de seus respectivos autores, sob MPL-2.0. O commit de origem, a licença e as mudanças históricas permanecem documentados abaixo e em LICENSE.txt. O repositório anterior à migração preserva os arquivos e avisos originais no commit 31867d1. O formato Netscape anterior creditava hold-baby/bookmark-file-parser (2019, MIT). O novo parser foi implementado com htmlparser2. O catálogo, cadastro, comandos, transporte e agendamento desta versão são próprios. O assistente, os cartões e os formulários de provedor foram reimplementados com os componentes Vue compartilhados. A licença MPL-2.0 e o histórico de autoria da integração continuam disponíveis.

As seções seguintes registram versões passadas. Use as instruções atuais dos documentos acima para compilar.

# Sincronização Git — Super Extensão 1.7.61

O adaptador Git legado recebeu as gravações condicionais e a retomada de falhas transitórias do [Floccus #2439](https://github.com/floccusaddon/floccus/pull/2439). O motor confirma o envio do plano principal antes da aplicação local e mantém a revisão confirmada para retomar após uma interrupção. A sincronização usa um bloqueio temporário quando disponível e mantém compatibilidade com os clientes que usam tags de bloqueio. Os favoritos ignorados por endereço incompatível são exibidos como uma contagem no perfil, sem gravar os endereços no aviso. No adaptador legado, endereços internos lidos do Edge usam o formato compartilhado com o Chrome.

# Estado atual — Super Extensão 1.6.8

As telas agora usam o catálogo comum por `Ui*` e os adaptadores validados `Sync*`. A aparência Vuetify está em `ui/vue.css`, e a fronteira dos controles em `sync/source/components/ui/engine.js`. Essa mudança preserva o motor, modelos, validação, eventos e fluxos existentes. [Componentes e compilação](../docs/ui-components.md).

A interface ativa continua em `sync/source`. Perfis Google Drive de favoritos passam a executar o núcleo próprio em `sync/engine`; os demais provedores e perfis de abas mantêm o motor legado. O painel de comparação foi removido. Cadastro, OAuth interativo, formato dos perfis e agendamento permanecem na camada de compatibilidade.

O núcleo e seu worker são compilados por `npm run build:sync-engine`; a interface por `npm run build:sync`. Os componentes derivados do Floccus e seus avisos MPL-2.0 permanecem preservados.

Documentação: [interface](../docs/sync-interface.md), [novo núcleo](../docs/sync-engine.md), [roteiro](../PROXIMOS-PASSOS.md) e [validação](../docs/validacao.md). Licença MPL-2.0, fontes e avisos dos componentes derivados permanecem preservados. As instruções antigas abaixo são históricas; a interface atual é reconstruída por `npm run build:sync`, na raiz, após os comandos de preparo documentados.

## Histórico da interface própria

### Interface própria — Super Extensão 1.5.9

A interface ativa agora é compilada de `sync/source`, com navegação Perfis/Novo perfil/Backup/Conexões, cartões de perfil, busca, assistente com seleção visual de serviços e formulários adaptados ao tema compartilhado. Mantém componentes e fluxos derivados do Floccus sob MPL-2.0, com fonte original e avisos preservados. Motor, conectores, armazenamento e worker permanecem nesta etapa.

Reconstrução atual: `npm ci`, `npm run setup:sync`, `npm run setup:vpn`, `npm run build:sync` e `npm test`, na raiz. Os bundles da interface não devem mais ser substituídos pela compilação das telas antigas. Veja `docs/sync-interface.md` para arquitetura, compatibilidade e limites da validação.

## Histórico da integração

### Integração de sincronização — Super Extensão 1.4.0

Base: Floccus 5.13.0, commit 05decdc731415cab2614bf8cf240833b815e7e30.
Fonte: https://github.com/floccusaddon/floccus
Licença: MPL-2.0; autores e demais avisos preservados no código-fonte e nos arquivos .LICENSE.txt dos bundles.

Alterações: interface e marca próprias, temas compartilhados, catálogos somente EN e PT-BR completos, isolamento de armazenamento/alarmes/mensagens, remoção de doações e navegações automáticas do original, preservação do ícone principal, configuração OAuth própria, tratamento de erros na comunicação e adaptação dos caminhos de recursos.

Para recompilar: em vendor/floccus-source, execute npm ci --ignore-scripts e npx webpack --config webpack.super.cjs. Copie dist-super/js para sync/js e super-theme.css para sync/theme.css na raiz da extensão. Não copie node_modules para a extensão distribuída. O HTML é sync/html/options.html. As credenciais JSON da origem foram substituídas por modelos vazios; configure OAuth pela interface, sem incluí-las no repositório.

Versão 1.4.1: largura e bordas compartilhadas entre cabeçalho, conexão, cartões, assistente e opções; controles superiores agrupados; campos contidos e layout responsivo.

Versão 1.4.3: incorporação do aplicativo na seção Sincronização. sync/embedded.js identifica o contexto incorporado e mantém as rotas internas no mesmo quadro; o tema adapta cabeçalho, navegação, formulários e espaçamento para a largura do popup. A página independente continua disponível e as chaves de armazenamento existentes foram mantidas.

Na versão 1.5.6, o aplicativo monta suas rotas no elemento da seção Sincronização do popup. A compilação gera `options.css` ao lado do JavaScript. Depois de copiar os arquivos para `sync/js`, execute `npm run build:panels` na raiz para atualizar os estilos da interface integrada.

## 1.6.1 — Sincronização da raiz

Removida a restrição que impedia perfis do Google Drive com a raiz geral do navegador. O motor preserva as pastas permanentes e sincroniza seu conteúdo, reutilizando os mapeamentos e o cache do motor anterior. Os títulos das pastas especiais são normalizados para compatibilidade entre idiomas, sem renomeá-las no navegador. Testes cobrem migração, idempotência, download, organização do remoto e proteção das pastas nativas.

## 1.6.2 — Requisições Google e arquivo de diagnóstico

A implementação padrão de fetch permanece vinculada ao contexto global do worker. Falhas de transporte agora têm código próprio e identificam a etapa (autenticação, listagem, leitura, metadados, bloqueio ou escrita), com status HTTP quando disponível. Os logs incluem somente categorias fixas da exceção, sem URL, corpo, mensagem bruta ou credenciais. A exportação usa `super-extensao-sincronizacao-<versão>-<data>-completo.log` ou `-anonimizado.log`, cabeçalho próprio e a versão instalada da extensão; a anonimização existente foi preservada.

## 1.6.3 — Manutenção da interface compartilhada

O adaptador de tema usa `SuperPreferences.bindTheme` e mantém a integração com o Vuetify. A base compartilhada centraliza o foco interno, evita o contorno duplicado em buscas compostas e permite quebra de textos longos nos controles comuns. A matriz DOM de tema/idioma mantém rascunhos e configurações. A documentação distingue o relato de sincronização bem-sucedida na 1.6.2 dos cenários reais ainda não verificados.

## Provedores disponíveis — 1.7.36

A aplicação oferece apenas Google Drive e Git. A política compartilhada `sync/providers.cjs` valida cadastro, importação integral e edição; o worker impede sincronização/verificação/agendamento dos demais provedores e desativa seus gatilhos no carregamento/desbloqueio. Perfis antigos são preservados para backup e remoção confirmada, sem os formulários de configuração dos serviços desativados. As fontes e os adaptadores históricos continuam presentes para leitura/exportação e atribuição. Conexões exibe apenas OAuth Google Drive, preservando campos antigos não exibidos no armazenamento.

A 1.7.36 também desativa a contagem de visitas herdada dos serviços removidos, limpa seus estados transitórios pendentes e remove a permissão opcional `history`, não usada por Google Drive/Git. A limpeza do histórico continua pela API `browsingData`.

## Parser XML — 1.7.37

`fast-xml-parser` passa a 5.12.1 no lockfile do legado e na raiz do projeto, corrigindo o alerta identificado na auditoria sem mudar a versão principal. Interface e worker foram recompilados; os testes de leitura/limites/XBEL e sincronização passaram. [Relatório de integridade](../docs/auditoria-integridade.md).

## Vue 3 e controles nativos — 1.7.38

A interface usa Vue 3/Router 4 e controles HTML do catálogo compartilhado, sem Vue 2, Vuetify ou Vuex. O estado mantém a fachada de comandos existente; rotas por hash, perfis, chaves de armazenamento, credenciais e formatos de backup permanecem compatíveis. Foram removidos os formulários locais de serviços desativados; suas fontes históricas permanecem no vendor. A compilação própria usa `scripts/sync-webpack.cjs` e `sync/package.json`; as dependências antigas de interface foram removidas do pacote do motor. Licenças das dependências atuais ficam em `THIRD-PARTY-NOTICES.txt`, geradas a cada build. Cancelar criptografia descarta o segredo digitado; falhas da autorização Google aparecem no formulário e permitem nova tentativa.

## Gravação automática — 1.7.39

Perfis, credenciais OAuth, criptografia e seleção de pasta são persistidos automaticamente. Não há botões Salvar nos formulários atuais. A fila comum serializa gravações, preserva o valor mais recente, mostra falhas e aguarda a conclusão antes da navegação interna. Campos inválidos permanecem no formulário sem sobrescrever a configuração válida; a correção retoma a gravação. Criar/importar/remover perfis e sincronização manual continuam como ações explícitas.

## Módulo opcional — 1.7.40

O worker é empacotado como fábrica e só inicializa quando a sincronização está habilitada. A página independente e o carregador do popup respeitam a mesma preferência. O despachante comum recebe mensagens/eventos antes da leitura assíncrona e os encaminha ao módulo ativo. Alterações de módulos são recusadas durante operações de sincronização; perfis, chaves, cache e backups são preservados.
