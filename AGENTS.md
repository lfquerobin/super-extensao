# Versionamento da Super Extensão

Ao publicar uma alteração que afete a extensão instalada, incremente a versão antes da publicação. Para correções e ajustes visuais, incremente o terceiro número, como de `1.5.3` para `1.5.4`.

Confira se a versão do projeto é igual em `manifest.json`, `package.json` e `package-lock.json`. No lockfile, atualize o campo da raiz e `packages[""].version`. O navegador mostra a versão do `manifest.json`.

Alterações apenas de documentação não exigem incremento da versão da extensão.

# Publicação

Valide as alterações e confira o repositório de destino antes de publicar. Preserve as alterações do usuário e nunca use push forçado. Se a publicação falhar, informe o motivo.

# Configurações salvas automaticamente

Não use botões Salvar ou Aplicar para confirmar configurações. Alterações válidas devem ser persistidas automaticamente, com indicação de gravação e falhas, preservando a alteração para nova tentativa. Serialize gravações concorrentes para que o último valor prevaleça. Não grave valores intermediários inválidos. Criar perfis, adicionar/importar itens e ações destrutivas continuam sendo ações explícitas.

# Sucesso silencioso

Em toda a extensão, não exiba mensagens de sucesso após concluir uma ação, inclusive ao salvar, importar, sincronizar, vincular ou desvincular. Isso vale para banners, toasts, diálogos, textos de confirmação e notificações do navegador. Mostre o resultado nos próprios controles, listas e contadores. Ao concluir, remova a indicação de gravação e a falha anterior da mesma ação. Preserve o progresso enquanto a operação estiver em andamento, os erros com nova tentativa, os avisos necessários e as confirmações antes de ações destrutivas. Nos testes de interface, verifique que o resultado aparece sem mensagem de sucesso.
