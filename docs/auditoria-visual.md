# Auditoria visual e linguística

Revisão de 12/12/2026 a partir de `1802ac2`. Usamos os [cinco arquivos de referência da comparação de fontes](atualizacoes-origens.md), incluindo a cópia histórica da limpeza. A origem exata de cada elemento não pode ser determinada apenas por semelhança visual ou textual.

## Imagens e fontes

Comparamos por SHA-256 os 283 arquivos locais rastreados com extensões SVG, PNG, EOT, TTF, WOFF ou WOFF2 e os recursos correspondentes dos ZIPs, incluindo também GIF, JPEG, JPG, WebP e ICO na busca. Os ZIPs forneceram 64 arquivos do Floccus, 283 da Proton, sete do Tabliss e três da Kuuloa. A cópia inicial de limpeza continha somente código e textos. Nenhum recurso local coincidiu byte a byte com os arquivos dessas referências. A segunda passagem sobre SVG, removendo espaços e comentários, também não encontrou igualdade. Esse método não identifica necessariamente vetores redesenhados, imagens recortadas, recursos embutidos ou fotografias baixadas em execução.

| Grupo local | Evidência e limites |
| --- | --- |
| 8 arquivos em `icons/` e 14 em `vpn/img/` | [O gerador](../scripts/build-icons.cjs) usa o vetor `super-icon.svg` para os 17 PNGs e a marca da VPN. Os dois vetores da marca coincidem sem diferenças de espaços. Os outros três SVGs são controles de pesquisa, navegação e link externo. A comparação não comprova a cadeia original de autoria desses desenhos. |
| 257 bandeiras | Todas coincidiram com arquivos de mesmo nome de `flag-icons@7.3.2/flags/4x3` instalados para a VPN. Consulte os [avisos da VPN](../vpn/THIRD-PARTY-NOTICES.txt) e a [licença do projeto](https://github.com/lipis/flag-icons/blob/main/LICENSE). |
| 4 fontes em `sync/js/` | Os arquivos coincidiram com os de `@mdi/font@7.4.47/fonts` instalados para a sincronização. Consulte os [avisos da sincronização](../sync/THIRD-PARTY-NOTICES.txt) e a [licença das fontes](https://github.com/Templarian/MaterialDesign-Webfont/blob/master/LICENSE). |
| Ícones e estilos incorporados à Nova guia | O seletor usa 287 símbolos do Feather 4.29.0. O build inclui normalize.css 8.0.1 e o calendário usa github-calendar 2.2.9. Acrescentamos os [textos MIT das versões instaladas](../newtab/THIRD-PARTY-NOTICES.txt) aos avisos que acompanham a instalação. A marca da Nova guia usa o mesmo vetor da extensão. |

Nos estilos da Nova guia, a comparação de trios consecutivos de declarações CSS e Sass sem espaços encontrou `display: none`, `fill: none` e `color: inherit` no calendário. São três regras para seletores diferentes que ajustam a saída da biblioteca. Mantivemos a integração. Os estilos de popup, tema e controles compartilhados, sincronização e VPN também incluem saídas geradas, como `popup-panels.css`, `sync/js/options.css` e `vpn/interface.css`. A comparação de trios se restringiu aos diretórios de fontes `newtab/src`, `dashboard`, `editor` e `engine`.

## Mensagens e traduções

Extraímos literais e texto JSX com o parser do TypeScript, comparamos expressões curtas em inglês e examinamos o catálogo brasileiro da versão 2.6.0 do Tabliss. A busca ignorou diferenças de caixa, pontuação e acentuação. Reescrevemos 30 pares de mensagens, incluindo a legenda inicial, a dica de abertura por número, as instruções de tarefas, a consulta de IP, os detalhes do clima e erros de importação. Os campos já salvos continuam inalterados. Permanecem termos usuais, nomes de serviços, títulos de widgets, medidas e comandos de interface.

O [teste visual](../tests/newtab-visual.test.cjs) percorre as chamadas literais de `t`, verifica os parâmetros entre chaves nas 406 entradas, exige tradução dos 25 títulos de tópicos do Unsplash e dos 287 símbolos do Feather e confere os três avisos com o lockfile e os textos instalados. Os tópicos conservam IDs externos. Nenhum título em inglês coincidiu literalmente com o título de um tópico do arquivo original. O teste não avalia fluência nem resolve todas as chaves construídas em execução.

Na verificação dos demais catálogos, encontramos coincidências literais em categorias de dados da limpeza, estados da sincronização e avisos da VPN. Por exemplo, “Histórico de navegação”, “Ainda não sincronizado” e “Conectando” descrevem operações usuais. A amostra de 525 entradas dos 35 arquivos de idioma da VPN teve 30 correspondências em qualquer idioma da árvore de traduções da Proton. A revisão não certifica a qualidade linguística dos 35 idiomas.

## Distribuição

- A Nova guia registra `GPL-3.0-only` em [package.json](../newtab/package.json) e preserva a [licença](../newtab/LICENSE.txt) e o [histórico de modificações](../newtab/MODIFICATIONS.md). Ao distribuir uma versão modificada coberta, manter os avisos aplicáveis, identificar e datar as alterações, preservar a licença da obra coberta e observar os avisos de interface quando cabíveis. Para distribuição do compilado por download conforme a seção 6(d), indicar junto ao download como obter, sem custo adicional, os fontes correspondentes àquela versão, incluindo os scripts necessários para compilar e instalar. Consulte as seções 1 e 4 a 6 da [GPLv3](https://opensource.org/license/gpl-3-0).
- Na redistribuição de cópias ou partes substanciais sob a [licença MIT](https://opensource.org/license/mit), incluir os avisos de copyright e de permissão. Para as fontes do Material Design, aplicar a [seção 4 da Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0), incluindo a licença, os avisos pertinentes e, se houver modificações, sua identificação nos arquivos alterados. Manter as atribuições de NOTICE quando aplicáveis.
- Fotografias, GIFs, capas, logos de times e favicons exibidos em execução têm origens próprias. Preservar créditos e verificar os termos do provedor antes de redistribuir conteúdos. Este inventário não determina titularidade, compatibilidade jurídica da obra combinada ou direitos sobre mídia externa.

Para repetir a verificação local com as dependências instaladas, execute `node --test tests/newtab-visual.test.cjs`. A inspeção histórica dos ZIPs é separada desses testes.
