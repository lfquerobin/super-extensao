# Etapa 2 de 5 — Responsividade do popup e das opções

Implemente esta etapa da revisão da Super Extensão, uma extensão Chromium Manifest V3. Faça as alterações no código, acrescente testes de regressão, valide e publique conforme o `AGENTS.md` do projeto. Responda em português do Brasil. Este arquivo contém o escopo completo da etapa e pode ser usado sem o histórico do chat.

## Antes de editar

- Trabalhe em `C:\Users\luizh\OneDrive\Documentos\super-extensao`, na `main`. Leia `AGENTS.md`, `README.md`, `docs/ui-components.md` e os registros pertinentes de `docs/validacao.md`.
- Confira `git status -sb`, o commit atual e o remoto `https://github.com/thequerobin/super-extensao.git`. Atualize as referências e integre mudanças de `origin/main` por avanço direto quando possível. Preserve edições do usuário. Execute uma etapa de cada vez na pasta compartilhada.
- A revisão original usou o commit `92dfcbeb98c1de0e41c4aa78a2fbdc8f02a0e8a7`, versão `1.9.35`, Windows, Node 24.20.0 e Helium Chromium 159 em modo headless. Reproduza os sintomas na versão atual. Se parte já estiver corrigida, preserve a solução e complete a cobertura que faltar.
- Use dados fictícios, um perfil Chromium descartável e serviços simulados. Preserve favoritos, credenciais, contas, histórico e proxy reais. Não inclua dados privados, perfis de teste ou logs brutos no commit.
- Mantenha PT-BR e inglês, temas claro e escuro, navegação por teclado e a identidade visual existente. Configurações válidas devem ser salvas automaticamente, em série, com indicação de progresso, falha e nova tentativa. Só informe sucesso após persistir e aplicar. Mantenha explícitas as ações de criar, adicionar, importar, exportar ou excluir.

## Objetivo e evidências

Elimine os cortes horizontais em `popup.html`, usado tanto na barra do navegador quanto na página de opções. Preserve o layout normal quando houver espaço. Leia também `docs/identidade-visual.md`.

| Cenário original | Área disponível | Conteúdo medido |
| --- | ---: | ---: |
| Opções a 100% | 520 px | 520 px |
| Janela de 520 px com zoom real de 125% | 416 px CSS | 520 px |
| Popup aberto por `chrome.action.openPopup()` em Helium headless a 100% | 425 px | 520 px |

Em 416 px, Idioma terminava em 498 px, Módulos em 495 px e os seletores de limpeza em 500 px. A largura de 425 px depende do ambiente. Confirme também no navegador com janela visível quando disponível.

## Implementação

1. Examine em `popup.css` as larguras mínimas de `html` e `body`, os limites de rolagem e as regras posteriores que sobrescrevem as anteriores. Inspecione `popup-resize.js`, `ui/templates/popup.html`, suas seções, `ui-components.css` e os estilos de origem dos painéis de Sincronização e VPN.
2. Preserve a largura preferencial de 520 px e a composição ampla existente. Permita que a página encolha até a área útil real. Verifique a dimensão intrínseca do popup para evitar que a abertura automática produza uma janela estreita demais.
3. Reorganize cabeçalho, tema e idioma, navegação, submenus, grupos de opções, botões e linhas de inclusão quando faltar espaço. Use quebra ou reorganização de controles legíveis e mantenha a ordem de teclado coerente. Evite mascarar cortes com `overflow: hidden`, redução global de escala ou truncamento de informação essencial.
4. Mantenha a navegação e a alça acessíveis com rolagem vertical na área prevista. Preserve altura ajustável de 360 a 600 px, persistência da altura, arraste, teclado, foco e diálogos. Verifique os painéis incorporados, especialmente formulários e listas extensas.
5. Preserve campos comuns de 40 px, raio de 8 px e 6 px de distância entre o rótulo e o controle. Mantenha exceções compactas justificadas. Execute `npm run build:ui` se mudar templates, `npm run build:panels` se mudar estilos incorporados e os builds dos módulos cujas fontes forem alteradas.

## Critérios de aceite

- [ ] Testar 360, 416, 425, 520 e 620 px CSS e uma largura ampla de pelo menos 880 px. Combinar temas e idiomas em 100% e 125%. Registrar `innerWidth`, zoom efetivo e altura. Diferenciar zoom real de uma redução de viewport.
- [ ] Percorrer Geral, Cookies, Cache, Armazenamento local, Favoritos, Autoplay, Abas, Sincronização, VPN e Módulos, além de diálogos, estados vazios, erros e domínios longos.
- [ ] Medir `scrollWidth`, `clientWidth`, `scrollX` e `getBoundingClientRect()` dos controles visíveis antes e depois de focá-los. Nenhum controle essencial deve exigir deslocamento horizontal, ficar encoberto ou sair da área utilizável. Considere arredondamento de até 1 px.
- [ ] Abrir o popup real e a página de opções separadamente. Validar Tab, Shift+Tab, Escape, Home, End, setas e arraste da alça. Reabrir e verificar a altura. Registrar capturas comparáveis ou medições por cenário.
- [ ] Executar `node --test tests/popup-resize.test.cjs tests/ui-components.test.cjs tests/ui-contracts.test.cjs tests/cleanup-ui.test.cjs` e acrescentar proteção contra regressões. Use Chromium para validar geometria, pois o DOM simulado não calcula o layout real.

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
