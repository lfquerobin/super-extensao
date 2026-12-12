# Etapa 6 — Correções finais da Super Extensão

Implemente as três pendências abaixo na extensão Chromium Manifest V3. Inclua testes de regressão, valide os artefatos instalados, faça commit e publique conforme o `AGENTS.md`. Responda em português do Brasil. Este arquivo é autônomo e contém as evidências necessárias para executar a etapa.

## Ponto de partida

- Use `C:\Users\luizh\OneDrive\Documentos\super-extensao` como repositório principal. Confira `git status -sb`, `git remote -v` e `git log -1 --oneline`. Trabalhe na `main` atual, preservando alterações do usuário.
- A revisão das cinco etapas anteriores foi feita no commit `e47e069`, versão `1.9.40`, com Windows, Node.js 24.20.0 e Helium Chromium 159. As linhas abaixo são referências dessa versão. Se a implementação mudou, confirme os sintomas e preserve o que já foi corrigido.
- Leia `AGENTS.md`, `README.md`, `docs/ui-components.md`, `docs/sync-interface.md` e os registros recentes de `docs/validacao.md`. Confira as dependências antes de compilar. Use perfis descartáveis, dados fictícios e serviços simulados. Preserve contas, favoritos, histórico, proxy e credenciais reais.

## 1. Impedir permissões indevidas ao importar regras do Autoplay

Em `tools-popup.js`, por volta da linha 171, a conversão da lista por `Object.fromEntries` transforma cada item em chave antes de verificar seu tipo. Reproduza a falha importando este JSON pela tela Autoplay.

```json
[null, true, 123, ["site.example"]]
```

Na versão revisada, a extensão gravou permissões `allow` para `null`, `true`, `0.0.0.123` e `site.example` e informou sucesso. Nenhum item dessa lista é uma string.

### Implementação e aceite

- [ ] Escreva primeiro um teste em `tests/popup-autosave.test.cjs` usando a importação real do formulário e a simulação de armazenamento de `tests/popup-fixture.cjs`. Comprove a falha antes da correção.
- [ ] Valide o tipo original antes de converter itens em chaves. Para o formato legado de lista de strings, recuse o arquivo inteiro se houver qualquer item de outro tipo, inclusive em listas mistas. Essa política evita importação parcial silenciosa. Não converta valores com `String()` para torná-los válidos.
- [ ] Preserve os formatos válidos de lista de strings e objeto com `siteSettings`, a normalização de `navigation-rules.js`, as ações `allow` e `block`, a mesclagem com regras existentes e o limite de 1 MiB. Evite alterar regras de outros módulos.
- [ ] Teste a amostra acima, uma lista mista, objetos, listas aninhadas, lista vazia, JSON malformado e arquivo grande demais. Em rejeição, confirme zero gravações de Autoplay, estado anterior intacto e ausência de sucesso referente à tentativa.
- [ ] Mostre erro traduzido em PT-BR e inglês, sem texto bruto do arquivo ou do parser. Permita selecionar novamente o mesmo arquivo. Comprove que uma importação válida posterior remove o erro, mantém regras anteriores e persiste após reabrir.

## 2. Padronizar os campos de senha do backup protegido

Em `sync/source/views/ImportExport.vue`, linhas 36 e 69, os campos de senha de exportação e importação usam `ui-input`. No Helium, em ambos os temas, mediram 21 px de altura, raio zero, fonte de 13,33 px e borda nativa de 2 px. Os campos de referência em Conexões usam `ui-control`.

- [ ] Use o componente ou classe compartilhada `ui-control` nos dois campos. Preserve `type="password"`, rótulos, vínculos Vue, limites, preenchimento automático, bloqueio durante processamento, tecla Enter e foco. Evite CSS local duplicado.
- [ ] Mantenha a exportação padrão sem credenciais e a modalidade protegida explícita. Não altere formato do arquivo, criptografia, políticas de importação ou armazenamento de senhas para corrigir o estilo.
- [ ] Acrescente cobertura em `tests/sync-ui.test.cjs` para os dois campos. Em Sincronização → Backup, marque a proteção na exportação e selecione um arquivo protegido fictício na importação. Verifique também senha incorreta, nova tentativa e conclusão com a senha correta.
- [ ] Execute `npm run build:sync` e valide o pacote gerado. No Chromium, compare com Conexões em claro e escuro, 100% e 125%, largura estreita e ampla. Confira altura de 40 px, raio de 8 px, fonte de 12 px, borda sólida de 1 px com a cor compartilhada e foco visível. Registre as medições sem revelar senhas.

## 3. Estabilizar a suíte completa de testes

Na revisão, `npm test` passou em 683 de 684 testes. O teste iniciado na linha 10 de `tests/newtab-bookmark-map.test.cjs` apresentou `RangeError: Array buffer allocation failed`. Com `node --test --test-concurrency=2 tests/*.test.cjs`, os 684 passaram. A mesma falha apareceu na revisão da 1.9.35. A pressão de memória é uma hipótese.

- [ ] Compare a execução isolada do arquivo, a suíte padrão e a suíte com concorrência reduzida. Registre versão do Node, duração, totais e, quando possível, pico de memória. Não execute as três medições simultaneamente.
- [ ] Inspecione o encerramento de raízes React, janelas JSDOM, listeners, timers e referências do teste. Corrija vazamentos se houver evidência. Se o paralelismo for o fator observado, considere limitar a concorrência no script `test` de `package.json` e documente a escolha.
- [ ] Preserve a cobertura completa. Não pule testes, suprima erros ou use repetições automáticas para ocultar falhas. Evite mudanças no comportamento do Mapa de favoritos sem reprodução funcional.
- [ ] Rode `npm test` pelo menos duas vezes consecutivas após a intervenção. Compare o total de testes descobertos com a base e os novos casos. Se a falha não se reproduzir, registre essa limitação e diferencie mitigação de causa comprovada.

## Validação integrada e publicação

Mantenha o salvamento automático serializado, com recuperação de falhas e sem botões Salvar ou Aplicar. Importar e exportar continuam ações explícitas. Edite as fontes e regenere apenas os artefatos afetados. Se mudar os catálogos globais, execute também `npm run build:i18n`.

Após as correções, incremente o terceiro número da versão atual uma única vez para esta entrega. Se a base ainda for `1.9.40`, publique `1.9.41`. Confira `manifest.json`, `package.json`, a raiz de `package-lock.json` e `packages[""].version`. Atualize `docs/validacao.md` com as evidências e mantenha a versão indicada no README coerente.

Execute na raiz, além das verificações específicas acima, os comandos seguintes. As duas execuções finais da suíte podem contar para o critério da seção 3.

```sh
node --test tests/popup-autosave.test.cjs tests/sync-backups.test.cjs tests/sync-ui.test.cjs tests/ui-components.test.cjs
npm run check:ui
npm run check:integrity
npm test
npm test
git diff --check
```

Revise o diff, inclua apenas os arquivos da etapa e execute `git diff --cached --check`. Após validar, confira o remoto `https://github.com/thequerobin/super-extensao.git`, faça commit e `git push origin main` conforme a autorização permanente, sem push forçado. Compare `HEAD` com `git ls-remote origin refs/heads/main` e confira `git status -sb`. Em caso de falha de publicação, informe o motivo.

Entregue um resumo por pendência, evidências antes e depois, testes executados, limitações, versão, commit publicado e estado final do repositório. Separe resultados do Chromium e do DOM simulado. Não declare aprovado o que não foi executado.
