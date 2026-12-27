# Mapa de favoritos • desempenho da versão 2.2.12

## Decisão

Manter Blood no recorte de colunas e TypeScript como alternativa automática. O maior ganho veio de reduzir o trabalho do navegador por quadro. No teste final com o fundo padrão, as três opções de cálculo ficaram a 1,11 FPS ou menos umas das outras. Não há evidência suficiente para ampliar o uso de WASM.

## Medições após cada alteração

Chromium 141.0.7390.37 headless em Docker com Playwright 1.56.1, perfil limpo por execução e rede externa desativada. A árvore sintética de 10 mil favoritos percorreu os componentes reais da extensão instalada. A referência foi o bundle local 2.2.11, já com a otimização anterior da geometria. Cada linha é uma mediana de cinco sequências de 90 quadros, após uma sequência de aquecimento. Cada quadro avançou 180 px e recebeu 16 eventos de ponteiro. O p95 é a mediana dos percentis por sequência, em ms. Estilos, layout e script são tempos totais por sequência em ms, obtidos pelo protocolo DevTools.

| Alteração cumulativa | Modo | FPS | p95 | Estilos | Layout | Script |
|---|---|---:|---:|---:|---:|---:|
| Referência | Blood colunas | 45,38 | 50,0 | 873 | 264 | 226 |
| Referência | TypeScript | 43,90 | 50,0 | 953 | 283 | 235 |
| Menus sob demanda | Blood colunas | 50,00 | 33,4 | 254 | 108 | 156 |
| Menus sob demanda | TypeScript | 49,55 | 33,4 | 268 | 124 | 153 |
| Isolamento das variáveis CSS | Blood colunas | 50,47 | 33,4 | 97 | 97 | 147 |
| Isolamento das variáveis CSS | TypeScript | 52,43 | 33,4 | 99 | 99 | 149 |
| Fundo uniforme estático | Blood colunas | 55,11 | 33,3 | 84 | 97 | 152 |
| Fundo uniforme estático | TypeScript | 55,11 | 33,3 | 85 | 100 | 153 |
| Experimento com will-change | Blood colunas | 55,67 | 33,3 | 86 | 103 | 154 |
| Experimento com will-change | TypeScript | 56,25 | 33,3 | 87 | 100 | 154 |
| Final sem will-change | Blood colunas | 54,00 | 33,4 | 84 | 96 | 155 |
| Final sem will-change | TypeScript | 54,55 | 33,3 | 81 | 99 | 155 |
| Final sem will-change | Blood integral | 55,11 | 33,3 | 86 | 95 | 151 |

1. A lista virtualizada criava controles e ícones de edição, privacidade, movimentação e remoção para cada linha montada. Agora mantém os menus das linhas com foco, sob o ponteiro ou com ações abertas. A leitura do DOM após coleta caiu de 1.624 para 544 nós. As linhas visíveis e os favoritos selecionados continuam montados.
2. O deslocamento do papel de parede mudava duas propriedades CSS herdadas em toda a árvore de favoritos. O contêiner do mapa agora define valores locais constantes. A capa ampliada e o papel de parede continuam recebendo os deslocamentos.
3. Uma cor sólida e um degradê com extremos iguais não mudam visualmente durante a translação. O navegador pode deixar o fundo parado nesses casos. Imagens, gradientes com cores diferentes e capas de álbum mantêm o movimento.
4. A indicação de rolagem antecipada ao navegador com will-change não melhorou o p95 nem o custo de estilos e layout de forma consistente. Foi retirada para evitar reservar recursos sem benefício demonstrado.

## Controle com fundo em movimento

O teste adicional usa um degradê com duas cores. O Chromium confirmou o deslocamento do fundo antes e depois. Para esse controle, a cópia anterior usa main.js e main.css guardados no início da revisão e o mesmo manifesto da versão final.

| Modo | FPS antes | FPS depois | p95 antes | p95 depois | Estilos antes | Estilos depois |
|---|---:|---:|---:|---:|---:|---:|
| Blood colunas | 42,52 | 51,92 | 50,0 | 33,4 | 896 | 97 |
| TypeScript | 44,26 | 51,43 | 50,0 | 33,4 | 895 | 99 |

Os [dados das 85 sequências](mapa-desempenho-2.2.12.csv) incluem as etapas base, menus, scope, solid, layer e final na ordem da primeira tabela. As séries old-gradient e new-gradient correspondem ao controle. A geometria final, os 36 links de 382 a 417, a rolagem de 16.520 px e as 90 atualizações de posição coincidiram em todas as execuções. Não houve requisições HTTP externas registradas na abertura. A validação nativa também exercitou menus por ponteiro, foco e Tab com 80 links reais criados no perfil descartável.

O p95 de aproximadamente 33 ms ainda representa dois intervalos de atualização a 60 Hz. O navegador sem janela não substitui uma medição em equipamento de uso diário com aceleração gráfica. Uma próxima investigação deve separar pintura e composição com papéis de parede fotográficos.

## Reprodução

Com Playwright disponível no NODE_PATH e CHROMIUM_PATH apontando para um Chromium que carrega extensões, execute os comandos na raiz em um ambiente sem BLOOD_MAP_MODE ou BLOOD_MAP_OFF previamente definidos.

~~~powershell
node scripts/measure-newtab.cjs --map --motion
$env:BLOOD_MAP_OFF = "1"
node scripts/measure-newtab.cjs --map --motion
Remove-Item Env:BLOOD_MAP_OFF
$env:BLOOD_MAP_MODE = "all"
node scripts/measure-newtab.cjs --map --motion
Remove-Item Env:BLOOD_MAP_MODE
~~~

Acrescente --gradient para medir um fundo móvel com duas cores. O script registra o modo efetivamente carregado e verifica o movimento do degradê. Para uma campanha mais longa com seis ordens balanceadas, use node scripts/benchmark-blood-ci.cjs. O benchmark sintético não mede latência de entrada física, uso total de GPU ou desempenho em todos os monitores.

## Testes e limites

A suíte completa passou em série, com 999 testes em 160,4 s, sem cancelamentos ou pulos. A execução paralela anterior registrou falhas de alocação de memória e uma repetição isolada excedeu o tempo limite. A causa do pico de memória no ambiente de testes não foi determinada. O teste do mapa voltou a passar tanto na suíte em série quanto isoladamente, em 16,6 e 17,9 s. Também passaram as 78 auditorias de mapa, nova guia e Spotify, o roteiro nativo da nova guia, as verificações de integridade e a validação de componentes. Não houve publicação.
