# Benchmark do inventário de favoritos — 2.2.5

23/12/2026 · Helium 0.23.4.1 (Chromium 159.0.8154.112), Windows e Linux.

Comparação controlada da função de inventário somente leitura, originalmente em `sync/engine/tree.cjs`. Cada cenário usa as mesmas duas árvores para as três implementações, 12 blocos com todas as seis permutações repetidas duas vezes, criação das árvores fora da região cronometrada e verificação integral do resultado. Os tempos incluem a construção dos índices e, no Blood, internamento, instanciação e cópia para a memória linear. A compilação do módulo fica fora de cada chamada e foi registrada separadamente.

- [Código e metodologia experimentais](https://github.com/lfquerobin/super-extensao/tree/experiment/sync-inventory-comparison/experiments/sync-inventory).
- [Resultados brutos e execução no GitHub Actions](https://github.com/lfquerobin/super-extensao/actions/runs/51465825034).

## Medianas em milissegundos por comparação

| Sistema | Links por lado | Cenário | Atual | Um mapa JS/TS | Blood |
| --- | ---: | --- | ---: | ---: | ---: |
| Linux | 1000 | duplicates | 0.8375 | 0.6188 | 0.8063 |
| Linux | 1000 | unique | 0.7625 | 0.9 | 0.8063 |
| Linux | 1000 | nested | 2.65 | 2.5625 | 2.8812 |
| Linux | 10000 | duplicates | 7.7 | 6.9 | 7.25 |
| Linux | 10000 | unique | 7.7 | 7.05 | 7.4 |
| Linux | 10000 | nested | 22.6 | 22.9 | 19.75 |
| Linux | 50000 | duplicates | 38.55 | 36.45 | 38.8 |
| Linux | 50000 | unique | 48.1 | 42.9 | 46.15 |
| Linux | 50000 | nested | 116.45 | 100.4 | 103.65 |
| Windows | 1000 | duplicates | 0.8062 | 0.75 | 0.9312 |
| Windows | 1000 | unique | 1.0375 | 0.8938 | 1.2625 |
| Windows | 1000 | nested | 3.7312 | 3.1875 | 3.5125 |
| Windows | 10000 | duplicates | 9.9 | 8.5 | 9.35 |
| Windows | 10000 | unique | 15.6 | 15.05 | 15.85 |
| Windows | 10000 | nested | 27.8 | 25.6 | 26.8 |
| Windows | 50000 | duplicates | 32.4 | 30.25 | 31.1 |
| Windows | 50000 | unique | 57.3 | 59.15 | 59.05 |
| Windows | 50000 | nested | 112.1 | 101.3 | 105.05 |

Tempo normalizado pela referência (menor é melhor): Linux 1,0000/0,9279/0,9689; Windows 1,0000/0,9162/1,0141; agregado com peso igual por cenário e sistema 1,0000/0,9220/0,9912. A variante de um mapa teve o menor tempo mediano em 15 de 18 cenários, Blood em 1 e o original em 2. A redução agregada de tempo é 7,8%; não significa que toda sincronização ou todo cenário ficou 7,8% mais rápido.

A versão 2.2.5 mantém apenas a implementação vencedora, com chaves canônicas completas e multiplicidades. Não há alterações em merge de três vias, identidade, ordenação, conflitos, guardas de exclusão, criptografia, rede ou configurações; a comparação testada ainda é usada pelo diagnóstico de inventário, não pelo caminho de gravação/reconciliação. Não foram adicionados novos módulos WebAssembly nem permissões. A integração Blood anterior do mapa continua intacta.

Os testes de regressão comparam explicitamente a implementação vencedora com a implementação de referência e validam casos de Unicode, duplicatas, árvores vazias, simetria, profundidade e não mutação.
