# Licenças, avisos e código-fonte

Este índice identifica as licenças e os avisos preservados por componente na Super Extensão. Os textos integrais continuam nos arquivos indicados. O projeto não declara uma licença única para todo o repositório.

## Documentos incluídos no ZIP

| Componente | Licença e histórico | Avisos de terceiros |
| --- | --- | --- |
| Nova guia | [GPL-3.0](newtab/LICENSE.txt) · [Modificações](newtab/MODIFICATIONS.md) | [Dependências](newtab/THIRD-PARTY-NOTICES.txt) · [Painel](newtab/main.js.LICENSE.txt) · [Leitor](newtab/reader.js.LICENSE.txt) |
| Sincronização | [MPL-2.0](sync/LICENSE.txt) · [Modificações](sync/MODIFICATIONS.md) | [Dependências](sync/THIRD-PARTY-NOTICES.txt) · [Worker](sync/js/background-script.js.LICENSE.txt) · [Interface](sync/js/options.js.LICENSE.txt) |
| VPN | [GPL-3.0](vpn/LICENSE) · [Modificações](vpn/MODIFICATIONS.md) | [Dependências](vpn/THIRD-PARTY-NOTICES.txt) |
| Limpeza | [Aviso MIT do código público da Kuuloa](docs/kuuloa-MIT.txt) | [Histórico e limites da verificação](https://github.com/lfquerobin/super-extensao/blob/main/docs/auditoria-limpeza.md) |

O Tabliss 2.6.0, o Floccus 5.13.0 e a extensão Proton VPN 1.3.6 são referências históricas dos respectivos módulos. Os registros de modificações descrevem as adaptações e substituições. O aviso da Kuuloa corresponde ao [commit público 93267c6](https://github.com/kuuloa-llc/auto-clear-history-on-exit/tree/93267c6e0b0cd65491f7d5ecd81f371677065eec). A licença da instalação histórica 2.0.9 não foi confirmada diretamente.

A Super Extensão é um projeto independente. Consulte os [créditos](https://github.com/lfquerobin/super-extensao/blob/main/docs/desenvolvimento.md#créditos), o [inventário de dependências](https://github.com/lfquerobin/super-extensao/blob/main/docs/dependencias.tsv) e a [revisão das origens](https://github.com/lfquerobin/super-extensao/blob/main/docs/atualizacoes-origens.md).

## Experimento Blood WASM

O pequeno módulo de geometria foi compilado com [Blood 0.0.20](https://github.com/anomalyco/blood/tree/v0.0.20). O runtime incluído no WASM é MIT; confira [aviso](newtab/blood-map.LICENSE.txt) e as fontes em `experiments/blood-map`.

## Obter as fontes da versão instalada

1. Confira a versão em `manifest.json` ou em `chrome://extensions/`.
2. Em [Releases](https://github.com/lfquerobin/super-extensao/releases), localize a tag correspondente à versão instalada. Em **Assets**, escolha **Source code (zip)** ou **Source code (tar.gz)** para obter as fontes e os scripts da mesma revisão.
3. Para recompilar, siga o arquivo `docs/desenvolvimento.md` dessa revisão. O [guia na branch principal](https://github.com/lfquerobin/super-extensao/blob/main/docs/desenvolvimento.md) acompanha as mudanças mais recentes.
