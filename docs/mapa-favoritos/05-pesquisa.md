# Etapa 5 de 5 — Pesquisa integrada ao mapa

Implemente esta etapa do mapa de favoritos da Super Extensão. Trabalhe no repositório local `C:\Users\luizh\OneDrive\Documentos\super-extensao`. Leia o AGENTS.md e confira o estado atual da branch main. Este pedido é independente do histórico de outros chats. Preserve as mudanças já existentes e limite o trabalho a esta etapa.

O código do mapa fica em `newtab/src/plugins/widgets/bookmarkMap/`.

## Objetivo

Permita encontrar um favorito na árvore sem precisar abrir o site. Preserve a busca atual por termos no título e na URL, a tolerância a acentos e maiúsculas e o caminho mostrado nos resultados.

## Comportamento esperado

- Destaque as correspondências visíveis no mapa. Diferencie o resultado selecionado com contorno e realce do caminho. Não expanda todos os ramos a cada tecla.
- Ofereça **Localizar no mapa** para o resultado selecionado, com acesso por mouse e teclado. Mantenha a ação fora das opções da lista se usar o padrão de acessibilidade combobox/listbox. Preserve o clique normal, Enter, o clique central e o atalho F conforme o comportamento atual.
- Ao localizar, revele os ancestrais necessários, enquadre o item, recolha o painel e transfira o foco para o cartão. Não abra endereço nem janela privada. Mantenha o destaque até a próxima ação de navegação.
- Ao cancelar com Esc antes de localizar, restaure o foco e a visualização anterior. Limpar a consulta deve retirar os realces temporários. Se o item desaparecer durante a busca, atualize a seleção com segurança.
- Mantenha a pesquisa local e preserve as regras de abertura privada. Deixe filtros, histórico e busca aproximada para outra solicitação.

## Onde começar

Revise `BookmarkSearchPanel.tsx`, `BookmarkGraph` em `BookmarkMap.tsx`, `pathTo` em `browserBookmarks.ts`, `useBookmarkCamera.ts` e `BookmarkMap.css`. Reutilize o índice e identifique resultados por ID, inclusive quando os títulos coincidirem.

## Como verificar

Teste duas entradas homônimas em pastas diferentes, uma pasta recolhida, um link privado, um termo sem acento, uma consulta sem resultados e um resultado fora da área visível. Confira que localizar nunca chama a abertura de URLs, que Esc preserva o contexto e que os atalhos de abertura continuam funcionando.

## Validação e entrega

- Siga os padrões visuais e de tradução do projeto. Preserve a edição, o arraste e a abertura privada. Use dados fictícios nos testes e não altere os favoritos reais do usuário.
- Se houver configurações, grave valores válidos automaticamente, sem botões Salvar ou Aplicar. Serialize as gravações, mostre o andamento e só confirme após concluir. Em caso de erro, preserve o valor para nova tentativa.
- Adicione testes de regressão pertinentes. Execute `npm run build:newtab` e `node --test tests/newtab-bookmark-map.test.cjs tests/newtab-map-layout.test.cjs` na raiz. Confira a interface e informe qualquer verificação que não conseguir executar.
- Para publicar mudanças na extensão, incremente o terceiro número da versão vigente. Confira `manifest.json`, `package.json` e as duas versões de `package-lock.json` (raiz e `packages[""].version`). Valide os arquivos finais antes de publicar.
- Confira o remoto `https://github.com/thequerobin/super-extensao.git`. Faça commit apenas das mudanças desta etapa e publique em `origin/main` sem push forçado, conforme o AGENTS.md. Informe a versão, os testes, o commit e o estado do repositório. Se o push falhar, explique o motivo.
