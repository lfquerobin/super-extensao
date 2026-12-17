# Política de segurança da Super Extensão

Se encontrar uma possível exposição de dados, acesso indevido a uma conta, perda de dados ou falha de proteção da VPN, comunique o problema em particular.

## Como comunicar

1. Entre no GitHub e abra a aba [Security do repositório](https://github.com/lfquerobin/super-extensao/security). Se aparecer **Report a vulnerability**, use o formulário privado.
2. Se essa opção estiver indisponível, abra uma [issue](https://github.com/lfquerobin/super-extensao/issues/new) apenas para pedir um canal privado ao mantenedor. Basta escrever “Qual canal privado posso usar para um relato de segurança?”. Aguarde o contato antes de enviar detalhes.
3. Reserve para o canal privado a versão da extensão, o navegador e o sistema, o módulo afetado, as condições em que o problema ocorre, o impacto e os passos mínimos com dados fictícios.

Evite descrever a falha em issues, comentários ou pull requests públicos. Mesmo no canal privado, remova credenciais, cookies, tokens, chaves, endereços privados e dados pessoais. Não envie perfis do navegador, backups ou registros completos.

[Orientações do GitHub para relatos privados](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately)

## Se houver possível exposição

- Interrompa a operação afetada. Se a proteção do proxy estiver em dúvida, suspenda a navegação sensível antes de alterar a VPN. Desligar o módulo libera o proxy e as regras de bloqueio da extensão.
- Revogue as credenciais afetadas no serviço de origem e revise as sessões e permissões concedidas. Apagar uma credencial local pode deixar o acesso remoto válido.
- Se o problema envolver sincronização, confira as cópias nos outros dispositivos e o histórico remoto antes de retomar as transferências.

Ao testar, use um perfil descartável e dados fictícios. Registre a versão exibida em `chrome://extensions/` e compare com as [versões publicadas](https://github.com/lfquerobin/super-extensao/releases). Consulte a [política de privacidade](https://github.com/lfquerobin/super-extensao/blob/main/PRIVACY.md) para localizar as informações que precisam ser removidas do relato.
