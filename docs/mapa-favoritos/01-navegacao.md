# Etapa 1 de 5 — Navegação contínua entre pastas

Implemente esta etapa do mapa de favoritos da Super Extensão. Trabalhe no repositório local `C:\Users\luizh\OneDrive\Documentos\super-extensao`. Leia o AGENTS.md e confira o estado atual da branch main. Este pedido é independente do histórico de outros chats. Preserve as mudanças já existentes e limite o trabalho a esta etapa.

O código do mapa fica em `newtab/src/plugins/widgets/bookmarkMap/`.

## Objetivo

Ao entrar em uma subpasta, mantenha o caminho visível na própria árvore. Hoje o usuário pode perder a referência das pastas anteriores e precisar consultar a trilha no canto.

## Comportamento esperado

- Em uma árvore de exemplo, clicar em **Projetos → Site → Design** deve manter os três níveis conectados e exibir os filhos de Design. Preserve a trilha clicável e destaque o caminho ativo sem prejudicar a leitura dos demais ramos.
- Diferencie a prévia ao passar o mouse da expansão por clique. Sair com o ponteiro deve desfazer apenas a prévia. Permita manter dois ramos abertos e recolher um deles sem fechar o outro. Clicar em um ancestral na trilha deve voltar até ele.
- Evite que ramos paralelos se sobreponham. Se faltar espaço, mantenha a pasta ativa e seus filhos acessíveis por deslocamento. Respeite a preferência de redução de movimento.
- Guarde as expansões apenas durante a sessão do mapa. Se uma pasta mudar de lugar ou for excluída, reconcilie os identificadores com a árvore atual.

## Onde começar

Examine `BookmarkGraph` e `Branch` em `BookmarkMap.tsx`, o cálculo de colunas e conexões em `mapLayout.ts` e a interação entre `useBookmarkCamera.ts` e `useBookmarkDrag.ts`. Preserve os corredores de movimento do ponteiro entre colunas. Deixe a revisão geral das larguras para a etapa 2.

## Como verificar

Teste três níveis, duas pastas irmãs abertas com muitos filhos, uma pasta vazia e a remoção externa da pasta ativa. Verifique que é possível sair da prévia, voltar pela trilha e arrastar entre pastas sem colapsar o destino. Confira a navegação com teclado e o foco após recolher um ramo.

## Validação e entrega

- Siga os padrões visuais e de tradução do projeto. Preserve a edição, o arraste e a abertura privada. Use dados fictícios nos testes e não altere os favoritos reais do usuário.
- Se houver configurações, grave valores válidos automaticamente, sem botões Salvar ou Aplicar. Serialize as gravações, mostre o andamento e só confirme após concluir. Em caso de erro, preserve o valor para nova tentativa.
- Adicione testes de regressão pertinentes. Execute `npm run build:newtab` e `node --test tests/newtab-bookmark-map.test.cjs tests/newtab-map-layout.test.cjs` na raiz. Confira a interface e informe qualquer verificação que não conseguir executar.
- Para publicar mudanças na extensão, incremente o terceiro número da versão vigente. Confira `manifest.json`, `package.json` e as duas versões de `package-lock.json` (raiz e `packages[""].version`). Valide os arquivos finais antes de publicar.
- Confira o remoto `https://github.com/thequerobin/super-extensao.git`. Faça commit apenas das mudanças desta etapa e publique em `origin/main` sem push forçado, conforme o AGENTS.md. Informe a versão, os testes, o commit e o estado do repositório. Se o push falhar, explique o motivo.
