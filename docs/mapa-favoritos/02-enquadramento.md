# Etapa 2 de 5 — Centralização e largura dos cartões

Implemente esta etapa do mapa de favoritos da Super Extensão. Trabalhe no repositório local `C:\Users\luizh\OneDrive\Documentos\super-extensao`. Leia o AGENTS.md e confira o estado atual da branch main. Este pedido é independente do histórico de outros chats. Preserve as mudanças já existentes e limite o trabalho a esta etapa.

O código do mapa fica em `newtab/src/plugins/widgets/bookmarkMap/`.

## Objetivo

Aproveite o espaço horizontal disponível. Na tela de 1920 × 1080, uma pasta com um único link ficou à esquerda do centro. Em outra pasta, um nome foi cortado apesar da área livre à direita.

## Comportamento esperado

- Calcule os limites da árvore visível, incluindo cartões e conexões. Quando couber, centralize o conjunto na área útil, descontando cabeçalho e controles que possam cobrir os itens. Evite fixar a raiz em uma fração constante da tela.
- Dimensione cada coluna pelo maior título medido, reservando espaço para ícones, ações, setas e contadores quando existirem. Use largura uniforme dentro de cada coluna. Distribua o espaço livre antes de truncar.
- Para títulos extremos, limite a largura e ofereça o nome completo ao passar o mouse e ao focar pelo teclado. Não diminua a fonte para acomodar a árvore.
- Quando o conjunto ultrapassar a tela, priorize o ramo ativo e mantenha o restante acessível. Evite saltos durante prévias, arraste e deslocamento manual. Recalcule ao redimensionar.

## Onde começar

Revise `mapLayout.ts` (origem, limites e medição), `BookmarkMap.tsx`, `BookmarkMap.css` e `useBookmarkCamera.ts`. Verifique se a largura calculada corresponde à área de texto real após o zoom. Preserve a sensibilidade configurada e a rolagem de colunas longas.

## Como verificar

Compare 1920 × 1080, 1366 × 768 e uma janela estreita. Use uma pasta com um link, outra com seis títulos de tamanhos variados e outra com mais de 48 itens. Teste com a busca aberta e fechada. Cubra por testes a centralização quando há espaço, o alinhamento das linhas e a visibilidade do item ativo quando a árvore excede a tela.

## Validação e entrega

- Siga os padrões visuais e de tradução do projeto. Preserve a edição, o arraste e a abertura privada. Use dados fictícios nos testes e não altere os favoritos reais do usuário.
- Se houver configurações, grave valores válidos automaticamente, sem botões Salvar ou Aplicar. Serialize as gravações, mostre o andamento e só confirme após concluir. Em caso de erro, preserve o valor para nova tentativa.
- Adicione testes de regressão pertinentes. Execute `npm run build:newtab` e `node --test tests/newtab-bookmark-map.test.cjs tests/newtab-map-layout.test.cjs` na raiz. Confira a interface e informe qualquer verificação que não conseguir executar.
- Para publicar mudanças na extensão, incremente o terceiro número da versão vigente. Confira `manifest.json`, `package.json` e as duas versões de `package-lock.json` (raiz e `packages[""].version`). Valide os arquivos finais antes de publicar.
- Confira o remoto `https://github.com/thequerobin/super-extensao.git`. Faça commit apenas das mudanças desta etapa e publique em `origin/main` sem push forçado, conforme o AGENTS.md. Informe a versão, os testes, o commit e o estado do repositório. Se o push falhar, explique o motivo.
