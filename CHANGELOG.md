# Histórico de alterações

Notas para quem instala a extensão. Para resultados de testes e limitações, consulte a [validação](docs/validacao.md) e os [registros históricos](docs/historico.md).

## 2.2.38

- O backup criptografado guarda o caminho da pasta de favoritos. A importação seleciona a pasta quando há uma única correspondência e pede a escolha manual se o caminho estiver ausente ou duplicado.
- Se a pasta local não estiver configurada ou tiver sido removida, a sincronização orienta a escolher outra pasta em **Configurar**.

## 2.2.37

- A extensão mantém o mesmo ID e os mesmos redirecionamentos do Google Drive e do Spotify em pastas diferentes no Chromium.
- **Antes de atualizar da 2.2.36 ou anterior**, faça um backup criptografado dos perfis. A primeira mudança de ID separa o armazenamento da instalação antiga. Siga as [instruções de migração](README.md#instalar-ou-atualizar).

## 2.2.36

- O backup criptografado com um perfil do Drive inclui o Client ID e o Client Secret cadastrados em **Conexões**. A importação pede confirmação antes de substituir credenciais diferentes. Autorize o Drive novamente após importar.

## 2.2.35

- Na busca do mapa, digite um domínio como `rockstar.com` e pressione **Enter** para abrir o site por HTTPS. Isso também funciona ao editar um endereço com **Tab**.
- Apagar o endereço temporário volta à busca vazia. O aviso de URL inválida deixa de aparecer durante a digitação.

## 2.2.34

- Na busca do mapa, **Tab** permite editar o endereço de um favorito ou resultado do histórico para uma única abertura. **Esc** volta à pesquisa.
- **→** no fim do texto passa para o Google. **←** no início volta à busca do mapa.

## 2.2.33

- Ao reiniciar o navegador, a sincronização de abas no Git e no Google Drive reconhece janelas e grupos pelo conteúdo. Uma restauração parcial deixa de apagar do arquivo remoto as abas que ainda não abriram.
- Grupos sem nome continuam sem nome. Abas fechadas em outro dispositivo deixam de reaparecer só porque o navegador mudou os identificadores da sessão.
- Ao escolher uma pasta de favoritos, você recebe um aviso se o navegador informar que já sincroniza essa pasta.

## 2.2.32

- A verificação de limpeza profunda acompanha todas as origens elegíveis observadas. A fila não descarta mais as entradas anteriores ao chegar a 24 sites.
- A extensão verifica até 25 origens por lote e agrupa abas repetidas. As pendências continuam válidas por até sete dias.

## 2.2.31

- A [verificação automática](docs/limpeza-por-site.md#verificação-ao-fechar-a-última-janela) acompanha até 24 origens elegíveis e retoma as consultas pendentes quando você volta aos sites. A extensão não reabre páginas para verificar dados.
- O relatório separa a execução da limpeza, as origens pendentes e os dados observados na revisita. O site pode ter recriado esses dados.
- O cache público do leitor e o histórico sem filtros de sites podem ser consultados mesmo sem abas abertas.

## 2.2.30

- Adiciona [limpeza profunda opcional](docs/limpeza-por-site.md#limpeza-profunda) de IndexedDB, Cache Storage, service workers, arquivos privados de sites e cópias públicas offline do leitor. Todos os novos controles começam desligados.
- A limpeza profunda de sites combina as quatro listas de proteção. O histórico de limpeza mostra quantas origens abertas puderam ser verificadas e quantas ainda apresentavam dados.
- Os modos Seguro, Padrão e Forte continuam limitados às categorias básicas.

## 2.2.29

- A nova guia envia a última edição pendente antes de fechar a conexão de armazenamento.
- A inicialização dos módulos e os alarmes de VPN e sincronização fazem uma nova tentativa em caso de falha temporária.
- A sincronização preserva a fila periódica sem rede, retoma a inicialização após uma falha e continua com os demais perfis quando uma execução falha.
- Protege os dados de perfis contra sobrescrita quando o armazenamento está ilegível. A recuperação consulta o estado pendente sem abrir todos os backups.
- Repete a leitura de vínculos de favoritos e a gravação do estado final quando falham, sem repetir o envio remoto.

## 2.2.28

- Reduz a memória usada pelo mapa e pela busca em coleções grandes de favoritos. O mapa reutiliza um único índice para posicionar e localizar cartões.
- A busca evita juntar título e endereço em uma cópia por favorito e limita o trabalho de remoção de duplicatas do histórico aos endereços consultados.
- Adiciona [testes de resistência e limites de memória](docs/validacao.md#desempenho-da-2228) para detectar regressões.

## 2.2.27

- Restringe os comandos de sincronização e VPN às telas que precisam deles e limita o acesso dos scripts de sites ao armazenamento da extensão.
- Evita redirecionar envios Git e requisições autenticadas. Se o destino exigir um redirecionamento, informe a URL final no perfil.
- Evita guardar respostas da API da VPN e consultas autenticadas do GIPHY e Unsplash no cache HTTP. Reduz detalhes privados nos registros de falha.

## 2.2.26

- Remove as dependências descontinuadas glob e inflight dos testes da nova guia.
- Automatiza a auditoria diária de dependências e a conferência dos arquivos compilados antes da publicação.
- Confere a gravação das imagens antes de recarregar a nova guia nos testes e repete os cenários de restauração de imagem e retorno da VPN no Helium.

## 2.2.25

- Atualiza as dependências de sincronização, VPN, nova guia e testes, incluindo o processamento de favoritos HTML com htmlparser2 12 e domutils 4.1.2.
- O teste de retorno após a reconexão da VPN usa um clique do navegador e identifica em que etapa uma navegação foi interrompida.

## 2.2.24

- A limpeza ao fechar a última janela usa uma janela auxiliar temporária e preserva a recuperação na próxima abertura.
- Ao preservar sites por 7, 14 ou 28 dias, a limpeza remove todas as visitas fora da lista e as visitas mais antigas nos sites da lista. O período anterior de 30 dias passa para 28 dias.
- O relatório indica falha parcial quando algumas URLs já foram removidas e a limpeza do histórico é interrompida.

## 2.2.15

- Corrige a caixa de seleção que aparecia atrás do interruptor de abertura em guia privada no mapa de favoritos quando a opção era herdada da pasta.

## 2.2.14

- Mantém o ID e o segredo OAuth do Google Drive neste navegador. Atualize todos os dispositivos antes de sincronizar. Arquivos antigos podem conter esses valores. A próxima gravação das configurações no destino os remove, mas cópias anteriores podem continuar no histórico.
- Permite procurar e restaurar credenciais anteriores em backups locais pela tela Conexões. A restauração geral preserva as credenciais atuais. As mensagens de erro identificam a etapa da autorização sem exibir códigos de login ou tokens.
- Corrige a gravação de alterações simultâneas na nova guia e evita que uma gravação antiga da VPN interfira em outra sessão.
- Melhora o foco na busca de configurações, o layout em painéis estreitos e os indicadores de gravação automática.

## 2.2.13

- Reduz o trabalho de renderização do mapa ao rolar colunas longas e mover o ponteiro. As ações dos links continuam acessíveis pelo mouse e pelo teclado.
- Mantém Blood nas colunas. A taxa de quadros depende também da composição gráfica do navegador e do sistema.

## 2.2.5

- Otimiza a comparação de inventários de favoritos com um único mapa de contagens, preservando duplicatas, caminhos e todos os resultados. A reconciliação, a proteção contra exclusões, a sincronização e a interface permanecem inalteradas.
- Mantém as rotinas Blood já ativadas no mapa de favoritos.

## 2.2.4 — Blood WASM experimental

- Branch de laboratório: cálculos de câmera, corredores e janelas de colunas do mapa em Blood 0.0.20, com fallback automático para TypeScript. Por padrão, só o recorte de colunas usa WASM; câmera e corredores são opcionais no modo de diagnóstico. Nenhuma alteração de interface, preferências ou dados.
- Não é uma atualização estável; compare o desempenho antes de promover.

## 2.2.3

- A opção de pesquisar no Google aparece por último, depois do histórico.
- Com as animações do Windows desativadas, a câmera do mapa responde sem suavização e o fundo fica parado.

## 2.2.2

- O histórico na busca do mapa mostra o ícone de cada site. As páginas com mais visitas aparecem primeiro. Em caso de empate, a visita mais recente tem prioridade.

## 2.2.1

- A busca do mapa mostra primeiro os favoritos mais abertos pelo mapa, depois os demais favoritos, as pastas e as páginas do histórico. Endereços que já aparecem nos favoritos da busca não se repetem no histórico.
- O navegador pode pedir permissão para consultar o histórico local ao atualizar a extensão.

## 2.2.0

- O mapa reaproveita conexões e itens durante a navegação e localiza diretamente o trecho visível de pastas grandes. O movimento do fundo acompanha os quadros da tela.
- A pesquisa reutiliza resultados ao continuar digitando. Alterações de cor, ícone e privacidade atualizam os dados necessários sem reler todos os favoritos.
- A biblioteca evita filtrar capítulos enquanto a estante está fechada. O progresso do Spotify é atualizado separadamente da capa e dos controles.
- Relógios pausam a atualização visual em abas ocultas e retomam o horário atual ao voltar.

## 2.1.36

- O fundo do Spotify usa ampliação bicúbica com recorte central. A miniatura e a capa aberta também ajustam a resolução à densidade da tela, com redução de alta qualidade quando necessário.

## 2.1.35

- A capa ampliada do Spotify respeita o tamanho original até 640 px e usa redução de alta qualidade em janelas menores. O fundo escurece sem desfoque e a capa ganha cantos arredondados e sombra.

## 2.1.34

- Na biblioteca do GitHub, use Atualizar ao lado da contagem de arquivos Markdown para consultar o repositório aberto sem perder a busca ou o filtro de favoritos.

## 2.1.33

- Ajustamos o painel lateral, as opções e os avisos de proteção para telas estreitas.
- Unificamos controles da Nova guia, da sincronização e da VPN, com melhorias nos rótulos e no foco pelo teclado.
- Os títulos do leitor agora acompanham o tamanho do texto e as mensagens longas da Nova guia quebram linha.

## 2.1.32

- A VPN agrupa domínios nas regras de proteção do túnel dividido. Se o navegador não comportar a lista, a extensão avisa antes de substituir a configuração salva.
- A primeira sincronização reconhece repositórios vazios em servidores Git antigos, incluindo o Git 2.39.5.
- Se a gravação de uma pausa ou retomada falhar, a limpeza restaura o alarme da pausa anterior. Uma retomada automática que falhar será tentada novamente.
- A seção Módulos explica o efeito de desativar cada recurso em português e inglês. O interruptor mostra o estado atual.

## 2.1.31

- No modo de inclusão, o site `protonvpn.com` segue a lista de sites escolhidos. A VPN usa um endereço técnico para verificar a conexão.
- A VPN orienta como proceder quando o navegador indica problemas de DNS, certificado, rede, proxy ou autenticação. Uma recusa de acesso pode indicar um bloqueio da rede.
- A tabela de carga dos servidores ocupa menos espaço. A pesquisa reaproveita os resultados durante a digitação e o indicador atualiza apenas as abas afetadas por uma navegação.
- A sincronização pausa quando um arquivo confirmado como criptografado reaparece em texto claro no mesmo perfil. Ela também preserva o progresso ao encontrar um endereço recusado pelo navegador.

## 2.1.30

- A escolha entre popup e painel lateral e as pastas acompanhadas pela limpeza passam a acompanhar o perfil de configurações criptografado.
- O nome de exibição de um repositório já cadastrado no mapa é salvo automaticamente. A troca de credencial continua exigindo verificação.

## 2.1.29

- A sincronização mantém a barra de progresso e a data da última execução sem avisos de sucesso. Os resultados da limpeza ficam no histórico. Mover e remover favoritos também acontece em silêncio.

## 2.1.28

- O salvamento acontece em silêncio. A interface só mostra avisos de gravação quando há um erro ou um campo inválido.

## 2.1.27

- A extensão deixa de exibir avisos de sucesso. Erros continuam visíveis, com nova tentativa quando disponível. As notificações de limpeza automática e desconexão da VPN passam a avisar apenas em caso de erro.

## 2.1.26

- O botão “Limpar agora” saiu do cabeçalho e continua disponível em Limpeza → Geral.

## 2.1.25

- Em Importar dos favoritos, escolha uma pasta para adicionar automaticamente novos domínios à lista de limpeza selecionada.

## 2.1.24

- No modo padrão do Google Drive, a sincronização tenta novamente até duas vezes se os favoritos locais mudarem durante o processo.

## 2.1.23

- A sincronização bidirecional de favoritos e abas via Git retoma automaticamente quando outro dispositivo atualiza o arquivo durante a confirmação de um envio já aceito.

## 2.1.22

- A tela de edição dos perfis de sincronização tem títulos alinhados, espaço entre as abas e instruções junto ao campo de senha.

## 2.1.21

- O widget Links sincroniza os endereços portáveis mesmo quando há links com credenciais locais.
- A sincronização inclui estilos de pastas, contagem de aberturas, CSS personalizado, galerias inativas, recentes da VPN e do leitor, estado das abas e configurações dos perfis.

## 2.1.20

- Perfis de sincronização com senha incluem automaticamente as configurações da extensão e as chaves cadastradas, incluindo as dos repositórios da biblioteca. As sessões de login continuam locais.

## 2.1.19

- Perfis Git podem proteger o arquivo inteiro de favoritos ou abas com uma senha de criptografia opcional.

## 2.1.18

- O leitor de Markdown mantém a posição ao redimensionar a janela logo após reabrir um capítulo.
- A distribuição inclui o ZIP instalável, o arquivo de verificação SHA-256 e os avisos de terceiros.
- O guia de instalação agora tem capturas dos temas claro e escuro e uma versão em inglês.
- Os scripts de limpeza, proteção de abas e parte do popup passaram para `src/`. Atualize todos os arquivos, inclusive essa pasta.

**Antes de instalar**, confira a limpeza automática. Ela vem ativada para o histórico de navegação. Para preservá-lo, desative Limpeza em Módulos antes de fechar a última janela.

## 2.1.17

- Notas de rodapé no leitor de Markdown podem ser consultadas ao passar o ponteiro ou navegar pelo teclado.

## 2.1.16

- A rolagem permite alcançar a última linha visual do capítulo.

## 2.1.15

- O rodapé do leitor deixa de exibir notificações vazias da biblioteca.

## 2.1.14

- Ajustes de largura e de posição de leitura durante a redistribuição do texto.

## 2.1.13

- Recuperação de credenciais rejeitadas na sincronização, no GitHub, no Spotify, na VPN e nos provedores de fundos.

## 2.1.12

- Reconexão do Google Drive a partir de erros da sincronização e alinhamento do ícone de erro.

## 2.1.11

- Correções de limpeza, estado das abas, roteamento da VPN e integridade das credenciais.

## 2.1.10

- Escolha entre popup e painel lateral em Módulos.

## 2.1.9

- Biblioteca do GitHub na Nova guia com repositórios salvos e tokens criptografados localmente.

## 2.1.7 e 2.1.8

- Sincronização de configurações criptografadas com restauração seletiva e integração ao arquivo de favoritos ou abas.
