# Etapa 5 de 5 — Acabamento visual, acessibilidade e documentação

Implemente esta etapa da revisão da Super Extensão, uma extensão Chromium Manifest V3. Faça as alterações no código, acrescente testes de regressão, valide e publique conforme o `AGENTS.md` do projeto. Responda em português do Brasil. Este arquivo contém o escopo completo da etapa e pode ser usado sem o histórico do chat.

## Antes de editar

- Trabalhe em `C:\Users\luizh\OneDrive\Documentos\super-extensao`, na `main`. Leia `AGENTS.md`, `README.md`, `docs/ui-components.md` e os registros pertinentes de `docs/validacao.md`.
- Confira `git status -sb`, o commit atual e o remoto `https://github.com/thequerobin/super-extensao.git`. Atualize as referências e integre mudanças de `origin/main` por avanço direto quando possível. Preserve edições do usuário. Execute uma etapa de cada vez na pasta compartilhada.
- A revisão original usou o commit `92dfcbeb98c1de0e41c4aa78a2fbdc8f02a0e8a7`, versão `1.9.35`, Windows, Node 24.20.0 e Helium Chromium 159 em modo headless. Reproduza os sintomas na versão atual. Se parte já estiver corrigida, preserve a solução e complete a cobertura que faltar.
- Use dados fictícios, um perfil Chromium descartável e serviços simulados. Preserve favoritos, credenciais, contas, histórico e proxy reais. Não inclua dados privados, perfis de teste ou logs brutos no commit.
- Mantenha PT-BR e inglês, temas claro e escuro, navegação por teclado e a identidade visual existente. Configurações válidas devem ser salvas automaticamente, em série, com indicação de progresso, falha e nova tentativa. Só informe sucesso após persistir e aplicar. Mantenha explícitas as ações de criar, adicionar, importar, exportar ou excluir.

## Objetivo e evidências

Conclua a uniformização visual sem redesenhar a extensão. Priorize contraste dos controles, mensagens traduzidas, foco e documentação coerente com o produto instalado. Confira o estado real das etapas anteriores antes de registrar qualquer conclusão.

A revisão mediu borda sobre superfície de 1,47:1 no escuro e 1,42:1 no claro. Texto principal e secundário tiveram respectivamente 14,78:1 e 8,16:1 no escuro e 18,91:1 e 6,63:1 no claro. A medição de uma borda isolada não determina sozinha a acessibilidade do componente.

## Implementação

1. Leia `docs/identidade-visual.md`, `docs/ui-components.md`, `ui/catalog.json`, `ui/templates/`, `ui-theme.css`, `ui-components.css` e os estilos locais. Compare o componente real com o padrão compartilhado antes de remover uma diferença. Preserve adaptações funcionais dos cabeçalhos, listas compactas, cartões e fundos da Nova guia.
2. Separe o token de bordas essenciais dos campos interativos das linhas decorativas. Verifique a superfície interna e o fundo adjacente nos dois temas. Para limites necessários à identificação do controle e indicadores essenciais de estado, busque contraste mínimo de 3:1 com as cores adjacentes pertinentes. Preserve legibilidade dos textos e diferencie estados sem depender apenas de cor.
3. Compare foco por teclado, hover, pressionado, selecionado, desabilitado e erro. Verifique `:focus-visible`, buscas compostas, switches, seletores nativos, diálogos e botões de ícone. Mantenha o foco completo, retorno ao disparador e suporte a cores forçadas e movimento reduzido. O botão de adicionar do Autoplay mantinha o mesmo filtro ao passar e pressionar. Trate essa diferença como refinamento opcional, subordinado à legibilidade.
4. Revise mensagens de carregamento, vazio, sucesso, erro e nova tentativa. Reutilize `ui/async-state.js`, `ui/confirmation.js` e `ui/modal.js`. Inspecione `sync/source/views/ImportExport.vue` para confirmar a remoção dos alertas nativos. Se ainda existirem, corrija a apresentação e a tradução sem redefinir o formato de backup. Verifique também erros de JSON em `tools-popup.js`. Nunca exponha mensagens técnicas ou dados do arquivo ao usuário.
5. Preserve controles comuns de 40 px, distância de 6 px entre rótulo e campo, raio de 8 px e botões comuns de pelo menos 36 px. Menus seguem o tema ativo com escurecimento atrás do seletor aberto. Preserve a marca vetorial e a distinção entre elementos decorativos e interativos.
6. Atualize `README.md`, `docs/identidade-visual.md`, `docs/ui-components.md` e `docs/validacao.md` conforme as mudanças comprovadas. O README informava 1.9.26 quando o manifesto estava em 1.9.35. Use a versão final efetiva. Preserve o histórico, identificando orientações substituídas e pendências sem reescrever resultados antigos.
7. Execute `npm run build:panels` ao alterar o CSS incorporado, `npm run build:ui` para templates e `npm run build:i18n` para catálogos globais. Se alterar fontes incorporadas de módulos, utilize `npm run build:sync`, `npm run build:vpn-ui` ou `npm run build:newtab` conforme necessário.

## Critérios de aceite

- [ ] Comparar popup real, opções, Limpeza, Autoplay, Abas, Módulos, Sincronização, VPN, Nova guia, aba reserva e bloqueio VPN. Registrar tema, idioma, largura, zoom, estado, evidência e lacuna por superfície.
- [ ] Cobrir PT-BR e inglês, temas claro e escuro, 100% e 125%, larguras estreita e ampla. Usar capturas equivalentes ou medições de CSS computado e geometria. Separar evidência do Chromium de DOM simulado.
- [ ] Registrar cores e razões de contraste antes e depois para campos, superfícies e foco. Percorrer as telas por teclado, verificar nomes acessíveis, Escape, retorno de foco e mensagens de erro anunciáveis. Conferir seletor aberto e fechado.
- [ ] Confirmar que os ajustes compartilhados não alteraram indevidamente cartões, botões compactos, componentes Vue e React ou superfícies translúcidas. Documentar exceções justificadas.
- [ ] Executar `node --test tests/ui-components.test.cjs tests/ui-contracts.test.cjs tests/ui-structures.test.cjs tests/ui-flows.test.cjs tests/localization.test.cjs tests/global-language.test.cjs` e cobrir regressões de contraste e tradução. Reportar separadamente quaisquer pendências funcionais de outras etapas.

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
