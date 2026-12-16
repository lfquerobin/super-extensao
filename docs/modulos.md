# Módulos opcionais — 1.9.52

Implementado em 15/11/2026. A área **Módulos** fica sempre acessível no popup, mesmo quando todos os recursos estão desligados. Cada interruptor salva automaticamente e recarrega a extensão para encerrar os motores, listeners e temporizadores da instância anterior. A interface informa esse recarregamento antes da alteração. Não há botão Salvar nem remoção dos dados pessoais.

Se a gravação falhar, o interruptor volta ao estado confirmado. **Tentar novamente** repete a escolha que falhou. Ao desativar Limpeza, Sincronização ou VPN, a extensão tenta fechar os avisos do próprio módulo que ainda estão visíveis.

## Efeito de cada interruptor

| Módulo | Desligado |
| --- | --- |
| Limpeza | Recusa a limpeza manual e interrompe a automação. Descarta a limpeza e o aviso pendentes da sessão anterior. Preserva listas e preferências e restaura pausas ainda válidas ao reativar. |
| Autoplay | Remove o registro dos scripts em sites novos e restaura os métodos de mídia/shadow DOM e observers instalados nas páginas alcançáveis já abertas. As regras de domínio permanecem armazenadas. |
| Abas | Desliga a proteção e a organização. Se houver outra aba na janela, a extensão pode fechar a reserva fixada que ainda reconhece como sua. Se for a última ou estiver sem registro de sessão, a página de reserva vira uma nova guia desafixada. Abas que já navegaram ou estão navegando para outro endereço são preservadas. Veja a [validação da 1.9.50](historico.md#resultado-da-1950). |
| Sincronização | Não inicializa o bundle do worker, não agenda operações e recusa comandos. Perfis, credenciais, cache e backups permanecem. |
| VPN | Desconecta a sessão de rede, libera proxy e política WebRTC próprios e remove somente as regras DNR e alarmes da VPN. Desativa a integração nas páginas de login acessíveis já abertas e deixa de injetá-la nas novas. Conta e configurações são preservadas. |
| Nova guia | Não carrega `main.js`, polyfills do dashboard, React, widgets ou provedores de imagens. Exibe uma página simples com acesso às configurações. Layout, notas, imagens e chaves permanecem armazenados. |

Todos começam ligados quando a preferência ainda não existe. As chaves locais `superModules:<id>` contêm somente booleanos e são independentes; valores inválidos não habilitam um módulo. Essas chaves não fazem parte dos backups de perfis/favoritos ou da configuração exportada da Nova guia.

## Aplicação e recuperação

`modules.js` contém o contrato das preferências. `module-host.js` é o despachante comum do worker. Os bundles de sincronização/VPN são registrados como funções e só são executados depois da leitura da preferência. Os componentes da interface também verificam a configuração antes de carregar os painéis; abrir a página de sincronização ou as páginas legadas VPN diretamente respeita o bloqueio.

O host registra de forma síncrona os pontos de entrada que precisam acordar o service worker, incluindo mensagens, alterações de favoritos, alarmes e autenticação do proxy. Depois de ler a configuração, encaminha o evento somente ao módulo habilitado. Isso evita perder o primeiro evento enquanto o armazenamento responde. Com os módulos desligados, o despachante e as preferências comuns permanecem; os motores não são inicializados. Não se tenta importar módulos novos de forma dinâmica em um service worker instalado. [Modelo de importação do Chromium](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/content/browser/service_worker/es_modules.md).

Uma alteração prepara os módulos, aguarda limpezas pendentes e recusa o recarregamento durante sincronização ativa, para não interromper o Git ou perder uma operação. Desligar VPN só é confirmado depois de liberar os controles próprios e conferir o resultado. Uma falha não marca o módulo como desligado; alarmes e registros de scripts anteriores são restaurados quando a gravação falha. Se a tentativa já desconectou a VPN, ela pode permanecer desconectada mesmo com o interruptor ainda ligado: o erro é mostrado, e não se reconecta silenciosamente para desfazer a escolha.

Scripts de conteúdo passam a ser registrados por `chrome.scripting` conforme Autoplay/VPN estejam ligados. O registro persiste entre sessões e é conferido sem reinstalação desnecessária a cada despertar. No Chromium 119 ou superior, Autoplay também usa `matchOriginAsFallback` para frames de origem herdada. Em versões anteriores, o registro mantém o suporte a frames HTTP/HTTPS; recarregar abas abertas é recomendado após qualquer mudança de módulo. [Contrato da API de scripts registrados](https://developer.chrome.com/docs/extensions/reference/api/scripting#type-RegisteredContentScript).

## Armazenamento e Autoplay

A cada inicialização, o worker pede ao navegador que restrinja `storage.local` e `storage.sync` às páginas da extensão e ao worker. Uma falha da API é registrada por área, sem incluir os valores salvos e sem interromper a recuperação da VPN e da limpeza.

O script isolado de Autoplay solicita somente a decisão do próprio frame. O worker identifica o endereço pelos dados do remetente fornecidos pelo navegador e reutiliza as regras em memória até uma alteração. Uma mudança avisa as abas abertas para consultar novamente a decisão. A lista de domínios permanece no worker. Se a consulta falhar, o frame mantém a última decisão e, antes da primeira resposta, bloqueia a reprodução automática.

## Limites do pacote

Desativar não apaga arquivos da pasta instalada, não reduz as permissões obrigatórias declaradas no manifesto e não desinstala parte de uma extensão. Uma distribuição fisicamente menor, com menos permissões, exige gerar outro pacote/manifesto.

O navegador define a substituição da Nova guia no manifesto, por `chrome_url_overrides`. O interruptor desliga o dashboard e suas atividades, mas mantém uma página local simples; não promete restaurar a página nativa do navegador. [Documentação oficial sobre a substituição de páginas](https://developer.chrome.com/docs/extensions/develop/ui/override-chrome-pages).

## Validação

Na versão 1.9.26, passaram 652 testes automatizados, a verificação de tipos da VPN, `check:ui` e `check:integrity`.

No Edge 159.0.4402.55, em perfil temporário, `scripts/check-modules-native.cjs` desligou os seis módulos pela interface. O teste conferiu a liberação do proxy, WebRTC e regras de rede, a remoção da integração de login em página simulada, a restauração do método de mídia e a remoção da aba de reserva após mudar outro módulo. Também verificou a ausência de scripts registrados, alarmes dos motores e painel da Nova guia, além da reativação de Sincronização e VPN com dados fictícios. A validação não usou contas pessoais nem sincronização remota real.
