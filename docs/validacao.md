# Validação da Super Extensão

[Reproduzir a suíte](#reproduzir-a-suíte) · [Checklist manual](#checklist-manual) · [Registro de evidências](#registro-de-novas-evidências) · [Resultados no GitHub](https://github.com/lfquerobin/super-extensao/actions/workflows/testes.yml)

## Recuperação de falhas da 2.2.29

Para reproduzir os cenários com dados sintéticos, execute na raiz do projeto, com as dependências instaladas, o comando abaixo.

```sh
node --test tests/modules.test.cjs tests/audit-newtab.cjs tests/audit-vpn.cjs tests/sync-native.test.cjs tests/sync-background.test.cjs
```

| Falha simulada | Resultado esperado |
| --- | --- |
| Falha na leitura inicial dos módulos | Repete a leitura uma vez e respeita os módulos desativados. Se ambas falharem, mantém os módulos parados. |
| Encerramento da nova guia antes do temporizador de gravação | Envia o valor mais recente e aguarda a operação antes de fechar a conexão. |
| Criação do alarme de VPN ou sincronização indisponível na primeira tentativa | Consulta e configura novamente o alarme sem duplicar o ouvinte. |
| Agendador periódico sem rede | Adia a fila até uma avaliação com rede disponível. |
| Lista de perfis nula, truncada ou com registros de formato inválido | Recusa a gravação e conserva os dados originais. Não tenta reconstruir dados corrompidos. |
| Falha na recuperação inicial e alarmes simultâneos | Compartilha a nova tentativa. Uma falha na execução de um perfil não impede o próximo. |
| Backup ilegível de outro perfil | Consulta o estado das operações pendentes sem abrir os backups e respeita operações pausadas. |
| Falha ao consultar o vínculo de um favorito removido | Repete a leitura e agenda o perfil correspondente. |
| Falha de gravação ao terminar a sincronização | Repete apenas a atualização do estado local e verifica que houve uma única execução remota simulada. |

Os testes injetam falhas em pontos específicos. Uma interrupção abrupta do processo ou da energia pode impedir uma gravação que o navegador ainda não confirmou. A simulação de rede não utiliza credenciais pessoais.

## Desempenho da 2.2.28

Comparação local no Edge para Windows, com perfil temporário por execução e favoritos sintéticos. Cada coluna representa uma execução por carga. A memória é a do heap JavaScript após coleta de lixo. Exclui a memória linear do WASM e não mede a RAM total do navegador.

| Cenário | 2.2.27 | 2.2.28 |
| --- | ---: | ---: |
| Mapa com 50 mil favoritos | 23.817 KiB | 21.644 KiB |
| Mapa com 100 mil favoritos | 44.148 KiB | 39.652 KiB |
| Busca após 100 consultas com 100 mil favoritos | 39.417 KiB | 36.234 KiB |
| Mediana das 50 buscas amplas | 21 ms | 21 ms |
| Mediana dos 50 refinamentos | 15 ms | 16 ms |
| Mediana do percentil 95 do intervalo entre quadros nas 36 sequências | 10,1 ms | 10,1 ms |

O resumo SHA-256 das posições, conexões e deslocamento final coincidiu entre as versões em cada carga. Os tempos incluem a espera por quadros e não demonstram aceleração consistente.

Com Playwright disponível e `CHROMIUM_PATH` apontando para o navegador, execute `npm run test:soak`. O ensaio alterna consultas, verifica os totais e percorre início, meio e fim da árvore em 36 sequências de 90 quadros. Entre a primeira e a última amostra periódica da 2.2.28, a busca cresceu 74 KiB e a rolagem 44 KiB. Os nós permaneceram em 442 e 459, respectivamente. O teste falha se alguma amostra superar a primeira da fase em mais de 4 MiB ou 300 nós. É uma verificação curta de crescimento, insuficiente para descartar vazamentos lentos.

Para 50 mil itens, use `node scripts/measure-newtab.cjs --map --motion --links=50000`. A verificação nativa regular com 10 mil itens também limita o mapa a 32 MiB e 2 mil nós. São limites de regressão para ambientes compartilhados.

Em `node scripts/measure-newtab.cjs --tabs`, a API de abas registrou uma ativa e nove inativas, com 1 a 2 ms de script por aba em três segundos. Todas retornaram `document.hidden === false` sob automação. O ensaio não comprova suspensão de abas ocultas.

## Série 2.1

Para conferir uma versão, compare o commit da [release](https://github.com/lfquerobin/super-extensao/releases) com o commit da execução no GitHub Actions. O [fluxo de testes](../.github/workflows/testes.yml) verifica Node, Chromium, Helium Linux e Helium Windows nas alterações da branch principal. As execuções diárias cobrem os dois ambientes do Helium.

| Referência | Evidência |
| --- | --- |
| 2.1.17 · `ec851f9` · [execução 55](https://github.com/lfquerobin/super-extensao/actions/runs/50140558819) | Falharam as quatro suítes. O teste Node do Mapa de favoritos tentou ler um elemento ausente. O teste de instalação e uso falhou nos três navegadores. O Chromium também registrou uma ação encoberta no mapa. |
| 2.1.11 · `0b521cb` · [execução 48](https://github.com/lfquerobin/super-extensao/actions/runs/49955772079) | Node e Helium Linux/Windows passaram. No Chromium, o teste de módulos excedeu o tempo de espera pelo worker ao alterar a Sincronização. |

Cada resultado vale para o commit indicado. As medições de desempenho e os totais de testes da série 1.9 abaixo são registros históricos. A validação com contas reais, redes externas e leitores de tela depende de verificações separadas.

## Resultado da 1.9.77

A rodada começou em `2a97367` (1.9.64) e terminou em `90f97fd` (1.9.77). Os testes nativos usaram perfis descartáveis no Windows, sem contas pessoais.

### Desempenho

No Edge 159.0.4402.55, a consulta por “example” em uma árvore sintética com 10 mil links exibiu 22 opções no DOM e manteve 10.001 resultados acessíveis pela navegação, incluindo a pesquisa externa. Antes da virtualização, a mesma consulta montou as 10.001 opções e demorou 5.494 ms em uma execução. Na versão final, as cinco medições foram 131, 20, 20, 20 e 19 ms. A mediana ficou abaixo da meta de 100 ms, mas a primeira consulta ultrapassou essa meta.

O ensaio mede do evento de entrada até o segundo quadro de animação. O navegador executa o código compilado e recebe uma árvore simulada por `getTree`. O tempo de leitura de favoritos reais fica fora da medição. A classificação e o acesso por teclado têm testes próprios. A importação simulada de 1.234 favoritos resultou em uma leitura consolidada ao final.

O arquivo inicial `newtab/main.js` passou de 691.061 bytes antes da separação do leitor para 588.548 bytes na versão final. O navegador só executa `reader.js` ao abrir o primeiro capítulo. Na execução final do Edge, a primeira abertura montou o painel em 220 ms. As cinco aberturas seguintes tiveram mediana de 76 ms até a montagem e 44 ms até a primeira pintura de conteúdo. A montagem indica presença no DOM. O tempo de interação percebido pode variar com o dispositivo, widgets e serviços configurados.

### Como repetir

Com Playwright disponível em `NODE_PATH` e o navegador em `CHROMIUM_PATH`, execute na raiz. Separe as execuções para evitar que a instrumentação do leitor influencie as medições.

```sh
node scripts/measure-newtab.cjs --map
node scripts/measure-newtab.cjs --reader
node scripts/measure-newtab.cjs --tabs --visible
node scripts/check-popup-layout.cjs
node scripts/check-modules-native.cjs
```

O ensaio de dez guias mede três segundos de execução de scripts. A automação reportou todas as páginas como visíveis no Helium e no Edge. O resultado não permite inferir o consumo de abas ocultas nem o custo de inatividade prolongada. O teste de cem abas usa dados simulados e verifica que 25 ativações sucessivas sem mudança estrutural não consultam todas as janelas nem gravam a sessão.

### Cobertura e limites

Na versão final, passaram 818 testes principais, 208 testes de auditoria e 39 testes da Nova guia. Também passaram as verificações de interface, integridade e origens. O script `scripts/check-extension-native.cjs` validou os 11 itens de instalação e funcionamento no Chrome for Testing 160.0.8195.19, Helium 159.0.8154.58, Edge 159.0.4402.55 e Brave 159.0.8154.59. As versões são as informadas pelo Chromium de cada navegador.

No Chrome for Testing 160.0.8195.19, o teste de módulos comprovou a restrição de acesso aos dados locais e sincronizados pelos scripts de conteúdo e a atualização da regra de Autoplay em página já aberta. Desligar os seis módulos removeu os scripts registrados e os alarmes verificados. Ao religar os motores, o perfil e os dados OAuth fictícios permaneceram intactos. A matriz do popup combinou PT-BR e inglês, temas claro e escuro e zoom de 100%, 125%, 150%, 175% e 200%. O teste de atualização preservou configurações e dados da 1.9.46.

Os testes da VPN usaram proxy e servidores de teste, incluindo indisponibilidade, conflito de controle e reinício. Os testes de limpeza verificaram cookies, cache e armazenamento local com origens de teste. Permanecem pendentes a verificação de tráfego com VPN real, contas externas, sincronização entre dispositivos reais, leitores de tela, a execução em Docker e o monitoramento de 30 minutos. O serviço do Docker estava indisponível nesta máquina.

## Resultado da 1.9.52

Repetimos a matriz do popup no Chromium 156 em Docker sem rede e no Helium 159.0.8154.58 no Windows, com perfis temporários. Em cada navegador, combinamos dez painéis, dois idiomas, os temas claro e escuro e quatro tamanhos (520 × 600, 440 × 580, 360 × 360 e 320 × 360). Cada combinação representa uma medição de layout da página da extensão.

| Medição | Chromium no Docker | Helium |
| --- | ---: | ---: |
| Combinações com painel, idioma e tema esperados | 160/160 | 160/160 |
| Rótulos de navegação sobrepostos ou com excesso de largura acima de 2 px | 0 | 0 |
| Combinações com rolagem horizontal no corpo ou no painel principal | 0 | 0 |
| Altura do painel de sincronização em 320 × 360 após mudar preferências e abrir o painel | 163 px | 163 px |

Nos dois navegadores, a troca de Geral para Abas voltou de 230 px ao topo. O foco voltou ao controle de pausa depois da escolha de duração. Ao abrir o editor da Nova guia, o foco entrou no diálogo e permaneceu nele nas seis tabulações verificadas. O teste nativo de extensão agora mede também a largura dos botões e o foco no editor.

No Edge 159.0.4402.55 passaram as verificações da extensão, de 16 widgets e cinco fundos offline e da atualização a partir da 1.9.46. Os testes de fila e falhas dos interruptores da VPN, de consulta periódica da página bloqueada e de escolha de pasta usaram serviços simulados. A rolagem do formulário do mapa foi verificada por regras CSS. Não foram usados perfis pessoais, contas externas nem tráfego real da VPN.

Os resultados das versões anteriores estão no [histórico de versões e validações](historico.md).

## Reproduzir a suíte

Siga a [preparação do ambiente](desenvolvimento.md#preparar-o-ambiente). Com as dependências instaladas e os artefatos atualizados, execute na raiz do projeto.

```sh
npm run check:ui
npm run check:integrity
npm test
npm run test:audit
npm test --prefix newtab
```

Para repetir os cenários da série 2.1 em um navegador de teste, configure o Playwright em `NODE_PATH` e o executável em `CHROMIUM_PATH` conforme o [fluxo de testes](../.github/workflows/testes.yml). Em uma sessão com interface gráfica, execute na raiz.

```sh
node scripts/check-extension-native.cjs
node scripts/check-modules-native.cjs --visible
node scripts/check-newtab-native.cjs
node scripts/check-reader-native.cjs
node scripts/check-upgrade-native.cjs
```

### Atualização no mesmo perfil

O teste `check-upgrade-native.cjs` atribui a chave pública atual à cópia temporária da 1.9.46 para testar a atualização de dados com o mesmo ID. Instala as duas versões na mesma pasta e no mesmo perfil temporário. A migração de instalações reais com ID antigo exige backup e importação. No Chromium, antes de fechar a versão antiga, abre uma segunda aba comum e espera a proteção da última aba retirar a reserva fixada. Isso evita que o navegador restaure a página da extensão durante a inicialização do Playwright. As suítes do Helium preservam a configuração original de abas. Depois de fechar o contexto, o teste aguarda até cinco segundos pelos arquivos de bloqueio do perfil, sem removê-los.

Cada chamada a `launchPersistentContext` tem 30 segundos. Apenas um timeout nessa chamada permite repetir o cenário inteiro uma vez, em outro processo e perfil. O log registra a tentativa, versão, tempos, erro original e um aviso no GitHub Actions. Falhas de migração, bloqueios persistentes e erros de validação encerram o teste. Para investigar a sequência de abertura de páginas localmente, use `DEBUG=pw:protocol node scripts/check-upgrade-native.cjs` com dados de teste.

## Checklist manual

Use perfis de teste e favoritos fictícios. Repita os cenários afetados por cada mudança e registre o resultado separadamente.

### Pacote e atualização

- [ ] Comparar o SHA-256 do ZIP com `SHA256SUMS.txt` da mesma versão e seguir as [instruções de instalação](../README.md#instalar-ou-atualizar).
- [ ] Conferir a versão exibida em `chrome://extensions/` e verificar a ausência de erros durante o carregamento.
- [ ] Atualizar a instalação na mesma pasta e confirmar que preferências, perfis fictícios e progresso de leitura foram preservados.

### Layout e preferências

- [ ] Alternar entre popup e painel lateral em navegadores compatíveis e conferir a escolha após reiniciar.
- [ ] Desativar e reativar Sincronização em **Módulos** e conferir o estado após cada recarga.
- [ ] Abrir todas as abas, assistentes e diálogos nos temas claro, escuro e sistema e em PT-BR/inglês.
- [ ] Conferir aba de reserva e configurações da Nova guia com tema explícito diferente do sistema e após mudança do sistema.
- [ ] Rolar com mouse/teclado e ajustar a altura do popup ao mínimo e máximo.
- [ ] Confirmar cabeçalho/submenus fixos, ausência de rolagem horizontal e acesso aos últimos controles.
- [ ] Usar Tab para passar por buscas, campos e países e conferir se o contorno do foco fica inteiro.
- [ ] Conferir as setas ao expandir e recolher países da VPN, incluindo nomes longos.
- [ ] Fechar/reabrir o popup e verificar seção, página da VPN e rolagem preservadas.

### Google Drive

- [ ] Configurar OAuth para o endereço mostrado em Conexões e autorizar um perfil de teste.
- [ ] Sincronizar pelo botão normal e conferir migração de IDs sem duplicações.
- [ ] Criar, editar, mover, reordenar e remover alguns itens nos dois lados, usando duas instalações de teste.
- [ ] Conferir conflito no mesmo campo e uso deliberado de Enviar/Receber uma vez.
- [ ] Conferir a proteção para exclusão total/grande antes de qualquer alteração.
- [ ] Validar arquivo ausente, nomes duplicados, autorização revogada, bloqueio de outro dispositivo e revisão rejeitada.
- [ ] Conferir o conteúdo criptografado após sincronizar um perfil com senha.
- [ ] Fechar o popup durante a execução e depois interromper o worker. Conferir a retomada sem criar cópias repetidas.
- [ ] Inspecionar backup, diário e logs sem publicar favoritos pessoais ou credenciais.
- [ ] Confirmar em outra máquina que o motor de abas preserva grupos ao reiniciar e que provedores desativados não iniciam sincronizações.

### Git

- [ ] Em dois perfis de teste, editar campos distintos, provocar conflito no mesmo campo e interromper o worker após uma gravação remota. Conferir histórico, retomada e ausência de duplicações.

### VPN

- [ ] Autorizar uma conta de teste, conectar e conferir o IP por um serviço externo escolhido para o teste.
- [ ] Testar os modos excluir e incluir, com domínio exato e subdomínios.
- [ ] Ao navegar e trocar de aba, confirmar verde para endereço roteado e azul para endereço fora do túnel.
- [ ] Conferir páginas internas, rede local e modo anônimo autorizado.
- [ ] Desconectar e verificar retorno do ícone original, preservando a pausa da limpeza.
- [ ] Testar perda de rede, reinício e tomada do proxy por outra extensão/política.
- [ ] Verificar o tráfego real com as regras de inclusão e exclusão, subdomínios, redes locais e API de login.

### Limpeza, abas e Nova guia

- [ ] Abrir uma nota de rodapé do leitor por mouse e teclado, alterar a largura do texto, rolar até a última linha e reabrir o capítulo.
- [ ] Fechar a última janela pelo X e verificar o relatório na próxima abertura.
- [ ] Interromper uma limpeza de teste e conferir a recuperação posterior.
- [ ] Conferir cookies protegidos e escopo da limpeza com dados fictícios.
- [ ] Conferir várias janelas e as reservas criadas pela extensão.
- [ ] Exportar/importar configurações da Nova guia e selecionar novamente imagens próprias.
- [ ] Salvar chaves válidas de Unsplash/GIPHY nas opções do fundo e conferir imagens, créditos, limites e repetição após falhas reais.

## Registro de novas evidências

Para cada rodada manual, registre a data, a versão e o commit, o navegador e sua versão, o sistema, o cenário, os dados fictícios usados e o resultado observado. Não inclua senhas, tokens, arquivos de perfis com credenciais ou favoritos pessoais em logs e capturas publicados.

As próximas entregas e seus critérios de validação estão em [PROXIMOS-PASSOS.md](../PROXIMOS-PASSOS.md).
