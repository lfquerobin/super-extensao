# Mapa de favoritos no Helium com janela visível

## Divergência nos testes paralelos

Oito processos independentes executaram o mesmo teste do mapa simultaneamente. Um falhou na comparação com `null` depois da exclusão da pasta 4. O diagnóstico compacto identificou `BUTTON#4`. O registro histórico de esgotamento de memória não preservou a primeira asserção, então não é possível atribuir aquele episódio com certeza à mesma linha.

O teste esperava 115 ms a partir do clique. O evento `bookmarks.onRemoved` agenda uma leitura após 55 ms. Ao remover a pasta, essa leitura também elimina o estilo órfão. O evento [storage.onChanged](https://developer.chrome.com/docs/extensions/reference/api/storage#event-onChanged) invalida a leitura em andamento e reinicia a espera de 55 ms. O diálogo já pode ter fechado enquanto a árvore exibida ainda contém a pasta.

Em uma rodada de diagnóstico, liberei a primeira leitura controlada pela API simulada e verifiquei a tela logo depois. A pasta ainda aparecia em 8/8 processos. Em outra rodada, contei as leituras até a atualização da tela. Cada exclusão simples exigiu uma leitura e cada pasta personalizada exigiu duas. A atualização da pasta foi observada entre 113,5 e 136,3 ms após o processamento do clique, com amostragem a cada 10 ms.

O [teste corrigido](../tests/newtab-bookmark-map.test.cjs) verifica a exclusão na API simulada e aguarda uma nova leitura e a remoção do botão no DOM, processando atualizações com [act do React](https://react.dev/reference/react/act). O limite de cinco segundos serve para detectar travamentos. Permanecem as verificações de clique duplo, cancelamento, falha da API, estilo e navegação. A rodada final sem instrumentação passou em 8/8 processos.

A suíte completa com dois processos de teste simultâneos passou em 1.000/1.000 testes em 83,06 s. O pico agregado amostrado a cada 100 ms foi de 725 MiB de RSS, incluindo o coordenador. O processo do mapa atingiu 337 MiB. A verificação de integridade validou 84 arquivos e os quatro campos de versão conferem em 2.2.12.

## Resultados com a janela visível

| Modo | FPS mediano | Faixa por bloco em FPS | p95 mediano | Faixa do p95 por bloco |
|---|---:|---:|---:|---:|
| TypeScript | 56,850 | 56,53–56,93 | 18,1 ms | 18,1–18,2 ms |
| Blood nas colunas | 56,865 | 56,62–56,98 | 18,1 ms | 18,1–18,1 ms |
| Blood integral | 56,885 | 56,75–56,90 | 18,1 ms | 18,1–18,1 ms |

Cada modo Blood superou TypeScript em FPS em cinco dos seis blocos. A mediana das diferenças percentuais pareadas foi de +0,07% nos dois casos. O p95 empatou em cinco blocos e caiu 0,1 ms no sexto. A vantagem em FPS foi menor que a variação entre blocos do mesmo modo. Mantive Blood nas colunas como padrão.

Os 18 perfis produziram a mesma geometria, com 36 linhas finais, de 382 a 417, e rolagem final de 16.520 px. O [CSV das 90 sequências](helium-visivel-2.2.12.csv) registra a posição de cada modo em cada bloco. Os dados da [campanha sem janela](helium-memoria-2.2.12.md) continuam separados.

## Como foi medido

Helium para Windows, Chromium 159.0.8154.112, extensão 2.2.12, perfil descartável a cada execução e fundo padrão. A inspeção via DevTools confirmou NVIDIA GeForce RTX 4050 Laptop GPU, ANGLE Direct3D 11, composição e rasterização aceleradas. A janela estava em estado normal com área de conteúdo de 1280 × 720 e escala 1. O ensaio verifica o estado da janela antes do movimento e rejeita sequências em que a página fica oculta.

Cada bloco alterna a ordem dos três modos. As seis permutações cobrem cada posição duas vezes por modo. Cada perfil usa 10 mil favoritos sintéticos, um aquecimento e cinco sequências de 90 quadros com rolagem e 16 eventos de ponteiro por quadro. A campanha rodou separada dos testes paralelos.

O FPS mede a cadência dos callbacks de [requestAnimationFrame](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame). O p95 é o 86º intervalo em ordem crescente entre os 90 de cada sequência. Ambos os resultados usam a mediana das cinco sequências por perfil e depois a mediana entre os seis blocos. A medição não conta diretamente os quadros apresentados pelo monitor.

## Reprodução

Com Playwright disponível ao Node, execute na raiz do projeto em PowerShell. A campanha visível grava em `work/visible` e preserva os resultados anteriores sem janela.

```powershell
$env:CHROMIUM_PATH = "$HOME/AppData/Local/imput/Helium/Application/chrome.exe"
node scripts/benchmark-blood-ci.cjs --visible --require-gpu
node scripts/measure-test-memory.cjs
```
