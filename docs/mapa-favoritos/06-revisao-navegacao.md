# Etapa 6 — Revisão da navegação do mapa de favoritos

Implemente esta revisão na Super Extensão em `C:\Users\luizh\OneDrive\Documentos\super-extensao`. Leia o AGENTS.md, confira a versão vigente e preserve as alterações existentes. Este pedido substitui as orientações das etapas 1 e 2 sobre abertura simultânea e centralização automática. Preserve as demais funcionalidades.

## Problema observado

No Helium, em 1920 × 1080, abri **Tools → Education → Social** nessa ordem. São três pastas irmãs da raiz. Ao abrir Education, surgiu um espaço grande entre Stores e Tools. Ao abrir Social, Tools quase saiu pela borda inferior e o ponteiro ficou sobre Ecosystems, embora o clique tivesse sido em Social.

O objetivo é poder trocar de pasta sem precisar procurar de novo a linha que acabou de ser clicada. Também deve ser possível comparar várias pastas abertas sem desorganizar a coluna principal.

## 1. Separar a navegação comum da abertura simultânea

| Ação | Resultado esperado |
| --- | --- |
| Passar o ponteiro sobre uma pasta fechada | Mostrar uma prévia temporária sem mover a coluna de origem, alterar a seleção ou fechar ramos abertos. |
| Clicar em uma pasta fechada ou em prévia | Abrir a pasta, manter os ancestrais e recolher as irmãs abertas e seus descendentes. Preservar os ramos de outros níveis abertos explicitamente. |
| Ctrl + clique em uma pasta fechada | Abrir esse ramo junto aos demais e torná-lo ativo. Oferecer Ctrl + Enter como equivalente pelo teclado e indicar o atalho em uma dica acessível. |
| Clicar em uma pasta já aberta, com ou sem Ctrl | Recolher apenas esse ramo e seus descendentes. Se ele continha o foco, devolvê-lo à pasta recolhida. Evitar que a prévia reabra imediatamente sob o ponteiro parado. |
| Clicar em Raiz | Recolher todos os ramos, limpar prévias e retornar à visão inicial. |
| Pressionar Esc | Primeiro respeitar a camada ativa, como diálogo, editor, menu, busca ou prévia. Sem sobreposição, voltar um nível do caminho ativo. Na raiz sem ramos abertos, manter o fechamento do mapa. |
| Arrastar o fundo | Deslocar o mapa livremente sem mover favoritos ou acionar um clique ao soltar. |

Restrinja os novos atalhos a pastas. Preserve clique, clique central e modificadores nos links, abertura privada, setas do teclado, trilha clicável e menus. A prévia deve permitir atravessar o espaço entre colunas para alcançar os filhos.

## 2. Manter as pastas no lugar

- Preserve a ordem e o espaçamento regular das linhas da coluna principal. A altura de uma subárvore aberta não deve criar um buraco entre duas pastas da raiz.
- Posicione cada grupo de filhos perto do centro vertical da pasta de origem. Resolva colisões entre grupos na coluna de destino, preservando a ordem dos pais. Dê prioridade ao ramo ativo e aproveite o espaço acima e abaixo dele.
- Mantenha cada conexão identificável até a pasta de origem. Evite cruzar cartões, sobrepor grupos ou confundir linhas de ramos distintos. Se o conteúdo exceder a tela, permita alcançar todos os itens por deslocamento. Não comprima o texto nem esconda favoritos.
- Ao recolher um ramo, libere o espaço ocupado sem deslocar desnecessariamente os demais. Durante uma prévia, preserve as posições dos cartões já abertos.

## 3. Reduzir movimentos da câmera

- Centralize a visão inicial. Depois de um clique, mantenha a pasta acionada no mesmo ponto da tela enquanto o conteúdo relevante couber. Se precisar mover a câmera, desloque apenas o suficiente para revelar o alvo e os primeiros filhos, considerando cabeçalho, busca e controles.
- Se um grupo for maior que a área útil, priorize a pasta ativa e o início do grupo. Evite oscilações entre o foco do teclado e o acompanhamento do ponteiro. Um cartão que passar sob o cursor imóvel não deve disparar outra prévia.
- Preserve o deslocamento manual até nova ação que exija ajuste. Inclua um botão acessível **Centralizar mapa** que reposicione a árvore sem recolher ramos. Mantenha a ação **Localizar no mapa** capaz de revelar e focar o resultado.
- Respeite a sensibilidade configurada e a preferência de redução de movimento.

## 4. Diferenciar os ramos e limitar os cartões

Use contorno e contraste para distinguir o caminho ativo dos demais ramos abertos. Mantenha as pastas fechadas legíveis. Use conexão tracejada na prévia e contínua nas expansões por clique. Aproveite a cor personalizada de cada pasta nas conexões sem depender exclusivamente da cor.

