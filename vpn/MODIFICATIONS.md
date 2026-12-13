# VPN da Super Extensão

## Implementação e compatibilidade na 1.9.47

A configuração do serviço em `runtime/config.ts` usa o identificador de destino do fork e a versão de protocolo para conversar com a Proton. A identidade da instalação continua definida pelo manifesto da Super Extensão. A página oficial de autorização e os endpoints de conta e de proxy permanecem no serviço Proton.

A Super Extensão passou a manter o carregamento dos recursos do painel, o armazenamento com fila por chave no mesmo contexto, a leitura de localização e grupos da conta, a negociação do catálogo v1/v2, a leitura binária de status e o controle de tempo de cache. O worker usa 15 mensagens de autoria local em inglês e 35 catálogos regionais. O material de marketing, o pedido de avaliações, o cliente de relatórios, a telemetria e o registro bruto de mensagens foram retirados. As antigas chaves de preferências permanecem intactas. As bandeiras e os dados de fusos vêm de bibliotecas independentes identificadas em [dependências](../docs/vpn-dependencias.md).

Os adaptadores de HTTP, renovação, mensagens, credenciais do proxy, seleção de servidor, histórico e preferências foram reimplementados. O controlador Chromium usa as regras do motor local. Foram removidos o caminho de proxy por requisição de outros navegadores e a injeção antiga de respostas de login. Os contratos de `source/bridge.ts` e as chaves `superVpn:` continuam acessíveis. A área administrada lê primeiro `superVpn:config` e, na ausência dessa chave, a política histórica `bex-config`. O esquema ainda aceita campos de telemetria e relatórios para manter a leitura das políticas antigas. O produto não envia esses dados.

### Procedência e limites

O ponto de comparação foi a primeira integração local, `f121a81:vendor/proton-source/source/js`. Ela já incluía adaptações. Antes da consolidação das preferências, a comparação dos arquivos TypeScript dessa árvore com os fontes de `runtime`, `engine` e `source`, normalizando fins de linha, encontrou as sete coincidências integrais abaixo. Os identificadores são os prefixos dos blobs históricos. A tabela descreve o estado intermediário. Os caminhos são relativos a `vpn/runtime/`.

| Arquivo | Blob | Função preservada |
| --- | --- | --- |
| `transmit.ts` | `dbeb90a` | Liga o relay local de autorização à janela e à API do navegador. |
| `account/user/clientconfig/forgetClientConfig.ts` | `c36fcb5` | Encaminha a remoção do cache de política obsoleto ao sair da conta. |
| `notifications/notificationsEnabled.ts` | `4a138b6` | Vincula a preferência `notifications-enabled`. |
| `vpn/storedAutoConnect.ts` | `23aa3ce` | Vincula a preferência `auto-connect`. |
| `vpn/storedSecureCore.ts` | `d9a6c71` | Vincula a preferência `secure-core`. |
| `vpn/storedSplitTunneling.ts` | `d0a6ec7` | Vincula a lista de regras `split-tunneling`. |
| `webrtc/storedPreventWebrtcLeak.ts` | `308b8d0` | Vincula a preferência histórica `prevent-webrtc-leak`. A proteção permanece obrigatória com a VPN ativa. |

Na versão publicada, `vpn/feature-storage.ts` mantém o vínculo tipado dos cinco formatos com seus registros locais. A preferência de notificações usa uma chave local diferente do identificador da política. O logout invalida o cache obsoleto na fila de armazenamento. Os seis módulos antigos de preferência e descarte saíram da compilação e da árvore. A nova entrada `transmit.ts` verifica a origem da página e impede a instalação de listeners duplicados ao reativar o módulo. Os testes de `tests/vpn-product.test.cjs` exercitam os dois contratos.

O restante das coincidências longas encontradas em uma segunda comparação de sequências de quatro ou mais linhas normalizadas corresponde a listas de importações em `runtime/state.ts` e `runtime/tools/proxy.ts`, campos de sessão em `runtime/account/Session.ts`, contratos de política em `engine/features.ts` e valores da API em `engine/webrtc.ts`, incluindo declarações de tipos. Essa comparação não comprova autoria exclusiva nem exclui trechos menores ou adaptações. Mantêm-se GPL-3.0, a referência histórica abaixo e os avisos das bibliotecas. A compilação não requer checkout da extensão Proton.

