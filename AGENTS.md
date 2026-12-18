# Versionamento da Super Extensão

Ao publicar uma alteração que afete a extensão instalada, incremente a versão antes da publicação. Para correções e ajustes visuais, incremente o terceiro número, como de `1.5.3` para `1.5.4`.

Confira se a versão do projeto é igual em `manifest.json`, `package.json` e `package-lock.json`. No lockfile, atualize o campo da raiz e `packages[""].version`. O navegador mostra a versão do `manifest.json`.

Alterações apenas de documentação não exigem incremento da versão da extensão.

# Publicação

Valide as alterações e confira o repositório de destino antes de publicar. Preserve as alterações do usuário e nunca use push forçado. Se a publicação falhar, informe o motivo.

# Configurações salvas automaticamente

Não use botões Salvar ou Aplicar para confirmar configurações. Alterações válidas devem ser persistidas automaticamente, com indicação de gravação e falhas, preservando a alteração para nova tentativa. Serialize gravações concorrentes para que o último valor prevaleça. Não grave valores intermediários inválidos nem informe sucesso antes da persistência/aplicação terminar. Criar perfis, adicionar/importar itens e ações destrutivas continuam sendo ações explícitas; não são confirmações de configurações pendentes.
