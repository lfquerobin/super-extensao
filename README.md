<p align="center"><strong>Português</strong> · <a href="README.en.md" lang="en">English</a></p>

![Super Extensão](assets/banner.png)

[![Versão publicada](https://img.shields.io/github/v/release/lfquerobin/super-extensao?label=vers%C3%A3o&color=7053aa)](https://github.com/lfquerobin/super-extensao/releases/latest)
[![Testes da extensão](https://github.com/lfquerobin/super-extensao/actions/workflows/testes.yml/badge.svg?branch=main)](https://github.com/lfquerobin/super-extensao/actions/workflows/testes.yml)
[![Downloads das versões](https://img.shields.io/github/downloads/lfquerobin/super-extensao/total?label=downloads&color=7053aa)](https://github.com/lfquerobin/super-extensao/releases)

# Super Extensão

Organize seus favoritos em um mapa, sincronize abas entre computadores e controle o que o navegador apaga ao sair. Escolha os módulos que usa e abra os controles no popup ou no painel lateral.

**Helium e Chromium 116+** · Manifest V3 · Português e inglês · Tema claro, escuro ou do sistema

**[Baixar a última versão](https://github.com/lfquerobin/super-extensao/releases/latest)** · [Instalar](#instalar-ou-atualizar) · [Guia de uso](docs/guia.md) · [Novidades](CHANGELOG.md) · [Relatar problema](https://github.com/lfquerobin/super-extensao/issues/new/choose)

> [!IMPORTANT]
> **A limpeza do histórico de navegação vem ativada.** Para manter o histórico, clique no ícone da extensão e desative **Limpeza** em **Módulos** antes de fechar a última janela.

![Nova guia da Super Extensão](assets/screenshots/newtab.png)

## Instalar ou atualizar

1. Em [Releases](https://github.com/lfquerobin/super-extensao/releases/latest), baixe o ZIP da extensão em **Assets**. O nome segue o formato `super-extensao-v2.1.18.zip`.
2. Extraia o ZIP em uma pasta permanente. A extensão já vem compilada.
3. Abra `chrome://extensions/`, ative **Modo do desenvolvedor**, clique em **Carregar sem compactação** e selecione a pasta que contém `manifest.json`.
4. Abra **Módulos** para escolher os recursos. Em navegadores compatíveis, selecione **Visualização → Painel lateral** para manter os controles abertos ao trocar de aba.

**Ao migrar da 2.2.36 ou anterior para a 2.2.37 ou posterior**, o ID muda. Antes de substituir arquivos, faça um backup criptografado dos perfis na instalação antiga. Inclua um perfil do Drive para levar o Client ID e o Client Secret. O backup de perfis não inclui todos os dados locais. Desative a extensão antiga, mantenha a pasta original e carregue a nova versão em outra pasta. Importe o backup, confira as configurações e atualize os redirecionamentos do [Google e do Spotify](docs/guia.md#id-fixo). Só remova a instalação antiga após conferir seus dados.

**Para atualizar a partir da 2.2.37**, substitua os arquivos na mesma pasta e clique em **Recarregar** no cartão da extensão. Recarregue as páginas abertas e abra uma nova guia. Se usa sincronização, atualize os dispositivos antes de sincronizar novamente.

<details>
<summary>Como conferir o ZIP e instalar pelo Git</summary>

Compare o hash do ZIP com a linha correspondente em `SHA256SUMS.txt` da mesma versão. No PowerShell, ajuste o nome do arquivo baixado e execute o comando abaixo na pasta de downloads.

```powershell
Get-FileHash -Algorithm SHA256 .\super-extensao-v2.1.18.zip
```

Se os valores forem diferentes, descarte o ZIP. Para instalar pelo Git, clone o projeto e siga o passo 3. Os arquivos compilados já estão no repositório. Para atualizar uma cópia sem alterações locais, execute `git pull --ff-only` dentro da pasta e recarregue a extensão.

```sh
git clone https://github.com/lfquerobin/super-extensao.git
```

</details>

## Seis módulos

| Módulo | O que você pode fazer |
| --- | --- |
| [Nova guia](docs/guia.md#nova-guia) | Personalizar o painel, explorar o [Mapa de favoritos](docs/guia.md#mapa-de-favoritos) e ler arquivos Markdown do [GitHub](docs/guia.md#biblioteca-do-github). |
| [Sincronização](docs/guia.md#sincronização-de-favoritos-e-abas) | Sincronizar favoritos, abas e [configurações criptografadas](docs/guia.md#sincronização-de-configurações) pelo Google Drive ou Git. |
| [Limpeza](docs/limpeza-por-site.md) | Escolher o que apagar ao sair e proteger sites nas listas de cookies, cache e armazenamento local. |
| [Autoplay](docs/guia.md#limpeza-autoplay-e-abas) | Bloquear a reprodução automática e permitir exceções por domínio. |
| [Abas](docs/guia.md#limpeza-autoplay-e-abas) | Manter a janela aberta ao fechar a última aba. |
| [VPN](docs/proton-vpn.md) | Conectar sua conta Proton e escolher os sites que usam o proxy do navegador. |

| Popup | Configurações |
| :---: | :---: |
| [![Controles do popup](assets/screenshots/popup.png)](assets/screenshots/popup.png) | [![Página de configurações](assets/screenshots/options.png)](assets/screenshots/options.png) |

As preferências são salvas automaticamente. Use **Ctrl + K** nas configurações para encontrar uma opção. Alterar um módulo recarrega a extensão e preserva suas preferências.

## Permissões e dados

A extensão substitui a nova guia e solicita acesso aos sites, favoritos, abas e proxy. Desativar módulos mantém as permissões fixas do manifesto. A VPN atua no navegador. A sincronização, a VPN e os widgets online dependem dos serviços configurados.

[Uso das permissões](docs/guia.md#permissões-e-dados) · [Privacidade](PRIVACY.md) · [Relatar vulnerabilidade](SECURITY.md)

## Desenvolvimento e testes

[Como contribuir](CONTRIBUTING.md) · [Compilar e testar](docs/desenvolvimento.md) · [Validação](docs/validacao.md) · [Próximos passos](PROXIMOS-PASSOS.md)

Este projeto é independente. Consulte os [créditos das integrações](docs/desenvolvimento.md#créditos) e as [licenças e avisos](LICENSES.md).
