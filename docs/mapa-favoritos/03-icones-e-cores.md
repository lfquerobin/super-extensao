# Etapa 3 de 5 — Ícones e cores por pasta

Implemente esta etapa do mapa de favoritos da Super Extensão. Trabalhe no repositório local `C:\Users\luizh\OneDrive\Documentos\super-extensao`. Leia o AGENTS.md e confira o estado atual da branch main. Este pedido é independente do histórico de outros chats. Preserve as mudanças já existentes e limite o trabalho a esta etapa.

O código do mapa fica em `newtab/src/plugins/widgets/bookmarkMap/`.

## Objetivo

Permita reconhecer categorias rapidamente sem perder o visual discreto do mapa. Uma pasta de estudos pode usar um livro azul e uma de trabalho, uma maleta laranja.

## Comportamento esperado

- Acrescente **Aparência da pasta** às ações da pasta. Ofereça uma seleção pequena de ícones vetoriais já disponíveis no projeto e uma paleta com nomes acessíveis. Permita mudar ícone e cor de forma independente e restaurar o padrão.
- Aplique a cor ao ícone e, de forma sutil, à conexão que chega à pasta. Mantenha os cartões escuros, os favicons dos sites e as indicações de seleção, privacidade e arraste. Não dependa apenas da cor para comunicar estado.
- Mantenha a aparência atual nas pastas sem personalização. Não altere o título, a ordem ou a URL dos favoritos. Não propague a personalização aos descendentes.
- Use armazenamento local da extensão por identificador estável da pasta. Preserve a escolha após renomear ou mover a pasta e reflita alterações nas outras guias. Limpe preferências órfãs somente após confirmar a remoção.

## Onde começar

Confira `BookmarkMap.tsx`, `bookmarkPresentation.tsx`, `BookmarkMap.css` e os padrões de gravação em `browserBookmarks.ts`. Reutilize o componente de ícones e o mecanismo de gravação automática. Restrinja os valores aceitos aos ícones e cores oferecidos.

## Como verificar

Personalize duas pastas de mesmo nome, mova e renomeie uma delas e reabra o mapa. Teste restauração, teclado, contraste, mudanças rápidas de cor e ícone e uma falha simulada de gravação seguida de nova tentativa. Confirme que nenhuma preferência sobrescreve a outra.

## Validação e entrega

- Siga os padrões visuais e de tradução do projeto. Preserve a edição, o arraste e a abertura privada. Use dados fictícios nos testes e não altere os favoritos reais do usuário.
- Se houver configurações, grave valores válidos automaticamente, sem botões Salvar ou Aplicar. Serialize as gravações, mostre o andamento e só confirme após concluir. Em caso de erro, preserve o valor para nova tentativa.
- Adicione testes de regressão pertinentes. Execute `npm run build:newtab` e `node --test tests/newtab-bookmark-map.test.cjs tests/newtab-map-layout.test.cjs` na raiz. Confira a interface e informe qualquer verificação que não conseguir executar.
- Para publicar mudanças na extensão, incremente o terceiro número da versão vigente. Confira `manifest.json`, `package.json` e as duas versões de `package-lock.json` (raiz e `packages[""].version`). Valide os arquivos finais antes de publicar.
- Confira o remoto `https://github.com/thequerobin/super-extensao.git`. Faça commit apenas das mudanças desta etapa e publique em `origin/main` sem push forçado, conforme o AGENTS.md. Informe a versão, os testes, o commit e o estado do repositório. Se o push falhar, explique o motivo.
