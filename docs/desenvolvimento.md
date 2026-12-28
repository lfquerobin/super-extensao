# Desenvolvimento e testes

[Contribuir](../CONTRIBUTING.md) · [Validação](validacao.md) · [Documentação](#documentação) · [Créditos](#créditos)

## Preparar o ambiente

Para instalar a extensão, siga o [guia de instalação](../README.md#instalar-ou-atualizar). Para trabalhar no código, use a versão mais recente do Node.js 24, como no GitHub Actions. Os testes com jsdom exigem pelo menos a versão 24.15 nessa série.

```sh
git clone https://github.com/lfquerobin/super-extensao.git
cd super-extensao
npm ci --ignore-scripts
npm run setup:vpn
npm run setup:newtab
npm run setup:sync
```

A raiz e cada módulo com dependências têm seu próprio lockfile. A instalação da VPN também fornece o PostCSS usado nos testes de interface. Consulte o [inventário das origens](atualizacoes-origens.md).

## Compilar e verificar

```sh
npm run build:i18n
npm run build:ui
npm run build:newtab
npm run build:sync
npm run build:sync-engine
npm run build:vpn
npm run check:ui
npm run check:integrity
npm test
npm run test:audit
npm test --prefix newtab
```

## Verificações antes da publicação

O GitHub Actions executa `npm audit --include=dev --audit-level=low` diariamente e em cada execução do fluxo, na raiz e em `newtab`, `sync` e `vpn`. Uma falha de consulta ou um alerta bloqueia a publicação. O Dependabot continua verificando atualizações semanalmente. O fluxo também recompila os artefatos de JavaScript e CSS e verifica se o Git detecta diferenças ou arquivos novos.

Os testes da nova guia usam `node:test`. No Helium, o retorno da VPN e a interface de sincronização no Linux e a restauração de imagens no Windows são verificados em dois perfis descartáveis independentes. As duas execuções precisam passar.

Na medição do mapa, os limites iniciais para os executores compartilhados são 500 ms para a mediana da primeira exibição de conteúdo com cache aquecido, 16 MiB de heap, 400 ms para cada mediana de busca e refinamento e 250 ms para a mediana dos percentis 95 de tempo entre quadros. Consulte `MAP_METRICS` nos logs antes de rever esses limites.

## Onde editar

Os pontos de entrada do navegador estão no [manifesto](../manifest.json). Em `src/` ficam os módulos de [Abas](../src/tabs/) e [Limpeza](../src/cleanup/) e parte do [popup](../src/popup/). Os scripts do Autoplay e `navigation-rules.js` permanecem na raiz para que versões anteriores consigam carregá-los durante a atualização.

Antes de mover outro arquivo, confira as referências no manifesto, nos templates e no [script que seleciona os arquivos de instalação](../scripts/installed-files.cjs). Verifique a instalação limpa e a atualização de uma cópia anterior.

| Alteração | Comando |
| --- | --- |
| Ícones PNG a partir do SVG da marca | `npm run build:icons` |
| Templates estáticos e controles DOM do popup | `npm run build:ui` |
| Todas as interfaces, após preparar os três pacotes do projeto | `npm run build:interfaces` |
| Conferir artefatos estáticos | `npm run check:ui` |
| Interface da Sincronização | `npm run build:sync` |
| Worker com núcleo próprio | `npm run build:sync-engine` |
| Somente interface da VPN | `npm run build:vpn-ui` |
| Motor Proton e interface VPN | `npm run build:vpn` |
| Estilos incorporados dos painéis | `npm run build:panels` |
| Catálogos globais | `npm run build:i18n` |
| Nova guia | `npm run setup:newtab` e `npm run build:newtab` |

`build:sync` recompila somente a interface. O worker próprio usa `build:sync-engine`. `build:vpn` preserva `vpn/source` e recompila o motor e a interface. Os dois módulos usam seus próprios lockfiles. Consulte [a documentação da interface Sync](sync-interface.md) e [da VPN](vpn-interface.md) antes de alterar o processo.

Consulte os [resultados e o checklist manual](validacao.md) para distinguir a cobertura automatizada das verificações com serviços reais.

Edite as páginas estáticas em `ui/templates/`. O comando `build:ui` gera `popup.html`, `options.html`, `spare-tab.html`, `newtab/index.html` e `ui.js`. Consulte [os contratos e adaptadores](ui-components.md) antes de alterar componentes. Incremente a versão conforme [AGENTS.md](../AGENTS.md) ao entregar alterações instaláveis.

## Documentação

| Área | Referências |
| --- | --- |
| Projeto | [Próximos passos](../PROXIMOS-PASSOS.md) · [Validação e limites](validacao.md) · [Histórico](historico.md) · [Atualizações das origens](atualizacoes-origens.md) |
| Interface | [Módulos](modulos.md) · [Identidade visual](identidade-visual.md) · [Componentes e idiomas](ui-components.md) |
| Navegação | [Limpeza por site](limpeza-por-site.md) · [Nova guia](newtab-engine.md) · [Imagens](newtab-images.md) |
| Sincronização | [Configurações](sync-settings.md) · [Interface e backups](sync-interface.md) · [Motor](sync-engine.md) · [Migração](sync-migration.md) |
| VPN | [Integração e uso](proton-vpn.md) · [Interface](vpn-interface.md) · [Motor](vpn-engine.md) · [Testes no PC](vpn-validacao-pc.md) |
| Auditorias | [Integridade](auditoria-integridade.md) · [VPN](auditoria-vpn.md) · [Dependências da VPN](vpn-dependencias.md) |

## Créditos

Consulte o [índice de licenças e avisos](../LICENSES.md) para localizar os termos de cada componente.

### Repositórios das extensões de origem

As referências abaixo identificam os projetos de origem. A [revisão das origens](atualizacoes-origens.md) registra as versões consultadas e as adaptações entregues.

| Extensão | Identificador na loja | Repositório público confirmado |
| --- | --- | --- |
| Auto Clear History on Exit (Kuuloa) | `hfdaikgklefacppkadgkncadaoehnlla` | [kuuloa-llc/auto-clear-history-on-exit](https://github.com/kuuloa-llc/auto-clear-history-on-exit) — adaptação da versão 2.0.9 da instalação local |
| AutoplayStopper (MV3) | `gcendpekmacfohmhhkbhejjfbepkkkib` | [kenijo/AutoplayStopperMV3](https://github.com/kenijo/AutoplayStopperMV3) |
| Don't Close Window With Last Tab | `dlnpfhfhmkiebpnlllpehlmklgdggbhn` | [moneytoo/DontCloseWindowWithLastTab](https://github.com/moneytoo/DontCloseWindowWithLastTab) |
| Tabliss | `hipekcciheckooncpjeljhnekcoolahp` | [joelshepherd/tabliss](https://github.com/joelshepherd/tabliss) — referência histórica 2.6.0 |
| Floccus | `fnaicdffflnofjppbagibeoednhnbjhg` | [floccusaddon/floccus](https://github.com/floccusaddon/floccus) — referência histórica 5.13.0 (MPL-2.0) |
| Proton VPN | [`jplgfhpmjnbigmhklmmbgecoobifkmpa`](https://chromewebstore.google.com/detail/proton-vpn-fast-secure/jplgfhpmjnbigmhklmmbgecoobifkmpa) | [ProtonVPN/proton-vpn-browser-extension](https://github.com/ProtonVPN/proton-vpn-browser-extension) — [referência histórica 1.3.6](https://github.com/ProtonVPN/proton-vpn-browser-extension/commit/71d7d86f164a2ee8e50ce5a389c9e5cbe0fd6883) (GPL-3.0) |

A base histórica da limpeza e das traduções foi uma instalação local da [Auto Clear History on Exit](https://chromewebstore.google.com/detail/auto-clear-history-on-exi/hfdaikgklefacppkadgkncadaoehnlla), da Kuuloa. A [auditoria](auditoria-limpeza.md) registra os limites da comparação com a versão 2.0.9. O ciclo atual está em `src/cleanup/cleanup.js`, com os dois catálogos em `_locales`.

As funções de autoplay e proteção da última aba foram reimplementadas após a análise de [AutoplayStopper (MV3)](https://chromewebstore.google.com/detail/autoplaystopper-mv3/gcendpekmacfohmhhkbhejjfbepkkkib) e [Don't Close Window With Last Tab](https://chromewebstore.google.com/detail/dont-close-window-with-last/dlnpfhfhmkiebpnlllpehlmklgdggbhn). Este projeto é independente e não é uma versão oficial dessas extensões.

O [Tabliss 2.6.0](https://github.com/joelshepherd/tabliss/tree/a273d6329cec1f0813e04fde907111e648821946), de Joël Shepherd e colaboradores, é a referência histórica da Nova guia. A Super Extensão mantém os [componentes de fundos e widgets](newtab-engine.md) e conserva os identificadores de dados para recuperar layouts e imagens. Consulte o [histórico da integração](../newtab/MODIFICATIONS.md), a [licença GPL-3.0](../newtab/LICENSE.txt) e os [avisos de terceiros](../newtab/THIRD-PARTY-NOTICES.txt).

A sincronização mantém a compatibilidade com os dados da integração histórica do [Floccus](../sync/MODIFICATIONS.md). A [VPN](../vpn/MODIFICATIONS.md) usa adaptadores mantidos pela Super Extensão e depende do serviço Proton para autorização e conexão. Consulte a [auditoria dos dois módulos](auditoria-sync-vpn.md).
