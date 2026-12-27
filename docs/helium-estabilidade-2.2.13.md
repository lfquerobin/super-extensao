# Estabilidade do mapa de favoritos na versão 2.2.13

## Conclusão

Na configuração padrão, Helium e Edge permaneceram próximos de 57 FPS. Na tela ativa, os perfis temporários com `--disable-direct-composition` chegaram à mediana de 60 FPS com a composição e rasterização pela GPU habilitadas. O p95 variou entre 16,7 e 16,8 ms. Nenhuma configuração permanente de GPU, monitor, energia ou navegador foi alterada. Mantive Blood nas colunas.

## Ensaios do mapa

O candidato isolado usou a base pública 2.2.8 e as alterações do mapa, sem edições locais não relacionadas. O [commit 630e60d](https://github.com/lfquerobin/super-extensao/commit/630e60d8a688dd592ae61deda6f383abff8ded5b) corresponde à árvore Git testada. A [campanha anterior](helium-cadencia-2.2.13.md) compara Blood e TypeScript. Esta rodada mede a estabilidade do modo escolhido.

No Helium, cada perfil executou 36 sequências de 90 intervalos após aquecimento, alternando início, meio e fim da árvore. Ao todo foram 19.440 intervalos em 216 sequências. A API simulada forneceu os favoritos. A extensão real processou a busca e a rolagem, com 16 eventos de ponteiro por quadro. Cada linha apresenta as medianas das sequências, a contagem que atingiu simultaneamente 60 FPS e p95 de até 16,7 ms e a memória JavaScript viva após coleta de lixo. Essa memória exclui a memória linear do WASM e o restante do navegador.

| Favoritos | DirectComposition | FPS | p95 | Atingiram as metas | Heap JS |
|---:|---|---:|---:|---:|---:|
| 10.000 | Padrão | 56,54 | 18,1 ms | 0/36 | 9,7 MiB |
| 10.000 | Desativado | 60,00 | 16,8 ms | 12/36 | 9,4 MiB |
| 50.000 | Padrão | 56,41 | 18,1 ms | 0/36 | 24,7 MiB |
| 50.000 | Desativado | 60,00 | 16,7 ms | 18/36 | 24,8 MiB |
| 100.000 | Padrão | 56,70 | 18,1 ms | 0/36 | 61,3 MiB |
| 100.000 | Desativado | 60,00 | 16,8 ms | 15/36 | 60,6 MiB |

Os dois perfis produziram a mesma geometria final em cada tamanho. O último favorito foi alcançado em todos os tamanhos. As medições duraram aproximadamente um minuto de movimento por perfil. Não testei sessões de várias horas. A memória aumenta com a árvore e a cadência permanece semelhante. Os valores não permitem afirmar que exista vazamento de memória.

No Edge 159.0.4402.78, com a mesma GPU e 10 mil favoritos, cinco sequências por perfil deram 56,82 FPS e 18,1 ms no padrão e 60 FPS e 16,7 ms sem DirectComposition. Trata-se de um controle mais curto, usando apenas o início da árvore. O comportamento apareceu em dois navegadores da família Chromium no mesmo Windows. O [CSV](helium-estabilidade-2.2.13.csv) contém as 226 sequências dos dois navegadores. Os campos de repouso e heap se repetem por perfil.

## Tela, GPU e energia

Helium com Chromium 159.0.8154.112, janela normal de 1280 × 720 e dispositivo conectado à tomada no plano Equilibrado. A API de telas do Windows confirmou uma única saída ativa de 1920 × 1080 a 60 Hz na RTX 4050 Laptop GPU, driver NVIDIA 621.47. O adaptador AMD Radeon integrado, driver 32.0.11014.1004, indicava 165 Hz no inventário, mas não conduzia a saída ativa.

O nvidia-smi coletou 18 amostras por configuração na rolagem de 100 mil favoritos. As médias globais da GPU foram 31,44%, 1.081 MiB e 4,39 W no modo padrão e 31,39%, 1.049 MiB e 4,47 W sem DirectComposition. Os períodos de coleta diferiram dentro das execuções. A memória da segunda série começou em 972 MiB e terminou em 1.080 MiB. Os números incluem outros programas e não demonstram economia de recursos.

## Reprodução de vídeo

O Helium reproduziu quatro vezes por configuração o mesmo vídeo sintético VP8 local de 1280 × 720 com 163 quadros. A ordem foi alternada em pares. O navegador registrou 11 perdas em 652 quadros no padrão e 8 em 652 no controle, sem quadros corrompidos. Os testes de cor em duas regiões passaram nas 1.268 amostras e as capturas finais dos dois modos foram idênticas. Este controle simples não cobre HDR, conteúdo protegido, todos os codecs ou artefatos transitórios em outras regiões.

## Validação local

Passaram 989 testes da versão isolada, 212 testes de auditoria e 39 testes Jest da nova guia. A suíte paralela registrou pico agregado amostrado de 730 MiB e o processo do mapa chegou a 336 MiB. A checagem de integridade validou 84 arquivos. O Docker gerou e conferiu um ZIP de 420 arquivos sem acesso à rede. Após a correção de teclado, o SHA-256 do novo ZIP local foi `927d5e39c4b46f624983d882093d6d4ef2dbaac503aace96a899418499beef31`.

## Reprodução da rolagem

Com Playwright acessível ao Node e CHROMIUM_PATH apontando para o Helium, execute os comandos na raiz do projeto em PowerShell.

```powershell
foreach ($n in 10000, 50000, 100000) {
  node scripts/measure-newtab.cjs --map --motion --visible --cadence --require-gpu --soak --links=$n
  node scripts/measure-newtab.cjs --map --motion --visible --cadence --require-gpu --soak --links=$n --disable-direct-composition
}
```

## Correção final de acessibilidade

Na [primeira execução do GitHub](https://github.com/lfquerobin/super-extensao/actions/runs/51985703578), o Chromium perdeu o foco ao passar de um link virtualizado à primeira ação com Tab. A perda também ocorreu em 4 de 12 tentativas locais no Helium. Durante a troca de foco, o menu ficava temporariamente inerte. O [commit 6b55041](https://github.com/lfquerobin/super-extensao/commit/6b550410652929cf80d2ea1fbedfb4425bbf1ebb) mantém a interatividade durante a passagem dentro do mesmo grupo, respeitando menus fechados ou fora da área visível. Os testes nativos no Helium e no Chromium em Docker aprovaram cinco ciclos de Tab e Shift+Tab por execução.

Após essa correção, repeti com 10 mil favoritos cinco sequências por perfil no Helium. As 30 sequências adicionais preservaram a geometria. Na configuração padrão, TypeScript e Blood nas colunas mediram 56,83 FPS, e Blood integral 56,84 FPS. Todos apresentaram p95 de 18,1 ms. Sem DirectComposition, os três tiveram 60 FPS e p95 de 16,8 ms. A diferença entre os modos não justifica alterar a escolha padrão.

## Publicação confirmada

O [fluxo final do GitHub](https://github.com/lfquerobin/super-extensao/actions/runs/51986576233) passou em Node, Chromium e Helium para Windows e Linux e publicou a [versão 2.2.13](https://github.com/lfquerobin/super-extensao/releases/tag/v2.2.13). Baixei e validei o ZIP publicado. Seu SHA-256 oficial é `282eb21726596f9bab38dcc776e6387888f62cf8dfd67bd186a732ae61ad77ee`. A comparação dos 420 arquivos no Docker encontrou 29 idênticos byte a byte e 391 que diferiam exclusivamente pelas quebras de linha CRLF/LF. A soma oficial deve ser usada para validar o download.
