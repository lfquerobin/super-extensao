# Etapa 3 de 5 — Privacidade e importação dos backups de perfis

Implemente esta etapa da revisão da Super Extensão, uma extensão Chromium Manifest V3. Faça as alterações no código, acrescente testes de regressão, valide e publique conforme o `AGENTS.md` do projeto. Responda em português do Brasil. Este arquivo contém o escopo completo da etapa e pode ser usado sem o histórico do chat.

## Antes de editar

- Trabalhe em `C:\Users\luizh\OneDrive\Documentos\super-extensao`, na `main`. Leia `AGENTS.md`, `README.md`, `docs/ui-components.md` e os registros pertinentes de `docs/validacao.md`.
- Confira `git status -sb`, o commit atual e o remoto `https://github.com/thequerobin/super-extensao.git`. Atualize as referências e integre mudanças de `origin/main` por avanço direto quando possível. Preserve edições do usuário. Execute uma etapa de cada vez na pasta compartilhada.
- A revisão original usou o commit `92dfcbeb98c1de0e41c4aa78a2fbdc8f02a0e8a7`, versão `1.9.35`, Windows, Node 24.20.0 e Helium Chromium 159 em modo headless. Reproduza os sintomas na versão atual. Se parte já estiver corrigida, preserve a solução e complete a cobertura que faltar.
- Use dados fictícios, um perfil Chromium descartável e serviços simulados. Preserve favoritos, credenciais, contas, histórico e proxy reais. Não inclua dados privados, perfis de teste ou logs brutos no commit.
- Mantenha PT-BR e inglês, temas claro e escuro, navegação por teclado e a identidade visual existente. Configurações válidas devem ser salvas automaticamente, em série, com indicação de progresso, falha e nova tentativa. Só informe sucesso após persistir e aplicar. Mantenha explícitas as ações de criar, adicionar, importar, exportar ou excluir.

## Objetivo e evidências

Torne segura por padrão a exportação de perfis da Sincronização. Mantenha a importação dos backups antigos e a possibilidade de transferir credenciais de forma protegida. Corrija também os alertas nativos da tela Backup.

Na revisão, `tests/sync-ui.test.cjs` verificava que a senha Git aparecia em texto legível no JSON e que o refresh token Google era nulo. A tela avisa sobre credenciais e pré-seleciona os perfis. Não houve evidência de envio automático. Ao importar `{bad` em PT-BR, um `alert()` exibiu a mensagem técnica do interpretador JSON em inglês.

## Implementação

1. Rastreie `sync/source/views/ImportExport.vue`, `sync/source/store/actions.js`, `sync/source/messages.js`, `vendor/floccus-source/src/ui/store/actions.js` e `vendor/floccus-source/src/lib/Account.ts`. Identifique campos sensíveis por provedor, inclusive perfis antigos ainda exportáveis. Confira `docs/sync-interface.md` e `docs/sync-engine.md`. Prefira concentrar a política no adaptador próprio, preservando o motor compartilhado.
2. Exporte por padrão somente configurações portáveis autorizadas. Use uma lista explícita dos campos necessários por provedor. Exclua senhas Git, senhas de criptografia, tokens, cabeçalhos de autorização, chaves privadas, segredos OAuth e credenciais embutidas em URLs. Não altere os perfis locais ao sanitizar. Não exporte a árvore de favoritos ou o histórico.
3. Para manter a portabilidade de senhas, ofereça uma modalidade protegida escolhida explicitamente a cada exportação. Use criptografia autenticada com Web Crypto, derivação de chave a partir de senha própria do arquivo, salt e nonce aleatórios por arquivo, formato versionado e parâmetros documentados e limitados. Não grave a senha do arquivo nem a registre em logs. Nunca rebaixe silenciosamente para JSON com segredos. Mantenha tokens de sessão e refresh tokens fora das duas modalidades. Se houver restrição técnica, entregue a exportação segura padrão e detalhe a limitação.
4. Aceite o formato antigo compatível e o novo formato protegido. Valide tamanho antes de ler, estrutura, campos, tipos, quantidade e provedores antes de criar perfis. Defina limites justificados com exemplos de backups válidos. Preserve a recusa integral de provedores desativados. Rejeite senha incorreta, conteúdo adulterado ou versão desconhecida antes de escrever. Em falha parcial de criação, informe o que foi criado e permita recuperação sem duplicação ou alteração dos perfis anteriores.
5. Preserve a seleção explícita de perfis, os fluxos de reautorização e a escolha de pasta local. Substitua `alert()` por `UiAsyncState` ou diálogo compartilhado apropriado, com mensagens traduzidas, foco e nova tentativa. Não mostre texto bruto do parser, arquivo ou serviço. Permita escolher novamente o mesmo arquivo.
6. Atualize a documentação da política de backup, o teste que atualmente exige senha Git legível e os catálogos. Execute `npm run build:sync`. Se alterar fontes do motor incorporadas ao worker, execute também `npm run build:sync-engine`. Confira o pacote instalado.

