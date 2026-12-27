# Memória dos testes e mapa no Helium 0.23.4.1

A extensão avaliada é a 2.2.12. A revisão alterou a instrumentação e as verificações dos testes. Os arquivos instalados da extensão permaneceram iguais aos da rodada anterior.

## Pico de memória

O registro anterior do teste de favoritos mostrava falha ao alocar um ArrayBuffer. Outros processos falharam ao alocar memória ou iniciar logo em seguida. O log original não identificou a primeira asserção que falhou.

Reproduzi uma causa desse comportamento em uma cópia em memória do teste. Depois de localizar o favorito 409 numa árvore de 400 links, forcei uma divergência entre o botão com foco e o valor nulo. A comparação de identidade falhou como esperado. O problema estava na geração da mensagem de erro. O elemento do JSDOM contém referências internas à árvore do React, que o formatador de diferenças tenta percorrer.

| Ensaio com a mesma falha deliberada | RSS antes da comparação | Maior RSS observado | Desfecho |
|---|---:|---:|---|
| Comparação padrão | 304 MiB | 774 MiB | Monitor interrompeu o processo ao cruzar o limite de 768 MiB |
| Diagnóstico compacto | 302 MiB | 302 MiB | Falha reportada com BUTTON#409, valor esperado e linha do teste |

O monitor externo amostrou a memória residente a cada 40 ms. A primeira medição é um limite inferior. A interrupção evitou esgotar a memória da máquina. O limite foi usado apenas na reprodução e não foi adicionado à suíte. A comparação original permanece no arquivo em disco.

O auxiliar em tests/helpers/dom-assert.cjs mantém a igualdade estrita por identidade. Se um dos valores divergentes for um nó, inclui o tipo e o identificador no erro, sem anexar o objeto vivo. Valores comuns continuam usando a asserção estrita do Node. O teste de regressão verifica dois objetos distintos com o mesmo rótulo, ausência de nó, NaN e zeros com sinais diferentes. Essa correção limita a memória do diagnóstico. Não permite concluir por que uma comparação teria divergido na rodada histórica.

Para medir a suíte, rode `node scripts/measure-test-memory.cjs`. O comando mantém dois arquivos em execução simultânea. É possível passar arquivos individuais como argumentos. O relatório em work/test-memory-*/summary.json separa os picos individuais fornecidos pelo sistema e a estimativa da soma dos processos Node amostrados a cada 100 ms. A soma inclui o coordenador, pode contar páginas compartilhadas mais de uma vez e pode perder picos breves. O uso do navegador não faz parte dessa soma.

### Duas execuções completas após a correção

| Execução | Testes aprovados | Tempo | Pico combinado estimado | Pico do mapa | Maior pico individual |
|---|---:|---:|---:|---:|---:|
| Primeira | 1.000 de 1.000 | 92,4 s | 727 MiB | 336 MiB | VPN 493 MiB |
| Segunda | 1.000 de 1.000 | 91,1 s | 726 MiB | 323 MiB | VPN 492 MiB |

Todos os processos monitorados registraram o encerramento. Não houve testes cancelados ou ignorados. A suíte manteve a concorrência original e os limites de memória padrão. O pico da suíte inteira não é diretamente comparável ao do ensaio de falha, que mediu um processo isolado.

## Ambiente do navegador

- Helium 0.23.4.1, Chromium 159.0.8154.112 para Windows, Playwright 1.56.1, Node 24.24.0.
- AMD Ryzen 7 7735HS, NVIDIA GeForce RTX 4050 Laptop GPU, driver 32.0.16.2147, ANGLE com Direct3D 11.
- Execução sem janela em perfil descartável por rodada. Nenhuma preferência do navegador pessoal foi alterada. A cada abertura, SystemInfo.getInfo confirmou o renderizador e os estados ativos de composição e rasterização. A opção --require-gpu interrompe a medição se o navegador indicar um renderizador de software ou se uma das duas etapas estiver desabilitada.
- Seis blocos com as seis permutações dos três modos. Cada modo ocupou cada posição duas vezes. Cada execução incluiu uma sequência de aquecimento e cinco sequências de 90 quadros, com 16 eventos de ponteiro por quadro, em uma árvore sintética de 10 mil favoritos. O p95 é a mediana dos p95 por sequência em cada execução, seguida pela mediana dos seis blocos.
- Os FPS medem os intervalos entre callbacks de requestAnimationFrame. A taxa de atualização do painel físico e a latência de entrada não foram medidas. Parte da campanha coincidiu com diagnósticos de memória e com testes paralelos. Os valores não devem ser comparados diretamente aos do Chromium 141 em Docker da revisão anterior.

## Resultado com o fundo padrão

| Modo | FPS mediano | Faixa de FPS por bloco | p50 | p95 | Script | Estilos | Layout |
|---|---:|---:|---:|---:|---:|---:|---:|
| TypeScript | 56,800 | 56,55 a 56,90 | 17,6 ms | 18,1 ms | 144 ms | 181,5 ms | 39 ms |
| Blood nas colunas | 56,665 | 56,59 a 56,87 | 17,6 ms | 18,1 ms | 147 ms | 189 ms | 40 ms |
| Blood integral | 56,710 | 56,46 a 56,91 | 17,6 ms | 18,1 ms | 133,5 ms | 167 ms | 36,5 ms |

Script, recálculo de estilos e layout são totais por sequência de 90 quadros. As faixas representam as medianas de cada bloco. Os 18 perfis concluíram a comparação. O modo integral teve menos tempo de script que o TypeScript em quatro dos seis blocos, porém mais FPS em apenas dois. O modo de colunas superou TypeScript em FPS em um bloco e empatou em outro. A maior diferença entre as medianas de FPS foi 0,135. Não há vantagem de fluidez consistente para justificar trocar o modo padrão.

Os três modos terminaram com os mesmos 36 links de 382 a 417, rolagem de 16.520 px e o mesmo hash da geometria. A contagem global de nós reportada por DevTools oscilou entre execuções. Ela inclui mais elementos que as linhas visíveis e não foi usada como critério de paridade.

## Controle com fundo em movimento

Depois de encerrar os testes paralelos, executei um perfil adicional por modo, com cinco sequências cada. O navegador confirmou a transformação do degradê nos três perfis. Blood integral atingiu 56,80 FPS, TypeScript 56,66 FPS e Blood nas colunas 56,72 FPS. Os três tiveram p95 de 18,1 ms. Este controle é mais curto que a campanha principal e usa outro fundo.

O [CSV com as 105 sequências](helium-memoria-2.2.12.csv) preserva a ordem de execução e os tempos. As 90 sequências com fundo padrão aparecem como default e as 15 com degradê como gradient. Nenhuma origem HTTP externa foi registrada na medição de abertura dos perfis.

## Reprodução

Use Playwright 1.56.1 disponível para o Node e o binário instalado do Helium. Execute a partir da raiz no PowerShell. A campanha cria perfis temporários e escreve dados em work. O segundo comando de benchmark mede o degradê no modo padrão. Para testar também TypeScript e Blood integral individualmente, selecione BLOOD_MAP_OFF=1 ou BLOOD_MAP_MODE=all em execuções separadas, removendo a outra variável.

~~~powershell
node scripts/measure-test-memory.cjs
$env:CHROMIUM_PATH = "$HOME/AppData/Local/imput/Helium/Application/chrome.exe"
node scripts/benchmark-blood-ci.cjs --require-gpu
node scripts/measure-newtab.cjs --require-gpu --map --motion --gradient
~~~
