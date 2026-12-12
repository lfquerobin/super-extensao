# Etapa 4 de 5 — Desempenho e foco nas listas de domínios

Implemente esta etapa da revisão da Super Extensão, uma extensão Chromium Manifest V3. Faça as alterações no código, acrescente testes de regressão, valide e publique conforme o `AGENTS.md` do projeto. Responda em português do Brasil. Este arquivo contém o escopo completo da etapa e pode ser usado sem o histórico do chat.

## Antes de editar

- Trabalhe em `C:\Users\luizh\OneDrive\Documentos\super-extensao`, na `main`. Leia `AGENTS.md`, `README.md`, `docs/ui-components.md` e os registros pertinentes de `docs/validacao.md`.
- Confira `git status -sb`, o commit atual e o remoto `https://github.com/thequerobin/super-extensao.git`. Atualize as referências e integre mudanças de `origin/main` por avanço direto quando possível. Preserve edições do usuário. Execute uma etapa de cada vez na pasta compartilhada.
- A revisão original usou o commit `92dfcbeb98c1de0e41c4aa78a2fbdc8f02a0e8a7`, versão `1.9.35`, Windows, Node 24.20.0 e Helium Chromium 159 em modo headless. Reproduza os sintomas na versão atual. Se parte já estiver corrigida, preserve a solução e complete a cobertura que faltar.
- Use dados fictícios, um perfil Chromium descartável e serviços simulados. Preserve favoritos, credenciais, contas, histórico e proxy reais. Não inclua dados privados, perfis de teste ou logs brutos no commit.
- Mantenha PT-BR e inglês, temas claro e escuro, navegação por teclado e a identidade visual existente. Configurações válidas devem ser salvas automaticamente, em série, com indicação de progresso, falha e nova tentativa. Só informe sucesso após persistir e aplicar. Mantenha explícitas as ações de criar, adicionar, importar, exportar ou excluir.

## Objetivo e evidências

Corrija a reconstrução duplicada de listas no Autoplay e preserve o foco por teclado. Melhore o componente compartilhado sem alterar o significado das regras de Limpeza e VPN.

Na revisão, uma edição disparou duas reconstruções completas e deslocou o foco para `BODY`. Com 10 regras, a mediana foi 23 ms (19–85 ms). Com 1.000, foi 469 ms (409–553 ms), com tarefas longas de 136 a 321 ms. São referências históricas de cinco repetições após a primeira edição. A duplicação foi observada no Autoplay. Confirme o comportamento dos outros consumidores individualmente.

## Implementação

1. Rastreie `tools-popup.js`, principalmente `changeAutoplay`, `renderAutoplay`, busca e `chrome.storage.onChanged`. Compare com `popup.js`, `ui/domain-list.js`, `ui/domain-editor.js` e os consumidores em `vpn/source/`. Confira mudanças recentes no salvamento automático antes de editar.
2. Elimine a duplicação entre atualização direta e notificação do armazenamento para uma mesma revisão. Mantenha o carregamento inicial, alterações externas, retorno de falhas e troca de idioma. Evite leituras e normalizações completas desnecessárias na digitação. Descarte respostas antigas sem apagar edições recentes.
3. Em `ui/domain-list.js`, preserve linhas por identidade estável de domínio e contexto. Atualize somente os elementos que mudaram. Mantenha valores, descrições, opções, nomes acessíveis, callbacks atuais e estado desabilitado. Evite duplicar listeners ou capturar referências antigas. Continue renderizando conteúdo externo como texto.
4. Mantenha rolagem, ordem e foco na linha modificada. Ao remover o item ativo, mova o foco para uma ação equivalente no próximo item, depois no anterior ou, se a lista ficar vazia, para um campo pertinente. Não roube foco de quem está filtrando. Preserve a experiência de leitores de tela.
5. Avalie virtualização somente se a medição após a atualização incremental ainda justificar a complexidade. Preserve busca e acesso por teclado a todos os itens. Confira se o arquivo é carregado diretamente ou incorporado nos bundles. Execute `npm run build:vpn-ui` se afetar o bundle VPN e `npm run build:ui` se alterar templates.

## Critérios de aceite e medições

- [ ] Criar coleções determinísticas de 10, 100, 1.000 e 5.000 domínios fictícios. Medir a primeira edição separadamente, depois pelo menos cinco repetições por tamanho antes e depois, no mesmo ambiente, com mediana e intervalo.
- [ ] Medir do evento até persistência e apresentação estável, incluindo pintura. Usar `MutationObserver` para verificar quais linhas mudaram e `PerformanceObserver` para tarefas longas. A medição deve terminar pelo estado esperado, sem exigir as duas atualizações antigas.
- [ ] Confirmar uma única mudança lógica por edição e identidade DOM preservada nas linhas intactas. Demonstrar redução mensurável do custo em listas grandes sem aumentar indevidamente o custo das pequenas. Separar tempo de armazenamento e renderização quando possível.
- [ ] Testar teclado, filtro, mudança de idioma, inclusão, remoção do primeiro e último item, falha seguida de nova tentativa, alterações rápidas e atualização em outra página. Verificar rolagem, `document.activeElement` e nomes acessíveis em Autoplay, Limpeza e VPN simulada.
- [ ] Alternar painéis por pelo menos 40 ciclos. Comparar nós, listeners e heap sob condições equivalentes e registrar repouso. Investigar crescimento contínuo antes de concluir que há vazamento.
- [ ] Executar `node --test tests/domain-list.test.cjs tests/ui-flows.test.cjs tests/cleanup-ui.test.cjs tests/vpn-interface.test.cjs` e adicionar testes que detectem perda de foco, substituição de linhas intactas e callbacks duplicados.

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