Use as faixas abaixo como referência inicial em pixels CSS. Ajuste-as se os testes de legibilidade ou de janela estreita exigirem.

| Elemento | Largura sugerida |
| --- | ---: |
| Raiz | 80–120 px |
| Pasta principal | 180–260 px |
| Subpasta | 180–280 px |
| Favorito | 200–320 px |

Um único link de título longo não deve alargar todas as pastas para cerca de 550 px. Em colunas mistas, alinhe as entradas e calcule as conexões pelas bordas reais dos cartões. Reserve espaço para ícone, contador, seta e ações. Disponibilize o título completo por ponteiro e teclado quando houver reticências.

## Onde investigar

Os arquivos ficam em `newtab/src/plugins/widgets/bookmarkMap/`.

- Em `mapLayout.ts`, revise como `place` usa `nextBand` para empurrar a próxima pasta aberta para baixo. Separe a posição das linhas dos pais da distribuição dos grupos de filhos. Confira a medição de larguras e os caminhos das conexões.
- Em `BookmarkMap.tsx`, examine `BookmarkGraph`, `Branch`, `enter`, `collapseFolder`, os conjuntos de pastas abertas e em prévia, o foco e `cameraTarget`. Diferencie abertura por clique, teclado, busca e arraste.
- Em `useBookmarkCamera.ts` e `useBookmarkDrag.ts`, confira os limites da área útil, a rolagem das colunas longas e a distinção entre arrastar o fundo e mover itens.
- Em `BookmarkMap.css`, revise estados visuais, foco, dimensões e linhas. Reutilize os componentes e as traduções do projeto.

## Critérios de aceitação

Use uma árvore fictícia com pelo menos 15 pastas na raiz, um link de título longo e três pastas irmãs com tamanhos diferentes. Inclua uma pasta com mais de 48 itens. Não altere os favoritos reais do usuário.

1. **Troca comum.** Clique em Tools, Education e Social. Ao final, somente Social deve estar aberta entre as três. Com espaço suficiente, o centro da linha clicada deve permanecer no mesmo ponto da tela, admitindo até 2 px de arredondamento. O ponteiro parado não deve ativar outra pasta.
2. **Comparação.** Abra Tools, depois Ctrl + clique em Education e em Social. As três devem continuar abertas. Confira que a distância entre linhas consecutivas da raiz permanece regular, que os grupos não se sobrepõem e que as conexões indicam claramente a origem. Recolha Education e confirme que Tools e Social permanecem abertas.
3. **Profundidade.** Abra três níveis, alterne entre duas subpastas irmãs, use Esc e volte pela trilha. Confira o destino do foco e teste Ctrl + Enter. Clicar em Raiz deve restaurar a visão inicial.
4. **Prévia e arraste.** Passe o ponteiro por várias pastas, entre em uma prévia e volte. Arraste o fundo e depois um item fictício entre ramos. Verifique que uma ação não dispara a outra.
5. **Telas e limites.** Confira 1920 × 1080, 1366 × 768 e uma janela estreita. Repita com uma coluna longa, título extenso, contador de quatro dígitos e busca aberta. Teste Centralizar mapa e confirme que ainda é possível alcançar o último item.
6. **Regressões.** Verifique localização pela busca, cancelamento com Esc, abertura de links privados, personalização, contadores, edição e remoção externa de uma pasta aberta. Não deixe o foco preso em um item removido.

## Validação e publicação

- Acrescente testes de regressão em `tests/newtab-map-layout.test.cjs` e `tests/newtab-bookmark-map.test.cjs`. Atualize expectativas antigas de abertura simultânea para exercitar Ctrl + clique, mantendo a cobertura de vários ramos.
- Execute `npm run build:newtab` e `node --test tests/newtab-bookmark-map.test.cjs tests/newtab-map-layout.test.cjs`. Confira a interface na versão efetivamente carregada e registre o resultado dos dois cenários de três pastas. Informe limitações de validação.
- Mantenha a gravação automática das configurações conforme o AGENTS.md. Não adicione botões Salvar ou Aplicar. A expansão das pastas permanece temporária por sessão.
- Antes de publicar a alteração da extensão, incremente o terceiro número da versão vigente e confira `manifest.json`, `package.json` e as duas versões em `package-lock.json`, na raiz e em `packages[""].version`.
- Confira o remoto `https://github.com/thequerobin/super-extensao.git`. Faça commit das mudanças desta etapa e push para `origin/main` sem forçar. Informe a versão, os testes, o commit e o estado do repositório. Se a publicação falhar, explique o motivo.
