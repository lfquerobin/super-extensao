# Etapa 4 de 5 — Contagem de favoritos nas pastas

Implemente esta etapa do mapa de favoritos da Super Extensão. Trabalhe no repositório local `C:\Users\luizh\OneDrive\Documentos\super-extensao`. Leia o AGENTS.md e confira o estado atual da branch main. Este pedido é independente do histórico de outros chats. Preserve as mudanças já existentes e limite o trabalho a esta etapa.

O código do mapa fica em `newtab/src/plugins/widgets/bookmarkMap/`.

## Objetivo

Mostre o tamanho de cada pasta antes de abri-la. Use como regra o total de links da pasta e de todas as suas subpastas. Não conte as pastas. Cada favorito salvo conta uma vez, inclusive se outra entrada tiver a mesma URL.

## Comportamento esperado

- Exiba um número discreto à direita do nome, antes da seta, em cada cartão de pasta. Mostre zero nas pastas vazias. Não exiba contador em links.
- Explique a regra em uma dica e no nome acessível. Use singular e plural adequados. Se abreviar números grandes, disponibilize o total exato ao focar ou passar o mouse.
- Reserve a largura do contador no cálculo da coluna. Preserve a área de clique, as ações e o alinhamento das conexões. Não revele itens ocultos pelas regras de visibilidade do mapa.
- Calcule os totais de baixo para cima uma vez por atualização da árvore. Reutilize o resultado durante movimentos do ponteiro, busca e deslocamento. Não consulte o navegador separadamente para cada pasta nem persista totais derivados.

## Onde começar

Examine a árvore de `BookmarkSnapshot` em `browserBookmarks.ts`, a renderização em `BookmarkMap.tsx`, a medição em `mapLayout.ts` e os estilos em `BookmarkMap.css`.

## Como verificar

Use uma pasta A com dois links e uma subpasta B com três. A deve indicar 5 e B deve indicar 3. Mover um link de B para A deve manter A em 5 e reduzir B para 2. Cubra também exclusão, criação em outra guia, pasta vazia, URLs repetidas e números com quatro dígitos. Verifique a atualização sem recarregar a página.

## Validação e entrega

- Siga os padrões visuais e de tradução do projeto. Preserve a edição, o arraste e a abertura privada. Use dados fictícios nos testes e não altere os favoritos reais do usuário.
- Se houver configurações, grave valores válidos automaticamente, sem botões Salvar ou Aplicar. Serialize as gravações, mostre o andamento e só confirme após concluir. Em caso de erro, preserve o valor para nova tentativa.
- Adicione testes de regressão pertinentes. Execute `npm run build:newtab` e `node --test tests/newtab-bookmark-map.test.cjs tests/newtab-map-layout.test.cjs` na raiz. Confira a interface e informe qualquer verificação que não conseguir executar.
- Para publicar mudanças na extensão, incremente o terceiro número da versão vigente. Confira `manifest.json`, `package.json` e as duas versões de `package-lock.json` (raiz e `packages[""].version`). Valide os arquivos finais antes de publicar.
- Confira o remoto `https://github.com/thequerobin/super-extensao.git`. Faça commit apenas das mudanças desta etapa e publique em `origin/main` sem push forçado, conforme o AGENTS.md. Informe a versão, os testes, o commit e o estado do repositório. Se o push falhar, explique o motivo.
