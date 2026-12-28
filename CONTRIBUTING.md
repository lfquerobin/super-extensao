# Como contribuir

Para relatar um erro ou sugerir uma melhoria, use os [formulários do GitHub](https://github.com/lfquerobin/super-extensao/issues/new/choose). Para problemas de segurança, consulte [SECURITY.md](SECURITY.md). Use dados fictícios em exemplos, capturas e testes.

## Preparar uma alteração

1. Prepare a raiz e os três módulos conforme o [guia de desenvolvimento](docs/desenvolvimento.md#preparar-o-ambiente). Crie uma branch a partir de `main`.
2. Edite as fontes e regenere os artefatos correspondentes. As páginas estáticas vêm de `ui/templates/`. A pasta `src/` contém scripts e estilos carregados diretamente pela extensão. Nova guia, VPN e sincronização têm suas próprias fontes e lockfiles.
3. Inclua um teste que reproduza o problema ou demonstre a funcionalidade. Ao alterar a interface, confira os dois temas, navegação por teclado e textos em português e inglês.
4. Execute os comandos abaixo. Inclua no pull request o resultado, o navegador testado e quaisquer limitações.

```sh
npm run check:integrity
npm run check:ui
npm test
npm run test:audit
npm test --prefix newtab
```

Cada execução de `npm test`, `npm run test:audit` e `npm test --prefix newtab` remove sua própria pasta temporária ao terminar, inclusive se os testes falharem. A nova guia compila os testes em uma subpasta exclusiva de `newtab/dist/`. O comando `node scripts/measure-test-memory.cjs` descarta as amostras brutas e mantém o resumo em `work/test-memory-*/summary.json`. Relatórios, capturas e pacotes de outras execuções são preservados. Um encerramento forçado do processo coordenador pode deixar arquivos temporários.

Use um perfil temporário para os [testes de navegador](docs/validacao.md). A limpeza automática pode apagar o histórico. Evite contas pessoais e serviços reais nesses testes.

## Manter a compatibilidade

- Prefira mudanças pequenas. Preserve chaves de armazenamento, preferências, perfis, dados locais e caminhos de scripts registrados por versões anteriores.
- Configurações válidas são gravadas automaticamente. Serialize gravações, mantenha o valor em caso de falha e sinalize sucesso só após a conclusão. Criação, importação e operações destrutivas exigem ação explícita.
- Documente novas permissões, destinos de rede e dependências. Confira as [licenças e os avisos](LICENSES.md).
- Ao incluir recursos instaláveis, confira a seleção em `scripts/installed-files.cjs`. Inclua os arquivos novos no Git antes de testar o pacote.

## Preparar uma versão

Alterações instaláveis exigem atualizar a versão em `manifest.json`, `package.json` e nas duas entradas da raiz de `package-lock.json`. Para correções e ajustes visuais, incremente o terceiro número. Alterações exclusivamente documentais preservam a versão. Registre as mudanças em [CHANGELOG.md](CHANGELOG.md) sob um título como `## 2.1.18`.

Para gerar a distribuição localmente, use Node.js 24 atualizado (24.15 ou posterior da série 24.x), Git e Python 3.9 ou superior (`python` no Windows, `python3` no Linux). Execute `npm run package`. A pasta `work/release/` recebe o ZIP e `SHA256SUMS.txt`. O empacotador verifica versões, referências estáticas e avisos, recusa arquivos sem controle de versão e testa a integridade do ZIP.

O [GitHub Actions](.github/workflows/testes.yml) publica após um push em `main` no repositório oficial se as quatro suítes passarem, o commit continuar no topo da branch e a tag for inédita. O GitHub associa a tag ao commit testado e oferece os arquivos de código-fonte junto ao ZIP instalável. Pull requests, execuções manuais e verificações agendadas não publicam versões.
