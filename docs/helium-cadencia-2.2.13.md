# Cadência do mapa de favoritos no Helium, versão 2.2.13

## Diagnóstico

O controle com uma página vazia em janela visível mediu 55,22 FPS e p95 de 18,1 ms. Um quadrado em movimento atingiu 56,65 FPS e 18,2 ms. Ambos usaram o Helium instalado, um perfil temporário e a cadência padrão. O Windows apresentou uma única área de trabalho ativa de 1920 × 1080. Os adaptadores relataram frequências diferentes, por isso a comparação usa os intervalos observados no navegador.

A extensão recebe oportunidades de animação por [requestAnimationFrame](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame). O [código do Chromium para Windows](https://chromium.googlesource.com/chromium/src/+/lkgr/ui/gl/vsync_thread_win.cc) mostra como o navegador aguarda a sincronização do monitor. Os controles apontam para a cadência do navegador no ambiente testado. Eles não permitem isolar a contribuição do driver, do monitor ou do Windows.

## Alteração da extensão

A cada quadro com movimento do ponteiro, o mapa gravava duas propriedades CSS herdáveis no diálogo inteiro e no papel de parede. Agora a gravação fica no papel de parede e no visualizador da capa do álbum, quando aberto. O teste verifica o deslocamento do visualizador, o retorno ao centro e a ausência da gravação no diálogo. O benchmark observa as mutações do papel de parede e valida a posição final.

## Configuração padrão

| Modo | FPS em repouso | FPS em movimento | p95 em movimento | Estilos em 2.2.12 → 2.2.13 | Tarefas em 2.2.12 → 2.2.13 |
|---|---:|---:|---:|---:|---:|
| TypeScript | 56,525 | 56,810 | 18,1 ms | 167,5 → 86 ms | 603 → 539 ms |
| Blood nas colunas | 56,400 | 56,755 | 18,1 ms | 165,5 → 81,5 ms | 607 → 527 ms |
| Blood integral | 56,495 | 56,850 | 18,1 ms | 163,5 → 83 ms | 592 → 517 ms |

O custo mediano dos estilos caiu 48,7%, 50,8% e 49,2%, respectivamente. O tempo de script subiu de 126 para 139 ms, de 124 para 132,5 ms e de 129 para 136 ms por sequência. Houve redução no tempo total de tarefas nos três modos. O p95 em repouso ficou entre 18,10 e 18,35 ms nas medianas por modo. A cadência em movimento continuou semelhante à registrada antes da otimização.

## Controle com DirectComposition desativado e GPU ativa

| Modo | FPS mediano | p95 mediano | Blocos com as duas metas | Sequências com as duas metas |
|---|---:|---:|---:|---:|
| TypeScript | 60,00 | 16,70 ms | 4/6 | 17/30 |
| Blood nas colunas | 60,00 | 16,70 ms | 6/6 | 20/30 |
| Blood integral | 60,00 | 16,75 ms | 3/6 | 14/30 |

Todas as 90 sequências registraram 60,00 FPS na precisão do benchmark. Nos dez casos restantes de Blood nas colunas o p95 foi de 16,8 ms. A diferença é pequena e não demonstra superioridade do algoritmo. Mantive o modo Blood nas colunas. A opção de inicialização é externa à extensão e não foi persistida. O piloto em 2.2.12 com essa mesma opção já indicava 60 FPS. O ganho de cadência depende da configuração gráfica.

As 180 sequências das duas campanhas mantiveram a geometria da referência, as mesmas 36 linhas finais e a mesma posição de rolagem. Nenhuma tentativa HTTP externa foi registrada durante a abertura.

## Verificação independente com o DevTools

Em mais um perfil por configuração, com Blood nas colunas, registrei eventos com Tracing.start nas categorias `disabled-by-default-devtools.timeline.frame,benchmark` durante as cinco sequências. Calculei os intervalos entre timestamps sucessivos do mesmo evento e thread. As duas capturas ficaram fora das medianas da campanha.

| Evento do Chromium | p95 padrão | p95 sem DirectComposition |
|---|---:|---:|
| BeginFrame | 18,116 ms | 16,667 ms |
| DrawFrame | 18,333 ms | 18,151 ms |
| Display::FrameDisplayed | 18,118 ms | 16,667 ms |

A diferença já aparece no início do quadro. A última linha usa os eventos de apresentação registrados pelo navegador, sem medição física do painel. O intervalo entre as chamadas de desenho continua variável. Não há garantia de cumprimento do prazo em cada quadro.

## Protocolo

- Helium, Chromium 159.0.8154.112, janela normal de 1280 × 720, escala 1. A GPU identificada pelo DevTools foi a NVIDIA GeForce RTX 4050 Laptop GPU via ANGLE Direct3D 11, com composição e rasterização habilitadas.
- Uma campanha com a configuração padrão e outra com a opção temporária `--disable-direct-composition`. A segunda serve para diagnóstico. A opção não é adicionada à extensão nem aos atalhos do navegador.
- Cada campanha usou seis blocos com todas as ordens dos três modos. Cada perfil recebeu a mesma resposta simulada com 10 mil favoritos e o mesmo fundo. Após 30 quadros de preparação, foram medidos 180 intervalos em repouso. Na rolagem houve um aquecimento e cinco sequências de 90 quadros com deslocamentos de 180 px e 16 eventos de ponteiro por quadro.
- O FPS usa o tempo total dos 90 intervalos. O p95 usa o 86º intervalo em ordem crescente. Cada perfil contribui com a mediana das cinco sequências, seguida pela mediana dos seis blocos. As medidas em repouso são independentes. A referência [2.2.12](helium-visivel-2.2.12.md) usou a mesma rolagem sem a etapa de repouso.
- Os tempos de estilo e tarefas são acumulados pelo DevTools por sequência de 90 quadros. Não representam latência de um quadro. As campanhas são sequenciais e as diferenças pequenas devem ser interpretadas com cautela.

## Reprodução

Com Playwright disponível ao Node, execute a partir da raiz no PowerShell.

```powershell
$env:CHROMIUM_PATH = "$HOME/AppData/Local/imput/Helium/Application/chrome.exe"
node scripts/benchmark-blood-ci.cjs --visible --require-gpu --cadence
node scripts/benchmark-blood-ci.cjs --visible --require-gpu --cadence --disable-direct-composition
```

Os dados brutos locais ficam em `work/visible/cadence` e `work/visible/cadence/no-dcomp`. O [CSV consolidado](helium-cadencia-2.2.13.csv) repete a medida de repouso de cada perfil nas cinco linhas correspondentes.

## Validação

Passaram 1.000 de 1.000 testes com concorrência 2 em 83,18 s. O pico agregado amostrado foi 723 MiB e o processo do mapa atingiu 337 MiB. A integridade dos 84 arquivos e a verificação de origens passaram. Um perfil adicional do Helium com degradê confirmou a transformação do papel de parede em movimento.
