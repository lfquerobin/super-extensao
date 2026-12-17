# Procedência da limpeza na versão 1.9.49

## O que foi possível confirmar

A referência histórica é a extensão [Auto Clear History on Exit](https://chromewebstore.google.com/detail/auto-clear-history-on-exi/hfdaikgklefacppkadgkncadaoehnlla), de Kuuloa. Os índices [Extension Auditor](https://extensionauditor.com/scan/auto-clear-history-on-exit-hfdaikgklefacppkadgkncadaoehnlla) e [Extpose](https://extpose.com/ext/hfdaikgklefacppkadgkncadaoehnlla) registram a versão 2.0.9. O download do primeiro serviço exigia entrar em uma conta. Os registros públicos consultados não forneceram um pacote verificável da versão 2.0.9. Os arquivos locais examinados tampouco forneceram esse pacote.

O histórico público da Kuuloa consultado começa no [commit da 2.2.0](https://github.com/kuuloa-llc/auto-clear-history-on-exit/tree/f256ffb). A referência usada na análise foi [93267c6](https://github.com/kuuloa-llc/auto-clear-history-on-exit/tree/93267c6e0b0cd65491f7d5ecd81f371677065eec), cujo manifesto indica 2.2.1. A outra referência foi o [primeiro commit da Super Extensão](https://github.com/lfquerobin/super-extensao/tree/2740496), que já continha mudanças locais. Uma coincidência com esse primeiro commit, por si só, não identifica seu autor original.

## Revisão das funções

Comparamos `cleanup.js` (hoje em [`src/cleanup/cleanup.js`](../src/cleanup/cleanup.js)) com os dois workers históricos e `popup.js` com os dois painéis. A triagem procurou sequências de 11 ou mais elementos lexicais, descartando espaços, aspas e parte da pontuação. Também revisamos os caminhos de execução e os dados compartilhados. Os projetos externos foram lidos como texto.

| Área | Observação e decisão |
| --- | --- |
| Seleção manual | O painel agora usa a mesma definição para o perfil seguro e os valores iniciais. O worker rejeita listas recebidas como configuração. Antes, uma lista vazia podia acionar a seleção padrão e apagar o histórico. |
| Exclusão | A referência pública trabalha com uma configuração de proteção e uma revisão das preferências. A Super Extensão verifica as etapas de `ClearRules`, o plano confirmado e o suporte de cada API. Mantivemos a distinção entre `removeCookies` e `remove` e centralizamos a decisão pelo tipo da etapa. |
| Pausa | Os dois produtos usam um alarme e um indicador na barra. Uma única função local agora restaura e atualiza o indicador. O alarme existente continua compatível com pausas já gravadas. |
| Relatório e aviso | A seleção dos itens concluídos passa a servir tanto para determinar o resultado quanto para montar o aviso. Os rótulos são resolvidos uma vez por relatório. Os campos do recibo persistido permanecem legíveis após a atualização. |
| Sessão | A referência pública usa um mapa de operações por sessão e consulta o último relatório. A Super Extensão serializa eventos e guarda o comprovante em `completedCleanupSession`, separado da retenção dos relatórios. Mantivemos a identificação de sessões pendentes e os campos antigos. |

Na comparação final com o projeto público, as sequências curtas ainda encontradas no worker descreviam o recibo, campos de conclusão e a criação do registro de sessão. Preservamos esses formatos. O painel compartilha operações com o primeiro commit local, incluindo atualização dos controles e leitura de estado. Os resultados não excluem adaptações menores ou semelhança funcional com a versão 2.0.9.

## Mensagens

Comparamos os valores de `message` das 254 entradas de cada catálogo de `_locales` com as duas referências, por idioma. Revimos os textos de pausa sem prazo, andamento e ausência de registros. Permanecem rótulos usuais de interface, nomes de categorias do navegador e durações, como “Cookies”, “Manual” e “1 hora”. As chaves antigas foram preservadas para a tradução da interface. O catálogo distribuído é regenerado por `npm run build:i18n`.

## Licença

O [arquivo de licença do commit público](https://raw.githubusercontent.com/kuuloa-llc/auto-clear-history-on-exit/93267c6e0b0cd65491f7d5ecd81f371677065eec/LICENSE) identifica Kuuloa LLC e o ano de 2026. A [licença MIT](https://opensource.org/license/mit) exige a inclusão do aviso de direitos autorais e da permissão em cópias ou partes substanciais do software abrangido. A [cópia local integral](kuuloa-MIT.txt) corresponde ao commit público comparado. Caso uma distribuição inclua material coberto nessas condições, o aviso deve acompanhar a distribuição, inclusive quando empacotada.

A licença da versão 2.0.9 segue sem confirmação direta. Se uma cópia autêntica for localizada, confira o identificador, a versão e os avisos do próprio pacote antes de atribuir a ele a licença de uma versão posterior. Esta revisão registra a procedência técnica e as condições documentadas, sem concluir autoria exclusiva.