Em Edge 159 com perfil descartável, `check-vpn-native.cjs` passou nos dez cenários de proxy e proteção com zero pedidos diretos antes da liberação. `check-vpn-auth-native.cjs` passou nos quatro cenários de desafio 407 após ajuste da remoção assíncrona do perfil temporário. Essas verificações usam proxy local. Login, renovação, logout, suspensão e troca de servidor têm cobertura simulada. Permanecem pendentes a revisão das traduções por falantes nativos e a validação com conta real, incluindo DNS, IPv6 e WebRTC sob queda de rede.

## Extração final — 1.7.56

O worker e o relay Chromium usam o pacote e o build da Super Extensão em `vpn/`. Os adaptadores de protocolo foram incorporados a `vpn/runtime` com a licença GPL-3.0. Foram removidos os pontos de entrada, a interface e o empacotamento da extensão Proton standalone. Os formatos da conta, os endpoints e as traduções continuam compatíveis com o serviço.

## Integração na Super Extensão 1.5.0

Origem: https://github.com/ProtonVPN/proton-vpn-browser-extension
Commit upstream: 71d7d86f164a2ee8e50ce5a389c9e5cbe0fd6883 (1.3.6).
Licença original: GPL-3.0, preservada em LICENSE.

Alterações locais:
- Lista expansível de todos os servidores gratuitos abaixo de País mais rápido, com contagem, bandeiras, ocupação e manutenção; coleta recursiva por cidade e país, sem duplicar IDs.
- Histórico local de conexões recentes disponível para contas Free e pagas, com controle para desativar e apagar o histórico.
- Tema visual da Super Extensão em `vpn-theme.css`, painel fluido e memória da página e rolagem da VPN.
- Ponte de login Chromium para o ID próprio da Super Extensão: estado local obrigatório, resposta ao solicitante e preservação do fluxo de outras extensões.
- Tela de entrada com identidade da Super Extensão, orientação para usar a conta Proton e botão de login direto. Solicitação de proxy limitada às origens HTTP/HTTPS declaradas no manifesto, com erros e recusa de permissão visíveis.
- Interface completa (`simplifiedUi=false`) para selecionar os servidores autorizados pelo plano; a verificação de tier continua na UI e também ocorre no worker antes de conectar.
- Tunelamento dividido local para contas Free e pagas, incluindo os modos incluir e excluir, persistência e atualização da conexão ativa.
- Ativos compilados em `vpn/`, worker compartilhado e mensagens em `super-vpn`.
- Armazenamento em `superVpn:`, sem acesso às preferências dos demais módulos.
- Tema global escuro/claro/sistema, sem configuração de tema independente para a VPN.
- Relay de login MV3 restrito às origens exatas account.proton.me e account.protonvpn.com e a mensagens fork; validação de state mantida pelo Proton.
- Sem abertura automática de onboarding, alteração do ícone global, telemetria ou envio de relatórios Sentry.
- Guarda temporária de tráfego na inicialização somente quando houver uma conexão VPN anterior a recuperar.

O manifesto original é referência de compilação; o manifesto da Super Extensão controla permissões e identidade da extensão integrada. A identidade pública da extensão oficial não é copiada.


## Login local 1.7.20 — 12/11/2026

A resposta de `beginLogin` é validada antes da abertura da aba: envelopes de erro, inclusive avisos, são propagados; somente uma URL de autorização na origem solicitada é aceita. Isso impede que um objeto de erro chegue a `tabs.create` como propriedades da aba. Não altera o protocolo, o estado de login nem as credenciais.

## Manutenção local 1.7.17 — 12/11/2026

Dependências estáveis compatíveis atualizadas e lockfile renovado. Sentry continua desativado. AJV 8 é explícito para o build Webpack; Node mínimo do módulo passa a 24.11.0. `decompress` foi substituído por `fflate` no reempacotador, que não extrai arquivos nem executa shell, preserva o destino em falhas e normaliza datas/ordem. `archiver`, sem uso nas fontes presentes, foi removido. Licença GPL-3.0 original e avisos preservados. Detalhes e alertas dessa revisão em `../docs/vpn-dependencias.md`.
