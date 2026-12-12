# Etapa 1 de 5 — Confiabilidade do salvamento automático

Implemente esta etapa da revisão da Super Extensão, uma extensão Chromium Manifest V3. Faça as alterações no código, acrescente testes de regressão, valide e publique conforme o `AGENTS.md` do projeto. Responda em português do Brasil. Este arquivo contém o escopo completo da etapa e pode ser usado sem o histórico do chat.

## Antes de editar

- Trabalhe em `C:\Users\luizh\OneDrive\Documentos\super-extensao`, na `main`. Leia `AGENTS.md`, `README.md`, `docs/ui-components.md` e os registros pertinentes de `docs/validacao.md`.
- Confira `git status -sb`, o commit atual e o remoto `https://github.com/thequerobin/super-extensao.git`. Atualize as referências e integre mudanças de `origin/main` por avanço direto quando possível. Preserve edições do usuário. Execute uma etapa de cada vez na pasta compartilhada.
- A revisão original usou o commit `92dfcbeb98c1de0e41c4aa78a2fbdc8f02a0e8a7`, versão `1.9.35`, Windows, Node 24.20.0 e Helium Chromium 159 em modo headless. Reproduza os sintomas na versão atual. Se parte já estiver corrigida, preserve a solução e complete a cobertura que faltar.
- Use dados fictícios, um perfil Chromium descartável e serviços simulados. Preserve favoritos, credenciais, contas, histórico e proxy reais. Não inclua dados privados, perfis de teste ou logs brutos no commit.
- Mantenha PT-BR e inglês, temas claro e escuro, navegação por teclado e a identidade visual existente. Configurações válidas devem ser salvas automaticamente, em série, com indicação de progresso, falha e nova tentativa. Só informe sucesso após persistir e aplicar. Mantenha explícitas as ações de criar, adicionar, importar, exportar ou excluir.

## Objetivo e evidências

Garanta que a última edição válida prevaleça em Autoplay, Abas, Limpeza, Tema e Idioma. Use Sincronização e VPN como referência. Preserve a gestão de ativação e desativação dos módulos, que envolve operações adicionais no service worker.

| Cenário original | Resultado a corrigir |
| --- | --- |
| Autoplay inicialmente bloqueado, gravação de 180 ms, Permitir e 35 ms depois Bloquear | Duas gravações de Permitir. A reabertura mostrou Permitir |
| Tema Escuro → Claro → Sistema, primeira escrita artificialmente mais lenta | Escuro prevaleceu. A simulação demonstrou falta de serialização |
| Falha ao ativar a limpeza de cache | O controle ficou marcado, o armazenamento permaneceu desativado e o cabeçalho mostrou “Salvo automaticamente” junto do erro. O erro persistiu após uma gravação bem-sucedida |
| Abas, escopos `first → last → every` | `every` persistiu corretamente. Preserve esse resultado |

## Implementação

1. Rastreie `tools-popup.js` (`changeAutoplay`, `renderAutoplay`, `initTabs` e listeners de armazenamento), `popup.js` (`serializeMutation`, `TOGGLES`, presets e notificações), `preferences.js`, `modules-popup.js` e os templates de Limpeza e Módulos em `ui/templates/popup/`.
2. Capture o valor no evento, antes de qualquer espera. Para regras e objetos compostos, preserve alterações independentes em campos e domínios distintos. Faça a leitura do estado persistido e a mutação na ordem correta. Evite sobrescrever o objeto inteiro com uma cópia antiga.
3. Reutilize `ui/autosave.js` onde o contrato de último valor for adequado. Não descarte operações cumulativas, como adicionar dois domínios. Coordene filas existentes para impedir que uma operação antiga redesenhe uma edição pendente. Preserve atualizações externas legítimas e as chaves atuais de armazenamento local e sincronizado.
4. Centralize a apresentação em `ui/async-state.js`. Substitua o sucesso estático por estado real. Conserve o rascunho após erro, ofereça “Tentar novamente” sem exigir outra alteração e limpe o erro após recuperação. Mensagens devem pertencer à seção e à revisão corretas. Preserve confirmações para cookies e ações destrutivas.
5. Verifique o caminho de aplicação em `autoplay-bridge.js`, `tab-guard.js` e nos observadores de tema e idioma. Distinga persistência de aplicação quando forem assíncronas. Evite indicar que um efeito externo terminou sem confirmação. Preserve a troca de idioma durante gravações e a escolha Sistema.
6. Aplique as alterações nos templates e catálogos de origem. Execute `npm run build:ui` e, se alterar traduções globais, `npm run build:i18n`. Reconstrua os consumidores de código incorporado alterado.

## Critérios de aceite

- [ ] Reproduzir os três defeitos com atrasos controlados, sem depender da velocidade da máquina. Em A → B → C, medir no máximo uma escrita ativa por fluxo conflitante e confirmar C ao reabrir.
- [ ] Testar um intermediário inválido em campo validado, edição posterior válida, falha antiga seguida de edição mais nova, rejeição da última escrita e nova tentativa. Nunca persistir o inválido.
- [ ] Verificar duas alterações em domínios diferentes, troca de painel enquanto há gravação e notificação externa durante a edição. Não perder regras nem mostrar sucesso obsoleto.
- [ ] Demonstrar que o erro de cache some após recuperação e que nenhuma limpeza real foi disparada. Verificar PT-BR e inglês.
- [ ] Executar `node --test tests/autosave.test.cjs tests/preferences.test.cjs tests/cleanup-ui.test.cjs tests/modules.test.cjs tests/tab-guard.test.cjs` e acrescentar testes do Autoplay e da integração do popup. Se alterar o mecanismo comum, cobrir também `tests/sync-ui.test.cjs` e `tests/vpn-interface.test.cjs`.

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