## Critérios de aceite

- [ ] Usar perfis sintéticos Git e Drive com valores marcadores. Inspecionar os bytes exportados e verificar ausência dos marcadores sensíveis, inclusive em URLs e campos aninhados. Confirmar que os originais permaneceram intactos.
- [ ] Reimportar o JSON seguro, o backup legado e o protegido. Conferir seleção parcial, senha incorreta, arquivo alterado, tentativas repetidas e recuperação de credenciais ausentes. Duas exportações protegidas iguais devem produzir resultados cifrados distintos.
- [ ] Verificar arquivo vazio, inválido, grande demais, perfil desativado misturado com válido e falha no segundo perfil. Em erro de validação, nenhum perfil deve ser criado. Não executar sincronização real.
- [ ] Testar por teclado nos dois idiomas. A interface deve explicar o que foi exportado e o que precisa de nova autorização, sem alertas nativos ou vazamento de segredos.
- [ ] Executar `node --test tests/sync-ui.test.cjs tests/sync.test.cjs tests/sync-logs.test.cjs tests/sync-migration.test.cjs` e criar testes específicos para a política de exportação e a compatibilidade dos formatos.

## Validação e publicação

1. Use Node.js 20.9 ou superior. Confira as dependências instaladas e siga o `README.md` para os comandos `npm ci` e `npm run setup:*` necessários. Edite as fontes. Regenere os artefatos afetados e confira o diff, inclusive dos arquivos compilados.
2. Se a extensão instalada mudar, incremente uma vez o terceiro número da **versão atual** antes de publicar. Mantenha iguais `manifest.json`, `package.json`, a raiz de `package-lock.json` e `packages[""].version`. Alterações exclusivamente documentais dispensam o incremento.
3. Execute os testes direcionados desta etapa e a sequência abaixo na raiz.

```sh
npm run check:ui
npm run check:integrity
npm test
git diff --check
```

4. Investigue qualquer falha. Na revisão anterior houve uma falha de alocação de memória no teste do Mapa de favoritos. Se ocorrer, repita com `node --test --test-concurrency=2 tests/*.test.cjs` e registre os dois resultados. Separe testes automatizados, observações no navegador e cenários não executados.
5. Atualize `docs/validacao.md` com versão, ambiente, evidências antes e depois e limitações. Revise os arquivos da etapa, adicione apenas os pertinentes e rode `git diff --cached --check`. Após validar, faça commit e `git push origin main` conforme a autorização permanente do projeto, sem push forçado. Confira `git status -sb` e compare `HEAD` com `git ls-remote origin refs/heads/main`. Se a publicação falhar, informe a causa.
6. Entregue um resumo das correções, resultados por critério de aceite, limitações, versão, hash publicado e estado final do repositório. Não declare aprovação de cenários que não executou.
