# Experimento Blood WASM (Super Extensão 2.2.4)

Base: 2.2.3, commit `974563543136c5b061d045f6ef5d63e7ef8650ac`. Este código não deve ser promovido a main sem validação no navegador.

O módulo local tem três funções numéricas (câmera, corredor de ponteiro, recorte de coluna regular). Não lê favoritos, credenciais, configurações nem a rede, não possui imports WASM, e não modifica dados. A geometria irregular continua em TS. Compilação assíncrona e qualquer falha do módulo voltam ao código TypeScript.

## Reproduzir

Instale Blood 0.0.20 (release oficial; verifique SHA-256), Clang e wasm-ld. Use `npm run build:blood-map`, que roda test/check/lint e valida a ABI. Depois `npm ci`, `npm ci --prefix newtab` e `npm run build:newtab`. O .wasm e o JS compilado estão versionados; instalar a extensão não exige compilador.

- `node --test tests/blood-map.test.cjs`: paridade com o TypeScript, incluindo limites e linhas retidas.
- `node scripts/benchmark-blood-map.cjs`: microbenchmark Node V8, amostras intercaladas, checksum.
- `CHROMIUM_PATH=/caminho/helium node scripts/measure-newtab.cjs --map --motion`: cenário do mapa com 10 mil favoritos, FPS/p95, métricas e geometria. Prefixe `BLOOD_MAP_OFF=1` para baseline ou `BLOOD_MAP_MODE=all` para o modo integral.
- `npm run package`: ZIP, SHA-256 e verificação de conteúdo.

## Teste manual no Helium

Extraia o ZIP. Desative a instalação estável temporariamente ou use um perfil separado. Abra chrome://extensions, ative Modo do desenvolvedor e Carregar sem compactação. Escolha a pasta extraída que contém manifest.json. Não remova a instalação estável (pode apagar dados locais). A pasta experimental tem ID próprio se instalada separadamente.

Abra nova guia e mapa. No console DevTools, `document.documentElement.dataset.bloodMap` deve retornar `blood-columns` (padrão: recorte em Blood). Para alternar modos, abra a própria URL chrome-extension://ID/newtab/index.html com `?blood=off` (somente TS) ou `?blood=all` (três rotinas em Blood). O ID aparece na página de extensões. O status `fallback` significa que não foi possível inicializar ou executar o WASM. Os modos não persistem.

Teste movimento, arrastar, rodinha, pesquisa, menus, subpastas, troca de abas; compare os modos no mesmo perfil sintético ou com os mesmos favoritos. Confira também memória/CPU no gerenciador de tarefas do Helium (Shift+Esc). Nenhum ganho de FPS está comprovado até medir no navegador.

O código mantém o padrão de movimento reduzido da versão 2.2.3. Não há novo ajuste visual.

## Medição inicial — 2026-12-23

Node 24.24.0 (V8), execução das funções transpiladas no mesmo contexto, amostras intercaladas e checksum idêntico:

| Rotina | TypeScript (ms) | Blood com integração (ms) |
| --- | ---: | ---: |
| Câmera | 2,835 | 27,655 |
| Corredor | 3,644 | 10,716 |
| Colunas | 87,238 | 81,688 |

O ganho de 6,4% no recorte de colunas não comprova ganho global; câmera e corredor ficaram mais lentos na chamada WASM. Por isso o padrão ativa apenas colunas; o modo integral é diagnóstico. O WASM tem 3.137 bytes e zero imports. Testes Blood: 2/2; testes gerais: 981/981; auditoria: 211/211; nova guia: 39/39; integração geométrica focada: 15/15. Integridade, UI e ZIP verificados. Os testes de navegador não puderam iniciar localmente: Helium 0.23.4.1 foi baixado e conferido, mas o ambiente negou a criação de socket; o Chromium instalado estava incompleto. O CI é necessário para medir FPS e validar o navegador real.

## Repetição balanceada do benchmark

`node scripts/benchmark-blood-ci.cjs` usa os seis arranjos possíveis dos três modos (30 amostras de movimento por modo e por sistema, cada bloco com três perfis novos). O relatório compara medianas por execução e as diferenças pareadas dentro de cada bloco, incluindo quantos blocos melhoraram ou empataram. A geometria, a janela visível e a rolagem precisam ser idênticas. O FPS é a média efetiva das 90 callbacks de animação; o p95 indica o tempo de quadro nos casos mais lentos. A memória amostrada é apenas o heap JavaScript do mapa aberto após GC, não a RAM total do navegador nem a memória linear do WASM. O CI da branch roda este teste tanto no Helium Windows quanto no Linux. Não houve mudança no artefato instalável.

## Segundo ciclo experimental (branch `experiment/blood-batch`)

A produção continua no backend de colunas da 2.2.4 até a comparação no Helium.
- `?blood=batch`: recorta ambas as bordas de uma coluna em uma chamada e processa várias colunas regulares em lote. Mantém as linhas interativas e as colunas irregulares no caminho anterior.
- `?bloodSearch=on`: índice residente em WASM para pelo menos 1.000 favoritos. A normalização Unicode, ranking, histórico, Google, seleção e renderização permanecem no TS. O índice recebe UTF-16 para manter precisamente `String.includes`; consultas maiores que 4.096 unidades, índices grandes demais e erros retornam ao TS.
- `compareTrees(local, remote, module)`: inventário experimental somente leitura; chaves completas são internadas antes de contar correspondências em Blood. Não substitui reconciliação, ordem, controles antiexclusão, criptografia ou gravação.

`node --test tests/blood-batch.test.cjs` compara os resultados, identidades, duplicidades e limites. `node scripts/benchmark-blood-batch.cjs --node` é uma medição preliminar, não validação no navegador. `CHROMIUM_PATH=... node scripts/benchmark-blood-batch.cjs` mede o núcleo no renderer do Helium (6 pares AB/BA por tamanho) e a extensão instalada com dados simulados (2 pares AB/BA, 1.000/10.000/50.000 favoritos), incluindo latência perceptível, tempo de script, quadros, lista de resultados e hash da geometria SVG real. Registra tempo de construção do índice, não apenas consultas aquecidas. Não há teste em conta ou dados reais.
