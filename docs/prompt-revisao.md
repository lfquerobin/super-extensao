# Revisão da Super Extensão

Faça uma revisão independente da [Super Extensão](https://github.com/thequerobin/super-extensao), uma extensão Chromium Manifest V3. Priorize a **uniformidade visual e a consistência do código entre módulos**. Avalie também segurança, privacidade, desempenho, acessibilidade e confiabilidade. Entregue o relatório em português do Brasil neste chat. Deixe as correções para uma etapa posterior, sem editar o projeto, criar commits ou publicar alterações.

## Preparação

Use a revisão fornecida ou, na ausência dela, a branch `main`. Registre o commit, a versão do manifesto e o ambiente. Se não conseguir acessar o código, peça um ZIP do projeto sem segredos ou dados pessoais. Se faltar apenas o navegador, prossiga com a análise estática e indique as capturas necessárias para completar a revisão visual.

Leia `AGENTS.md`, `README.md`, `docs/validacao.md`, `docs/identidade-visual.md` e `docs/ui-components.md`. Confira as referências históricas contra `ui/catalog.json`, `ui/templates/`, `ui-theme.css`, `ui-components.css` e a implementação atual. Quando houver divergência, explique qual referência adotou e por quê.

Use uma cópia isolada, perfil descartável do Chromium e dados fictícios. Preserve favoritos, histórico, contas, proxy e configurações reais. Simule falhas e serviços externos quando necessário. Oculte dados sensíveis em capturas e registros.

## 1. Compare as interfaces lado a lado

Carregue a extensão no navegador e inspecione cada superfície. Monte uma matriz com uma linha por superfície, incluindo tema, tamanho, estado testado, evidência e lacunas.

| Superfície | O que comparar |
| --- | --- |
| Popup da barra e página de opções | Navegação, redimensionamento, títulos, alinhamento dos controles, rolagem e cortes |
| Limpeza por site, autoplay e proteção da última aba | Seletores, listas, inclusão e exclusão, validação, mensagens e ações destrutivas |
| Sincronização de favoritos e VPN | Perfis, formulários, indicadores de conexão, erros, recuperação e diálogos |
| Nova guia, aba reserva e página de bloqueio da VPN | Identidade, hierarquia, legibilidade e adaptação à largura disponível |

Compare componentes equivalentes em temas claro e escuro, com zoom de 100% e 125%, em largura estreita e ampla quando aplicável. Teste textos longos em outro idioma disponível. Cubra estados vazio, preenchido, carregando, desabilitado, erro e sucesso. Percorra os fluxos por teclado e confira foco visível, retorno do foco ao fechar diálogos, nomes acessíveis, contraste e informação transmitida apenas por cor.

Para cada diferença relevante, mostre um par de capturas nas mesmas condições ou descreva a medição reproduzível. Compare fonte, peso, altura de linha, espaçamento, altura dos controles, ícones, bordas, raios, cores e respostas ao passar o mouse, focar e pressionar. Localize a regra CSS ou o componente responsável. Diferencie adaptações justificadas de desvios acidentais.

Por exemplo, se dois campos equivalentes tiverem espaçamentos diferentes, meça a distância entre rótulo e controle e verifique se uma margem local se soma a `--field-gap` de `.ui-field`. Recomende o padrão comum e indique como conferir a correção nas duas telas.

## 2. Rastreie os padrões de código

- Escolha um fluxo equivalente em pelo menos dois módulos e siga o caminho do evento até a persistência, a aplicação e a atualização da tela. Compare nomes, tipos, validação, tratamento de erros, traduções e separação de responsabilidades.
- Procure duplicações de componentes, estilos e lógica. Compare implementações locais com `ui/autosave.js`, `ui/async-state.js`, `ui/modal.js` e `ui/confirmation.js`. Indique o que pode ser compartilhado e quais diferenças têm motivo funcional.
- Identifique fontes, arquivos gerados e dependências de terceiros. Aponte a correção na origem. Confira a versão em `manifest.json`, `package.json` e nos dois campos do `package-lock.json` (raiz e `packages[""].version`).
- Teste alterações rápidas A → B → C com gravação lenta, valor intermediário inválido, falha e nova tentativa. Confirme que gravações são serializadas, C prevalece após reabrir, erros preservam a edição e o sucesso só aparece após persistir e aplicar. Verifique a ausência de Salvar ou Aplicar para configurações e a ação explícita para criar perfis, adicionar, importar ou excluir itens.

## 3. Verifique segurança e privacidade

- Relacione permissões e acesso a sites com as funções que os utilizam. Revise limites entre páginas, scripts injetados, interfaces e service worker, incluindo validação de origem, remetente e conteúdo das mensagens da Proton.
- Acompanhe dados de favoritos, URLs, arquivos importados e respostas externas até a renderização e o armazenamento. Verifique validação, tratamento seguro de conteúdo, política de segurança de conteúdo e recursos expostos à web.
- Confira se credenciais, tokens, histórico ou favoritos aparecem em logs, erros, exportações ou sincronização indevida. Revise o descarte de dados ao desconectar contas e a restauração do proxy em falhas.
- Verifique se limpeza e sincronização respeitam o escopo escolhido, inclusive em falha parcial ou conflito. Revise integridade e dependências. Para alertas de terceiros, registre versão, fonte do aviso e aplicabilidade ao código executado.

## 4. Meça desempenho e estabilidade

Meça abertura do popup e da nova guia, troca de painéis e edição de listas pequenas e grandes. Registre quantidade de itens, ambiente, ferramenta e condição inicial. Separe primeira abertura de reaberturas. Quando possível, faça cinco medições por cenário e informe mediana e intervalo.

Investigue tarefas longas, renderizações repetidas, leituras e gravações redundantes, memória após abrir e fechar painéis, listeners duplicados e atividade em repouso. Verifique a retomada do service worker após suspensão e a recuperação de operações pendentes. Vincule cada gargalo a uma medição ou marque-o como hipótese. Só classifique uma regressão se houver referência comparável.

## 5. Valide e entregue o relatório

Confira os pré-requisitos no projeto e execute na cópia isolada, com Node.js compatível e dependências disponíveis:

```sh
npm run check:ui
npm run check:integrity
npm test
```

Registre resultados, falhas e comandos impedidos. Separe inspeção de código, testes automatizados e observação no Chromium. Nunca marque como aprovado um cenário que não executou.

Comece pelos achados de maior impacto. Classifique a gravidade pelo dano e pela frequência, distinguindo riscos de perda ou exposição de dados, bloqueios funcionais, inconsistências recorrentes e detalhes cosméticos. Separe fatos confirmados, hipóteses e preferências estéticas.

Para cada achado, informe **gravidade, confiança, tela e arquivo com linha, comportamento observado e esperado, evidência, reprodução, impacto, correção recomendada e teste de regressão**. Agrupe ocorrências da mesma causa e liste todas as telas afetadas.

Feche com a matriz de cobertura, os resultados dos testes, as limitações e uma ordem de correção. Destaque quais ajustes compartilhados resolveriam mais divergências e quais precisam de validação individual. Se não encontrar problemas em uma área, descreva o que verificou e o risco restante.
