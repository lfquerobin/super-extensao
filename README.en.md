<p align="center"><a href="README.md" lang="pt-BR">Português</a> · <strong>English</strong></p>

![Super Extensão](assets/banner.png)

[![Latest release](https://img.shields.io/github/v/release/lfquerobin/super-extensao?label=release&color=7053aa)](https://github.com/lfquerobin/super-extensao/releases/latest)
[![Extension tests](https://github.com/lfquerobin/super-extensao/actions/workflows/testes.yml/badge.svg?branch=main)](https://github.com/lfquerobin/super-extensao/actions/workflows/testes.yml)
[![Release downloads](https://img.shields.io/github/downloads/lfquerobin/super-extensao/total?label=downloads&color=7053aa)](https://github.com/lfquerobin/super-extensao/releases)

# Super Extensão

Explore your bookmarks in a map, sync tabs across computers and choose what your browser clears on exit. Pick the modules you use and open the controls in a popup or side panel.

**Helium and Chromium 116+** · Manifest V3 · Portuguese and English · Light, dark and system themes

**[Download the latest release](https://github.com/lfquerobin/super-extensao/releases/latest)** · [Install](#install-or-update) · [User guide in Portuguese](docs/guia.md) · [Changelog](CHANGELOG.md) · [Report a bug](https://github.com/lfquerobin/super-extensao/issues/new/choose)

> [!IMPORTANT]
> **Clearing browsing history on exit is enabled by default.** To keep your history, click the extension icon and turn off **Cleanup** under **Modules** before closing the last window.

![Super Extensão new tab](assets/screenshots/newtab.png)

## Install or update

1. Open the latest [release](https://github.com/lfquerobin/super-extensao/releases/latest) and download the extension ZIP from **Assets**. Look for a file named like `super-extensao-v2.1.18.zip`.
2. Extract the ZIP to a permanent folder. The extension comes prebuilt.
3. Go to `chrome://extensions/`, turn on **Developer mode**, click **Load unpacked** and select the folder containing `manifest.json`.
4. Open **Modules** to choose your features. In supported browsers, choose **View → Side panel** to keep the controls open when switching tabs.

**When moving from 2.2.36 or earlier to 2.2.37 or later**, the extension ID changes. Export an encrypted profile backup first. Include a Drive profile to transfer the Client ID and Client Secret. The backup does not cover all local data. Disable the old extension, keep its folder and load the new version from a separate folder. Import the backup, review your settings and register the new Google and Spotify redirect URLs before reconnecting. Keep the old installation until you verify your data.

**To update from 2.2.37 onwards**, replace the files in the same folder and click **Reload** on the extension card. Refresh open pages and open a new tab. If you use sync, update your devices before syncing again.

<details>
<summary>Verify the ZIP or install from Git</summary>

Compare the ZIP hash with the matching entry in `SHA256SUMS.txt` from the same release. In PowerShell, run this command in your downloads folder, replacing the example filename with the one you downloaded.

```powershell
Get-FileHash -Algorithm SHA256 .\super-extensao-v2.1.18.zip
```

Discard the ZIP if the hashes differ. To install from Git, clone the project and continue at step 3. The repository includes the compiled files. To update a clean checkout, run `git pull --ff-only` in its folder and reload the extension.

```sh
git clone https://github.com/lfquerobin/super-extensao.git
```

</details>

## Six modules

| Module | What you can do |
| --- | --- |
| [New tab](docs/guia.md#nova-guia) | Customize your dashboard, explore the [bookmark map](docs/guia.md#mapa-de-favoritos) and read Markdown files from [GitHub](docs/guia.md#biblioteca-do-github). |
| [Sync](docs/guia.md#sincronização-de-favoritos-e-abas) | Sync bookmarks, tabs and [encrypted settings](docs/guia.md#sincronização-de-configurações) through Google Drive or Git. |
| [Cleanup](docs/limpeza-por-site.md) | Choose what to clear on exit and protect cookies, cache and local storage for specific sites. |
| [Autoplay](docs/guia.md#limpeza-autoplay-e-abas) | Block automatic media playback and allow exceptions by domain. |
| [Tabs](docs/guia.md#limpeza-autoplay-e-abas) | Keep the window open when closing the last tab. |
| [VPN](docs/proton-vpn.md) | Connect your Proton account and choose which sites use the browser proxy. |

| Popup | Settings |
| :---: | :---: |
| [![Popup controls](assets/screenshots/popup.png)](assets/screenshots/popup.png) | [![Settings page](assets/screenshots/options.png)](assets/screenshots/options.png) |

Preferences save automatically. Use **Ctrl + K** in settings to find an option. Toggling a module reloads the extension and preserves your preferences.

## Permissions and data

The extension replaces the new tab page and requests access to websites, bookmarks, tabs and proxy settings. Disabling modules keeps the permissions declared in the manifest. The VPN covers browser traffic only. Sync, VPN and online widgets depend on the services you configure.

[Permissions](docs/guia.md#permissões-e-dados) · [Privacy](PRIVACY.md) · [Report a vulnerability](SECURITY.md)

## Development and testing

The detailed guides are in Portuguese. For a local checkout, use Node.js 24.15 or later in the 24.x series and run the following from the repository root.

```sh
npm ci --ignore-scripts
npm run setup:vpn
npm run setup:newtab
npm run setup:sync
npm test
```

[Contributing](CONTRIBUTING.md) · [Build and test](docs/desenvolvimento.md) · [Validation](docs/validacao.md) · [Roadmap](PROXIMOS-PASSOS.md)

This is an independent project. See the [integration credits](docs/desenvolvimento.md#créditos) and [licenses and notices](LICENSES.md).
