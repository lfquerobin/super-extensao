# Próximos passos da Super Extensão

Consulte o [histórico de versões](CHANGELOG.md) para ver o que já foi entregue e o [roteiro de validação](docs/validacao.md) para repetir os cenários. O [inventário de origens](docs/atualizacoes-origens.md) documenta a migração dos módulos.

## Prioridades da série 2.1

1. **Publicação.** Conferir o resultado do [GitHub Actions](https://github.com/lfquerobin/super-extensao/actions/workflows/testes.yml) para o commit da versão. Em cada [release](https://github.com/lfquerobin/super-extensao/releases), verificar o SHA-256 do ZIP e instalar o pacote em um perfil temporário. Testar a atualização na mesma pasta, com preferências, favoritos e posições de leitura de teste.
2. **Módulos e interface.** Alternar entre popup e painel lateral. Desativar e reativar Sincronização, recarregar o navegador e confirmar que as preferências persistem. Repetir as provas do leitor com notas de rodapé, alteração de largura e rolagem até a última linha.
3. **Acesso a serviços.** Simular credenciais rejeitadas, conferir a opção de nova autorização e validar que a recuperação preserva perfis e dados locais. Repetir com contas de teste autorizadas conforme a tabela de [validação em uso real](#validação-em-uso-real).

## Auditoria contínua

Registre o commit, as versões dos navegadores e as medições antes e depois de cada correção. Repita os cenários isolados no Docker e no Helium com perfil temporário. As [medições anteriores](docs/validacao.md#resultado-da-1977) servem de referência para novas comparações.

| Prioridade | Área | O que verificar |
| --- | --- | --- |
| Alta | Segurança, permissões e privacidade | Relacionar cada permissão a um recurso. Conferir armazenamento, logs, mensagens e destinos de rede, inclusive com o recurso desligado. |
| Alta | Consumo e inatividade | Medir CPU, memória, inicialização e despertares do worker com os módulos ligados, desligados individualmente e todos desligados. Conferir alarmes, scripts e requisições que permanecem ativos. |
| Média | Código e tamanho da distribuição | Revisar arquivos e estilos sem uso, dependências diretas e tamanho de cada pacote compilado. Comparar instalação limpa e builds antes de remover candidatos. Consultar a [triagem do repositório](docs/auditoria-integridade.md#triagem-do-repositório--1952). |
| Média | Falhas e recuperação | Simular rede indisponível, interrupção durante a gravação, suspensão do worker e reinício. Conferir rascunhos, novas tentativas, integridade dos dados e ausência de operações duplicadas. |
| Normal | Compatibilidade e acessibilidade | Comparar Helium, Chrome, Edge e Brave. Testar zoom de 125%, 150%, 175% e 200%, contraste, teclado e leitor de tela nos dois temas e idiomas. |

## Validação em uso real

Use dados de teste e registre a versão, o ambiente e o resultado observado. As verificações com contas e redes reais dependem de autorização do usuário.

| Área | O que falta verificar | Critério de conclusão |
| --- | --- | --- |
| [Favoritos no Drive](docs/sync-engine.md) | Repetir alterações concorrentes, revogação de OAuth, bloqueio remoto, revisão rejeitada e interrupção do worker. A convergência básica entre navegadores já foi confirmada | Retomar sem duplicações, preservar a criptografia e sinalizar conflitos antes de sobrescrever dados |
| [Favoritos no Git](docs/sync-engine.md) | Usar dois perfis reais em um repositório de teste, inclusive com gravações concorrentes e perda de resposta | Conferir o resultado em ambos os perfis, o histórico remoto e a retomada pelo diário |
| [VPN](docs/vpn-validacao-pc.md) | Testar perda de rede, suspensão, reinício, disputa do proxy, troca de servidor, login negado e saída. Medir IP, DNS, IPv6 e WebRTC nas transições e com regras por site | Comparar tráfego, indicador e bloqueio. Conferir reconexão, cancelamento, liberação explícita e restauração dos controles |
| [Limpeza](docs/limpeza-por-site.md) e Abas | Fechar pelo X, interromper a limpeza e reabrir. Usar várias janelas e, se autorizado, modo anônimo | Respeitar pausa e listas por tipo, relatar falhas parciais e preservar abas fixadas |
| [Nova guia](docs/newtab-engine.md) | Conferir editor, imagens, Mapa de favoritos, sessões e várias abas com dados de teste. Exercitar os [provedores de imagens](docs/newtab-images.md) | Restaurar personalizações após reinício e explicar falhas de serviços sem apagar configurações |
| [Interface](docs/ui-components.md) | Ampliar a cobertura com janela visível, leitor de tela, tema do sistema e painéis autenticados nos dois idiomas | Alcançar controles e diálogos por teclado sem cortes, inclusive com zoom e textos longos |

## Evolução técnica

- **Persistência da Nova guia.** Medir o tempo de abertura e gravação com layouts grandes. Testar alterações simultâneas em duas abas e dois dispositivos, inclusive edição concorrente com exclusão. Verificar se uma alteração antiga pode restaurar um item removido e se a migração de formatos preserva os dados após uma interrupção. Partir dos [limites documentados do motor](docs/newtab-engine.md).
- **Recuperação de favoritos.** Medir tempo e espaço em importações grandes. Planejar consulta e restauração dos backups internos e assistência para resolver conflitos. O [backup de perfis](docs/sync-interface.md) transfere configurações e não restaura a árvore de favoritos.
- **Sincronização.** Definir a propriedade dos itens em pastas sobrepostas e a migração dos perfis de abas. Planejar a substituição gradual do cadastro, autenticação, armazenamento e agendamento legados, preservando IDs e prevendo recuperação de caches e mapeamentos. Ver [migração](docs/sync-migration.md).
- **Manutenção.** Reavaliar os [alertas de dependências da VPN](docs/vpn-dependencias.md) e a [integridade do projeto](docs/auditoria-integridade.md). Preservar fontes, licenças e instruções de compilação. Acompanhar o consumo de memória do teste do Mapa após o limite de dois processos.
