# Comparação do inventário de favoritos
Base: main `6dd713fdd90c25654b290e19f8bd54a24786039e`. Comparamos a função original, a variante TypeScript/JavaScript com um único mapa de contagens e um núcleo Blood 0.0.20 com chaves completas internadas em IDs. Nenhum código desta branch é ativado na extensão instalada. O inventário é somente leitura; não substitui o merge, a identidade, a ordem, os conflitos, a proteção de exclusão ou a sincronização completa.

- `node --test experiments/sync-inventory/parity.test.cjs`
- `CHROMIUM_PATH=/caminho/helium node experiments/sync-inventory/benchmark.cjs`
- `node experiments/sync-inventory/benchmark.cjs --node` é apenas preliminar.
- Para reconstruir o módulo: na pasta deste experimento, com Blood 0.0.20, Clang e wasm-ld, `blood test && blood check && blood build sync_inventory.root --target wasm32-unknown-unknown --emit cdylib -o inventory.wasm`.

Três tipos de árvore (duplicadas, únicas, aninhadas), 1 mil, 10 mil e 50 mil links por lado, 12 blocos balanceados AB/AC/BC com todas as 6 permutações repetidas duas vezes. A árvore é criada antes da medição; cada chamada de Blood inclui internamento de strings, instanciação, cópia para memória linear e contagem. Compilação do módulo registrada separadamente. A paridade integral é verificada antes e após cada bloco. O indicador global é a média geométrica dos tempos medianos normalizados pela versão original, com peso igual por cenário. Sem dados pessoais ou rede nos testes.
