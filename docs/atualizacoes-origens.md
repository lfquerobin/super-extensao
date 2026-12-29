# Extensões de origem e adaptações

## Revisão de 29/12/2026 na 2.2.33

O [histórico do Floccus após a 5.15.0](https://github.com/floccusaddon/floccus/compare/v5.15.0...fbf2922bc030be0548f86b5ecae25c5dd1f68581) motivou os testes de restauração de sessões, preservação de grupos sem nome e aviso de sincronização nativa da pasta. O [motor da extensão](sync-engine.md) implementa essas mudanças para Git e Google Drive. As mudanças de Nextcloud e dos aplicativos móveis não se aplicam aos provedores em uso.

## Revisão de 20/12/2026 na 2.1.31

- [Proton VPN 1.3.17](https://github.com/ProtonVPN/proton-vpn-browser-extension/blob/f0399240263d523b9829b153332a92422b6869c8/changelog.md). O [motor da VPN](vpn-engine.md) separa a verificação do site público no modo de inclusão, classifica falhas e reduz o trabalho no cache, na pesquisa, no PAC e no indicador.
- [Floccus 5.15.0](https://github.com/floccusaddon/floccus/releases/tag/v5.15.0). O [motor de sincronização](sync-engine.md) reforça a retomada, a proteção de arquivos criptografados, a validação XBEL e o tratamento de URLs recusadas. A aplicação remota antes da local e a recuperação de commits Git já estavam presentes. A criação de abas já especificava a janela de destino.
- Kuuloa, Tabliss, AutoplayStopper MV3 e Don't Close Window With Last Tab mantiveram os históricos da revisão de 10/12.

## Revisão de procedência da 1.9.49

A revisão amplia a comparação anterior com a análise de funções, trechos curtos, textos e recursos visuais. Os três relatórios separam o que foi examinado, as referências disponíveis e as limitações de cada comparação.

- [Limpeza e referência histórica da Kuuloa](auditoria-limpeza.md)
- [Interface, imagens e textos](auditoria-visual.md)
- [Sincronização e VPN](auditoria-sync-vpn.md)

### Prevenção

`npm run check:integrity` chama [check-origins.cjs](../scripts/check-origins.cjs). O script examina pacotes e lockfiles dos quatro projetos, incluindo aliases, dependências opcionais, pares, substituições e dependências transitivas. Também verifica entradas do manifesto, referências estáticas a recursos e módulos, argumentos de `importScripts`, o domínio da antiga API do Tabliss, URLs dos quatro repositórios conhecidos e o ID da extensão da Kuuloa.

Execute `node --test tests/origins.test.cjs` para verificar exemplos proibidos e compatibilidade com chaves de armazenamento, nomes de arquivos exportados, avisos e provedores externos. A verificação local dispensa rede. Ela pode deixar passar nomes novos, código copiado sem identificação ou URLs construídas em tempo de execução. A comparação com arquivos de referência e a revisão de procedência continuam necessárias em incorporações futuras.

## Comparação de fontes da 1.9.48

A comparação partiu da versão 1.9.47 (`405edff`). A limpeza passou a gerar os perfis e a validar a seleção manual pelas categorias disponíveis. O tratamento de pausa, retomada, confirmação e estatísticas foi revisto. Na sincronização, foram reescritos os controles de pasta, a consulta do estado da conta e a declaração das rotas. Na VPN, os dois registros de usuário compartilham um tipo local. Na Nova guia, revisamos textos e traduções, estilos e padrões iniciais. A categoria Bastidores do código funciona offline e a verificação de integridade rejeita a volta do domínio da API do Tabliss.

### Referências

- [Tabliss 2.6.0](https://github.com/joelshepherd/tabliss/tree/a273d6329cec1f0813e04fde907111e648821946)
- [Floccus 5.13.0](https://github.com/floccusaddon/floccus/tree/05decdc731415cab2614bf8cf240833b815e7e30)
- [Proton VPN 1.3.6](https://github.com/ProtonVPN/proton-vpn-browser-extension/tree/71d7d86f164a2ee8e50ce5a389c9e5cbe0fd6883)
- [Kuuloa, manifesto 2.2.1](https://github.com/kuuloa-llc/auto-clear-history-on-exit/tree/93267c6e0b0cd65491f7d5ecd81f371677065eec). O histórico público consultado começa na 2.2.0. Também comparamos o worker e os catálogos do [commit inicial](https://github.com/lfquerobin/super-extensao/tree/2740496). Essa cópia já podia incluir adaptações. A versão original 2.0.9 permanece sem verificação direta.

### Como repetir

Com as dependências da VPN instaladas, obtenha os ZIPs dos quatro commits acima e gere a referência local com `git archive --format=zip -o work/initial.zip 2740496 background.js _locales`. Execute `node scripts/compare-origins.cjs` seguido dos caminhos dos cinco ZIPs. O script lê os arquivos sem executar os projetos de origem.

Na rodada final, o script leu 544 arquivos locais de texto e também comparou recursos gráficos e fontes por SHA-256. Nenhum arquivo examinado foi idêntico byte a byte. Nas janelas de 48 elementos consecutivos de código normalizado, restaram as listas de endereços de rede local em `vpn/engine/routing.js` e `vpn/runtime/config.ts`, além de importações em `vpn/runtime/state.ts`. A busca textual encontrou apenas três fragmentos de tipos genéricos do TypeScript.

O filtro de frases identifica parte dos textos com quatro ou mais palavras e pelo menos 16 caracteres. A busca de código exclui JSON, ignora espaços, aspas, alguns sinais e comentários e não reconhece equivalência semântica. A seleção exclui testes, dependências, scripts de build, os principais pacotes gerados e itens de referência a partir de 1 MB. Trechos menores, adaptações e materiais fora da amostra podem permanecer. O resultado não comprova autoria exclusiva. Preservamos os avisos, licenças, formatos de dados, identificadores de serviços e créditos históricos.

## Auditoria da 1.9.47

A referência de comparação é a 1.9.46, commit [31867d1](https://github.com/thequerobin/super-extensao/tree/31867d1). O código, avisos e histórico das incorporações antigas continuam nesse commit. As seções datadas abaixo descrevem a versão indicada em cada título.

| Caminho a partir do manifesto | Fontes e arquivos instalados | Compatibilidade e créditos |
| --- | --- | --- |
| Worker de limpeza | `background.js` carrega o host, `rules.js`, `preferences.js`, `i18n.js` e [`src/cleanup/cleanup.js`](../src/cleanup/cleanup.js). O popup usa `popup.js` e os editores de `ui/`. `scripts/build-i18n.cjs` combina `_locales/{en,pt_BR}` com `i18n/runtime.js` e o dicionário de literais. | A [limpeza](limpeza-por-site.md) conserva chaves de categorias, listas, datas, pausa, recibos e flags da versão anterior. Saíram as mensagens de avaliações, suporte e publicidade da Kuuloa. A licença da distribuição local histórica 2.0.9 não foi confirmada. |
| Substituição da Nova guia | `newtab/index.html`, `loader.js`, `main.js`, `main.css` e integração do host. O build parte de `src/main.tsx`, do motor, do editor, do dashboard e dos componentes registrados em `src/plugins/bindings.ts`. | [Inventário dos 21 plugins](newtab-engine.md). Tabliss 2.6.0 foi a referência. Nomes `tabliss/` em dados, exportações e IndexedDB preservam layouts e imagens. A consulta da categoria de desculpas ao Tabliss terminou na 1.9.48. Créditos em [MODIFICATIONS](../newtab/MODIFICATIONS.md) e licença GPL-3.0. |
| Painel e worker de sincronização | `sync/source/index.js` e `sync/engine/background-entry.js` geram `sync/js/options.js` e `sync/js/background-script.js`. O worker carrega os perfis, agenda as operações e usa o mesmo motor para favoritos e abas. | A árvore versionada do Floccus 5.13.0 foi retirada. A licença MPL-2.0 preservada em `sync/LICENSE.txt` é idêntica à da árvore anterior. A chave de derivação histórica e os formatos de arquivos são necessários para ler os dados. [Contratos, licenças e ressalvas](sync-migration.md). |
| VPN e página de bloqueio | `vpn/js/service.js` chama o polyfill e o worker de `vpn/runtime/worker.ts`. A interface vem de `vpn/source`, com motor em `vpn/engine`. `vpn-blocked.html` usa `vpn/blocked.js`. As origens de autenticação e o esquema de políticas continuam no manifesto. | Proton identifica o serviço, a autorização e os formatos de conta. Não há servidor de VPN próprio. As bandeiras vêm de flag-icons. Ícones da extensão saem de `icons/super-icon.svg`. [Adaptadores, atribuições e compatibilidade](../vpn/MODIFICATIONS.md), [dependências](vpn-dependencias.md) e licença GPL-3.0. |

Os registros dinâmicos de scripts passam pelo host em `module-host.js`. O autoplay usa `autoplay-main.js` e `autoplay-bridge.js`. A autenticação da VPN usa `vpn-auth-bridge.js` e o relay compilado `vpn/js/transmit.js`. A proteção de abas usa [`src/tabs/tab-guard.js`](../src/tabs/tab-guard.js) e a página `spare-tab.html`. O popup e os painéis são montados com os templates de `ui/templates` e os scripts de build do projeto. A lógica de módulos, ferramentas e redimensionamento da janela fica em [`src/popup/`](../src/popup/).

### Dependências e verificação

O [inventário dos quatro lockfiles](dependencias.tsv) lista pacote, versão, relação, uso e licença declarada. Gere com `node scripts/dependency-inventory.cjs` após instalar as dependências. Inclui pacotes opcionais e de desenvolvimento. No lockfile antigo da Nova guia, o gerador consulta também o manifesto instalado e a licença declarada de fsevents 2.3.2, opcional do macOS. Na raiz, fast-xml-parser (MIT) processa XBEL, jsdom (MIT) simula o DOM, sharp (Apache-2.0) rasteriza os ícones e TypeScript (Apache-2.0) transpila código de testes. As tabelas dos módulos detalham as dependências diretas. O inventário não substitui os avisos de redistribuição.

`npm run check:integrity` examina a versão, arquivos estáticos, imports, referências e dependências travadas. `scripts/check-origins.cjs` procura regressões por nomes de pacotes e caminhos de código. Não identifica por si só a autoria de texto ou de trechos copiados. As pastas ignoradas de dependências de instalações anteriores, inclusive em `vendor`, não são entradas dos builds. O teste de atualização usa `scripts/installed-files.cjs` para montar a extensão sem incluir diretórios de fontes, segredos locais ou pacotes npm.

A investigação de procedência permanece separada dos testes funcionais. Os textos de interface anteriores que continuam em uso, os créditos de terceiros, a apresentação de marcas de provedores e os avisos específicos de dois pacotes Git estão detalhados nos inventários dos módulos. O histórico de licenças não é substituído por uma declaração de autoria exclusiva.

## Revisão de 10/12/2026 e adaptações na Super Extensão 1.9.7

| Extensão de origem | Referência consultada | Uso nesta versão |
| --- | --- | --- |
| Proton VPN | O código 1.3.13, de 02/12, melhora o tempo de reconexão e evita verificações de estado acumuladas. O 1.3.14, de 05/12, melhora a estabilidade após suspensão. [Changelog](https://github.com/ProtonVPN/proton-vpn-browser-extension/blob/8da200b7aee4b06be660370344ba9c604b524dc4/changelog.md) | O motor próprio verifica o túnel ao retomar a atividade, agenda a tentativa após a espera e cancela a recuperação ao desconectar. [Recuperação da VPN](vpn-engine.md#inicialização-e-recuperação) |
| Floccus | A versão publicada continua na 5.14.0. Na branch principal, o PR #2439 reforça as escritas concorrentes e a recuperação no Git. O PR #2444 evita recargas de abas com a mesma URL. [Versões](https://github.com/floccusaddon/floccus/releases) · [Concorrência no Git](https://github.com/floccusaddon/floccus/pull/2439) · [Recarga de abas](https://github.com/floccusaddon/floccus/pull/2444) | Favoritos em Git passam à reconciliação e ao diário próprios. A publicação usa uma revisão explícita e o diário registra o commit antes do push. A proteção contra recarga de abas já constava na 1.7.62. [Sincronização Git](sync-engine.md#formato-e-concorrência-no-git) |
| Auto Clear History on Exit, Kuuloa | A 2.2.1, de 30/11, corrige a largura do popup e restaura notificações de conclusão com interruptor. [Notas e código](https://github.com/kuuloa-llc/auto-clear-history-on-exit#221) | A Super Extensão avisa apenas sobre falhas na limpeza automática e usa largura própria no popup. |
| Tabliss | Base integrada 2.6.0. O último commit na origem segue em 16/01/2024. [Histórico](https://github.com/joelshepherd/tabliss/commits/main/) | Os widgets adaptados incluem as correções descritas abaixo. |
| AutoplayStopper MV3 | Última atualização pública em 28/09/2026, no README sobre o estado do desenvolvimento. [Histórico](https://github.com/kenijo/AutoplayStopperMV3/commits/) | O controle de autoplay é próprio. |
| Don't Close Window With Last Tab | Último commit público em 02/06/2022. [Histórico](https://github.com/moneytoo/DontCloseWindowWithLastTab/commits/) | A proteção da última aba é própria. |

## Adaptações na Super Extensão 1.7.62

- Do Floccus, foram adaptados a opção de ignorar abas fixadas, a atualização de abas sem recarga quando o endereço é o mesmo, o limite de tamanho dos logs e o suporte aos esquemas `web+` e `ext+` no adaptador legado. A aba de reserva fica fora da sincronização e o motor do Google Drive trata `edge://` e `chrome://` como o mesmo endereço interno. [Floccus 5.14.0](https://github.com/floccusaddon/floccus/releases/tag/v5.14.0) · [Abas fixadas](https://github.com/floccusaddon/floccus/commit/a7fb4c2)
- Da extensão da Kuuloa, os modelos Gmail e GitHub acrescentam domínios às listas de exclusão escolhidas. A interface mostra o estado das listas e oferece um link para conferir a sessão no próprio serviço. [Auto Clear History on Exit](https://github.com/kuuloa-llc/auto-clear-history-on-exit#210)
- No módulo Proton VPN, a interface passou a indicar falta de rede e de permissão para janelas anônimas. O roteamento do túnel dividido aceita regras legadas com domínios internacionalizados e endereços DNS terminados em ponto. Sessão e reconexão com conta real ainda exigem validação autenticada. [Changelog do Proton](https://github.com/ProtonVPN/proton-vpn-browser-extension/blob/ff5434622063287f2f82a4b50a8d838899935c09/changelog.md)

## Avaliação de novembro

Esta rodada compara as origens públicas com as bases registradas, sem substituir os motores próprios.

| Origem | Resultado e decisão |
| --- | --- |
| Floccus | Última release consultada: 5.13.0, já integrada. O desenvolvimento contém ordenação Linkwarden 2.17+ e correções relacionadas. Não incorporar, pois a Super Extensão passa a oferecer apenas Google Drive e Git. |
| Proton VPN | HEAD público `71d7d86f164a2ee8e50ce5a389c9e5cbe0fd6883`, igual à base incluída. Nenhuma atualização pendente nessa referência. |
| Tabliss | A base 2.6.0 tem diferenças em relação ao HEAD `765a3f0b10968ee6e3a9ddf5c5360960fb4bf0ee` (16/01/2024). Trazer as correções pontuais abaixo. |
| AutoplayStopper MV3 | Loja: 2025.11.24. O autor anunciou a interrupção do desenvolvimento em setembro de 2026, citando limitações MV3. Nosso módulo é próprio. |
| Auto Clear History on Exit | Loja: 2.0.9, atualizada em 23/10/2026; mesma base utilizada. |
| Don't Close Window With Last Tab | Loja: 0.11, atualizada em 05/06/2022; sem código público posterior na referência consultada. |

## Tabliss: incorporado na 1.7.36

- IP: trocar GoGeoIP por `ipwho.is` via HTTPS. Manter nosso intervalo/cache e timestamp; validar resultados, tratar falhas sem substituir o cache e descartar respostas de componentes desmontados. A consulta sai para um terceiro quando o widget está no dashboard; a localização é aproximada e o dado em cache não prova o túnel VPN atual.
- Links: centralizar o botão recolhido mesmo com várias colunas configuradas.
- Relógio: usar números de largura fixa, reduzindo deslocamentos a cada segundo.
- GitHub: abrir o perfil configurado, codificando o nome como segmento da URL, e ocultar todos os elementos auxiliares depois do gráfico.
- Unsplash: preferir `location.name`, preservando o fallback `title` da integração anterior.

Não trazer o widget de piadas, novos buscadores/idiomas nem atualizações gerais de dependências nesta rodada. Eles ampliam o escopo e não resolvem os problemas selecionados. Preservamos chaves próprias de imagens, idiomas, armazenamento e núcleo da Nova guia.

## Fontes consultadas

- [Floccus: comparação com a base integrada](https://github.com/floccusaddon/floccus/compare/05decdc731415cab2614bf8cf240833b815e7e30...2bc27a8c72c1ab0dc38f6ca3f975378b36f84840) e [release 5.13.0](https://github.com/floccusaddon/floccus/releases/tag/v5.13.0).
- [Proton: commit da base e HEAD consultado](https://github.com/ProtonVPN/proton-vpn-browser-extension/commit/71d7d86f164a2ee8e50ce5a389c9e5cbe0fd6883).
- [Tabliss: comparação completa](https://github.com/joelshepherd/tabliss/compare/a273d6329cec1f0813e04fde907111e648821946...765a3f0b10968ee6e3a9ddf5c5360960fb4bf0ee), [API de IP](https://ipwhois.io/documentation) e [API Unsplash](https://unsplash.com/documentation).
- [AutoplayStopper: aviso do autor](https://github.com/kenijo/AutoplayStopperMV3/blob/e74028d4a6682aed96cb02d190d4db5f6b81d237/README.md).
- [Limpeza: loja](https://chromewebstore.google.com/detail/auto-clear-history-on-exi/hfdaikgklefacppkadgkncadaoehnlla) e [última aba: loja](https://chromewebstore.google.com/detail/dont-close-window-with-la/dlnpfhfhmkiebpnlllpehlmklgdggbhn).

A consulta pública não constitui auditoria de segurança nem validação autenticada com os serviços.
