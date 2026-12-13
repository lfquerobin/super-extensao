# Validação da Super Extensão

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

Siga a [preparação do ambiente](../README.md#desenvolvimento-e-testes). Com as dependências instaladas e os artefatos atualizados, execute na raiz do projeto.

```sh
npm run check:ui
npm run check:integrity
npm test
npm test --prefix newtab
```

## Checklist manual

Use perfis de teste e favoritos fictícios. Repita os cenários afetados por cada mudança e registre o resultado separadamente.

### Layout e preferências

- [ ] Abrir todas as abas, assistentes e diálogos nos temas claro, escuro e sistema e em PT-BR/inglês.
- [ ] Conferir aba de reserva e configurações da Nova guia com tema explícito diferente do sistema e após mudança do sistema.
- [ ] Rolar com mouse/teclado e ajustar a altura do popup ao mínimo e máximo.
- [ ] Confirmar cabeçalho/submenus fixos, ausência de rolagem horizontal e acesso aos últimos controles.
- [ ] Focar buscas, campos e países pela tecla Tab; conferir o contorno inteiro.
- [ ] Expandir/recolher países da VPN, incluindo nomes longos; conferir as setas dos dois estados.
- [ ] Fechar/reabrir o popup e verificar seção, página da VPN e rolagem preservadas.

### Google Drive

- [ ] Configurar OAuth para o endereço mostrado em Conexões e autorizar um perfil de teste.
- [ ] Sincronizar pelo botão normal e conferir migração de IDs sem duplicações.
- [ ] Criar, editar, mover, reordenar e remover alguns itens nos dois lados, usando duas instalações de teste.
- [ ] Conferir conflito no mesmo campo e uso deliberado de Enviar/Receber uma vez.
- [ ] Conferir a proteção para exclusão total/grande antes de qualquer alteração.
- [ ] Validar arquivo ausente, nomes duplicados, autorização revogada, bloqueio de outro dispositivo e revisão rejeitada.
- [ ] Conferir o conteúdo criptografado após sincronizar um perfil com senha.
- [ ] Fechar o popup durante a execução e depois interromper o worker; conferir retomada sem criar cópias repetidas.
- [ ] Inspecionar backup, diário e logs sem publicar favoritos pessoais ou credenciais.
- [ ] Confirmar em outra máquina que o motor de abas preserva grupos ao reiniciar e que provedores desativados não iniciam sincronizações.

### Git

- [ ] Em dois perfis de teste, editar campos distintos, provocar conflito no mesmo campo e interromper o worker após uma gravação remota. Conferir histórico, retomada e ausência de duplicações.

### VPN

- [ ] Autorizar uma conta de teste, conectar e conferir o IP por um serviço externo escolhido para o teste.
- [ ] Testar os modos excluir e incluir, com domínio exato e subdomínios.
- [ ] Confirmar verde para endereço roteado e azul para endereço fora do túnel; navegar e trocar de aba.
- [ ] Conferir páginas internas, rede local e modo anônimo autorizado.
- [ ] Desconectar e verificar retorno do ícone original, preservando a pausa da limpeza.
- [ ] Testar perda de rede, reinício e tomada do proxy por outra extensão/política.
- [ ] Conferir as regras/PAC próprios da 1.6.5 no tráfego real: inclusão/exclusão, subdomínios, redes locais e API de login.

### Limpeza, abas e Nova guia

- [ ] Fechar a última janela pelo X e verificar o relatório na próxima abertura.
- [ ] Interromper uma limpeza de teste e conferir a recuperação posterior.
- [ ] Conferir cookies protegidos e escopo da limpeza com dados fictícios.
- [ ] Conferir várias janelas e as reservas criadas pela extensão.
- [ ] Exportar/importar configurações da Nova guia e selecionar novamente imagens próprias.
- [ ] Salvar chaves válidas de Unsplash/GIPHY nas opções do fundo e conferir imagens, créditos, limites e repetição após falhas reais.

## Registro de novas evidências

Para cada rodada manual, registre: data, versão/commit, navegador/versão, sistema, cenário, dados fictícios usados e resultado observado. Não inclua senhas, tokens, arquivos de perfis com credenciais ou favoritos pessoais em logs e capturas publicados.

As próximas entregas e seus critérios de validação estão em [PROXIMOS-PASSOS.md](../PROXIMOS-PASSOS.md).
