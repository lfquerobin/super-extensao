/* SPDX-License-Identifier: MPL-2.0 */
export const uiMessages = {
  SyncSettingsConflict: {
    "pt-BR": "Há versões incompatíveis da mesma configuração. Ajuste a preferência para coincidir nos dois dispositivos e tente novamente. Enviar ou Receber uma vez pode substituir outras alterações do perfil.",
    en: "The same setting has conflicting versions. Match the preference on both devices and retry. Upload once or Download once may overwrite other profile changes.",
  },
  SyncSettingsConsent: {
    "pt-BR": "Abra as opções do perfil e autorize a aplicação das preferências de limpeza e VPN neste dispositivo.",
    en: "Open profile options and allow synced cleanup and VPN settings on this device.",
  },
  SyncSettingsInvalid: {
    "pt-BR": "Configurações inválidas. Confira o arquivo .json, as categorias e a senha de criptografia.",
    en: "Invalid settings. Check the .json file, categories and encryption password.",
  },
  SyncSettingsChanged: {
    "pt-BR": "As configurações mudaram durante a sincronização. Tente novamente.",
    en: "Settings changed during sync. Try again.",
  },
  SyncSettingsVpnStop: {
    "pt-BR": "A VPN não pôde liberar a conexão deste navegador. Confira a VPN e tente sincronizar novamente.",
    en: "The VPN could not release this browser's connection. Check the VPN and sync again.",
  },
  SyncSettingsRecovery: {
    "pt-BR": "A restauração automática falhou. Confira o histórico local nas opções do perfil antes de sincronizar novamente.",
    en: "Automatic recovery failed. Review local history in profile options before syncing again.",
  },
  SyncInvalidImages: {
    "pt-BR": "Use até 3 MiB de fotos PNG, JPEG, GIF, WebP, BMP ou AVIF. Para recebê-las, sincronize a Nova guia ou escolha o fundo de fotos locais.",
    en: "Use up to 3 MiB of PNG, JPEG, GIF, WebP, BMP or AVIF images. To receive them, sync New tab or select local photos as your background.",
  },
  SyncFailureNoticeTitle: {"pt-BR": "Falha na sincronização", en: "Sync failed"},
  SyncFailureNoticeBody: {
    "pt-BR": "Abra a Sincronização para ver os detalhes e tentar novamente.",
    en: "Open Sync to see the details and try again.",
  },
  SyncIgnorePinnedTabs: {"pt-BR": "Ignorar abas fixadas", en: "Ignore pinned tabs"},
  SyncIgnoredBookmarks: {
    "pt-BR": "Favoritos ignorados por endereço incompatível: {count}.",
    en: "Bookmarks skipped due to unsupported addresses: {count}.",
  },
  SuperOAuthHelp: {
    "pt-BR": "O Google Drive exige credenciais OAuth próprias desta extensão. Cadastre o endereço de redirecionamento abaixo no aplicativo Google. Configure o Git no próprio perfil.",
    en: "Google Drive requires OAuth credentials for this extension. Register the redirect address below in your Google app. Configure Git in its profile.",
  },
  SyncProviderDisabled: {
    "pt-BR": "Este serviço foi desativado. Use Google Drive ou Git. O perfil foi preservado para exportação ou remoção.",
    en: "This service was disabled. Use Google Drive or Git. The profile was preserved for export or removal.",
  },
  UiFoldersLoading: {"pt-BR": "Carregando pastas…", en: "Loading folders…"},
  UiFoldersFailed: {"pt-BR": "Não foi possível carregar as pastas. Tente novamente.", en: "Could not load folders. Try again."},
  UiFoldersEmpty: {"pt-BR": "Nenhuma pasta disponível.", en: "No folders available."},
  SyncInvalidUrl: {
    "pt-BR":
      "Um favorito contém um endereço inválido. Confira os endereços antes de sincronizar.",
    en: "A bookmark contains an invalid URL. Check the addresses before syncing.",
  },
  SyncStorageFailed: {
    "pt-BR":
      "Não foi possível salvar o estado local. A sincronização foi interrompida para preservar a recuperação.",
    en: "The local state could not be saved. Synchronization was stopped to preserve recovery.",
  },
  SyncLocalWriteFailed: {
    "pt-BR":
      "Não foi possível alterar os favoritos locais. O plano foi preservado para uma nova tentativa.",
    en: "Local bookmarks could not be changed. The plan was preserved for another attempt.",
  },
  SyncManagedBookmarks: {
    "pt-BR":
      "A pasta contém favoritos gerenciados por política. Escolha uma pasta modificável para este perfil.",
    en: "The folder contains policy-managed bookmarks. Choose an editable folder for this profile.",
  },
  SyncRootLayoutChanged: {
    "pt-BR":
      "A estrutura das pastas fixas do navegador foi alterada no arquivo remoto. Restaure essas pastas antes de sincronizar.",
    en: "The remote file changed the browser’s permanent folder structure. Restore those folders before syncing.",
  },
  SyncProfilesLocked: {
    "pt-BR":
      "Os perfis foram bloqueados. Desbloqueie a sincronização para continuar.",
    en: "Profiles were locked. Unlock synchronization to continue.",
  },
  SyncLocalTreeChanged: {
    "pt-BR":
      "Os favoritos locais mudaram durante a sincronização. As alterações foram preservadas. Tente novamente.",
    en: "Local bookmarks changed during synchronization. Your changes were preserved. Try again.",
  },
  SyncFileTooLarge: {
    "pt-BR": "O arquivo ultrapassa o limite de 20 MB.",
    en: "The file exceeds the 20 MB limit.",
  },
  SyncUnsupportedXml: {
    "pt-BR":
      "O arquivo contém recursos XML não suportados. A sincronização foi interrompida.",
    en: "The file contains unsupported XML features. Synchronization was stopped.",
  },
  SyncInvalidFile: {
    "pt-BR":
      "O arquivo do Drive não contém favoritos XBEL válidos. Nenhum dado foi substituído.",
    en: "The Drive file does not contain valid XBEL bookmarks. No data was replaced.",
  },
  SyncTreeTooLarge: {
    "pt-BR": "A pasta ou o arquivo ultrapassa os limites deste motor.",
    en: "The folder or file exceeds this engine’s limits.",
  },
  SyncDuplicateIds: {
    "pt-BR":
      "O arquivo contém identificadores repetidos. Nenhum dado foi substituído.",
    en: "The file contains duplicate identifiers. No data was replaced.",
  },
  SyncInvalidLocalTree: {
    "pt-BR": "Não foi possível interpretar a pasta local deste perfil.",
    en: "This profile’s local folder could not be read.",
  },
  UiGoogleReconnect: {"pt-BR":"Entrar novamente", en:"Sign in again"},
  UiGoogleConnecting: {"pt-BR":"Aguardando o Google…", en:"Waiting for Google…"},
  UiGoogleReconnectHelp: {
    "pt-BR":"Entre novamente com a mesma conta do Google. Se o erro persistir, confira as credenciais em Conexões.",
    en:"Sign in again with the same Google account. If the error persists, check your credentials in Connections.",
  },
  SyncGoogleLoginFailed: {
    "pt-BR":"Não foi possível concluir o login. Confira a conta e as credenciais em Conexões.",
    en:"Could not complete sign-in. Check your account and credentials in Connections.",
  },
  SyncGoogleFileUnavailable: {
    "pt-BR":"A conta escolhida não conseguiu acessar o arquivo deste perfil. Confira a conta e as permissões do Drive.",
    en:"The selected account could not access this profile’s file. Check your account and Drive permissions.",
  },
  SyncGoogleAuthorizationRequired: {
    "pt-BR":
      "Confira a configuração do Google em Conexões e a autorização deste perfil.",
    en: "Check the Google configuration in Connections and this profile’s authorization.",
  },
  SyncCancelled: {
    "pt-BR": "Sincronização cancelada.",
    en: "Synchronization cancelled.",
  },
  SyncGoogleRateLimited: {
    "pt-BR": "O Google limitou as requisições. Aguarde e tente novamente.",
    en: "Google limited the requests. Wait and try again.",
  },
  SyncGoogleNetworkFailed: {
    "pt-BR": "Falha de conexão com o Google Drive. Verifique a conexão e a VPN e tente novamente.",
    en: "Connection to Google Drive failed. Check your connection and VPN and try again.",
  },
  SyncGoogleRequestFailed: {
    "pt-BR": "Não foi possível consultar o Google Drive. Tente novamente.",
    en: "Google Drive could not be reached. Try again.",
  },
  SyncRequestTimedOut: {
    "pt-BR": "A consulta ao Google Drive demorou demais. Tente novamente.",
    en: "The Google Drive request timed out. Try again.",
  },
  SyncInvalidResponse: {
    "pt-BR": "O Google Drive retornou dados incompletos ou inesperados.",
    en: "Google Drive returned incomplete or unexpected data.",
  },
  SyncInvalidFileName: {
    "pt-BR": "Salve um nome de arquivo válido nas opções do perfil.",
    en: "Save a valid file name in this profile’s options.",
  },
  SyncAmbiguousDriveFile: {
    "pt-BR":
      "Há mais de um arquivo com esse nome no Drive. Resolva os nomes duplicados antes de sincronizar.",
    en: "More than one Drive file has this name. Resolve the duplicate names before syncing.",
  },
  SyncRemoteFileChanged: {
    "pt-BR":
      "O arquivo no Drive mudou durante a sincronização. Tente novamente.",
    en: "The Drive file changed during synchronization. Try again.",
  },
  SyncUnsupportedProvider: {
    "pt-BR": "Este motor atende perfis de favoritos no Google Drive.",
    en: "This engine handles Google Drive bookmark profiles.",
  },
  SyncBookmarksOnly: {
    "pt-BR": "Escolha uma pasta de favoritos para sincronizar.",
    en: "Choose a bookmarks folder to synchronize.",
  },
  SyncProfileBusy: {
    "pt-BR": "Aguarde a sincronização deste perfil terminar.",
    en: "Wait for this profile’s synchronization to finish.",
  },
  SyncLocalFolderMissing: {
    "pt-BR": "Abra Configurar e escolha uma pasta de favoritos disponível para este perfil.",
    en: "Open Configure and choose an available bookmarks folder for this profile.",
  },
  UiIntro: {
    "pt-BR": "Favoritos, abas e configurações nos seus navegadores.",
    en: "Bookmarks, tabs and settings across browsers.",
  },
  UiProfiles: {
    "pt-BR": "Perfis",
    en: "Profiles",
  },
  UiNew: {
    "pt-BR": "Novo perfil",
    en: "New profile",
  },
  UiBackup: {
    "pt-BR": "Backup",
    en: "Backup",
  },
  UiConnections: {
    "pt-BR": "Conexões",
    en: "Connections",
  },
  UiProfilesHelp: {
    "pt-BR": "Use um perfil para cada conjunto de dados.",
    en: "Use one profile for each set of data.",
  },
  UiEmptyTitle: {
    "pt-BR": "Leve seus favoritos, abas e configurações com você",
    en: "Take your bookmarks, tabs and settings with you",
  },
  UiEmptyHelp: {
    "pt-BR":
      "Conecte um serviço, escolha os dados e defina como sincronizar.",
    en: "Connect a service, choose your data and decide how to sync.",
  },
  UiCreate: {
    "pt-BR": "Criar primeiro perfil",
    en: "Create your first profile",
  },
  UiSearch: {
    "pt-BR": "Buscar perfil, serviço ou pasta",
    en: "Search profiles, services or folders",
  },
  UiNoMatches: {
    "pt-BR": "Nenhum perfil encontrado.",
    en: "No matching profiles.",
  },
  UiAdvanced: {
    "pt-BR": "Ações avançadas",
    en: "Advanced actions",
  },
  UiDirectionWarning: {
    "pt-BR":
      "Esta ação pode substituir dados no destino. Confira o sentido antes de continuar.",
    en: "This action can replace data at the destination. Check the direction before continuing.",
  },
  UiProvider: {
    "pt-BR": "Serviço",
    en: "Service",
  },
  UiName: {
    "pt-BR": "Nome",
    en: "Name",
  },
  UiAccess: {
    "pt-BR": "Conexão",
    en: "Connection",
  },
  UiFolder: {
    "pt-BR": "Dados e regras",
    en: "Data and rules",
  },
  UiDone: {
    "pt-BR": "Concluir",
    en: "Finish",
  },
  UiDraftTransferFailed: {
    "pt-BR": "Não foi possível transferir o perfil. Tente abrir a guia novamente pelo popup.",
    en: "Could not transfer the profile. Try opening the tab again from the popup.",
  },
  UiWizardHelp: {
    "pt-BR": "Onde você quer guardar seus dados?",
    en: "Where would you like to store your data?",
  },
  UiBackupHelp: {
    "pt-BR":
      "Transfira configurações entre instalações ou guarde uma cópia dos seus perfis.",
    en: "Transfer settings between installations or keep a copy of your profiles.",
  },
  UiBackupPrivacy: {
    "pt-BR": "Por padrão, o JSON inclui configurações sem senhas. Nenhum modo inclui sessões, tokens do Google, favoritos ou histórico. Guarde o arquivo em local privado.",
    en: "By default, JSON includes settings without passwords. Neither mode includes sessions, Google tokens, bookmarks or history. Keep the file private.",
  },
  BackupExport: {
    "pt-BR": "Confira os perfis selecionados. O arquivo pode incluir nomes, servidores e caminhos remotos.",
    en: "Review selected profiles. The file may include names, servers and remote paths.",
  },
  BackupProtect: {
    "pt-BR": "Criptografar e incluir caminhos das pastas de favoritos, credenciais Git e senhas de criptografia. Se selecionar o Drive, incluir também o Client ID e o Client Secret do Google.",
    en: "Encrypt and include bookmark folder paths, Git credentials and encryption passwords. Selecting Drive also includes the Google Client ID and Client Secret.",
  },
  BackupFolderDuplicate: {
    "pt-BR": "Mais de uma pasta tem esse caminho. Escolha o destino deste perfil para continuar.",
    en: "Multiple folders share this path. Choose the destination for this profile to continue.",
  },
  BackupFolderMissing: {
    "pt-BR": "O caminho não foi encontrado ou está ausente no backup. Escolha a pasta de destino deste perfil.",
    en: "The folder path was not found or is missing from the backup. Choose a destination folder for this profile.",
  },
  BackupReplaceGoogle: {
    "pt-BR": "O arquivo contém um Client ID e um Client Secret diferentes. Substituir as credenciais do Google de todos os perfis do Drive neste navegador e importar os perfis? Talvez seja preciso autorizar o Drive novamente.",
    en: "The file contains different Google client credentials. Replace the Client ID and Client Secret for all Drive profiles in this browser and import the profiles? You may need to authorize Drive again.",
  },
  BackupPassword: {
    "pt-BR": "Senha exclusiva do arquivo (12 a 256 caracteres)",
    en: "Unique file password (12–256 characters)",
  },
  BackupImport: {
    "pt-BR": "Use JSON atual, antigo ou protegido (até 1 MiB e 100 perfis). Importe apenas arquivos confiáveis. Os agendamentos ficarão desligados.",
    en: "Use current, legacy or encrypted JSON (up to 1 MiB and 100 profiles). Only import trusted files. Schedules will be off.",
  },
  BackupInvalid: {
    "pt-BR": "Arquivo inválido, incompatível ou acima dos limites. Confira o arquivo e tente novamente.",
    en: "Invalid, unsupported or oversized file. Check the file and try again.",
  },
  BackupDisabled: {
    "pt-BR": "O arquivo contém um serviço desativado ou desconhecido. Nenhum perfil foi importado.",
    en: "The file contains a disabled or unknown service. No profiles were imported.",
  },
  BackupLocked: {
    "pt-BR": "Senha incorreta ou arquivo protegido danificado. Tente novamente.",
    en: "Incorrect password or damaged encrypted file. Try again.",
  },
  BackupFailed: {
    "pt-BR": "Falha ao exportar. Confira os perfis e os limites e tente novamente.",
    en: "Export failed. Check the profiles and limits and try again.",
  },
  BackupPartial: {
    "pt-BR": "Importação interrompida. Tente novamente para concluir sem duplicar. Perfis criados em ordem",
    en: "Import interrupted. Try again to finish without duplicates. Profiles created in order",
  },
  BackupOther: {
    "pt-BR": "Escolher outro arquivo",
    en: "Choose another file",
  },
  BackupReview: {
    "pt-BR": "Configurar perfil",
    en: "Configure profile",
  },
  UiConnectionHelp: {
    "pt-BR":
      "Configure o acesso ao Google Drive. O Git é configurado no próprio perfil.",
    en: "Configure Google Drive access. Git is configured in its profile.",
  },
  UiSaving: {"pt-BR": "Gravando configurações", en: "Saving settings"},
  UiWorking: {
    "pt-BR": "Aguarde…",
    en: "Please wait…",
  },
  UiRetry: {
    "pt-BR": "Tentar novamente",
    en: "Try again",
  },
  UiConnectionLoadFailed: {"pt-BR": "Não foi possível carregar as conexões. Tente novamente.", en: "Could not load connections. Try again."},
  UiClose: {"pt-BR": "Fechar", en: "Close"},
  UiInvalidConfig: {"pt-BR": "Corrija o campo inválido para salvar automaticamente.", en: "Correct the invalid field to save automatically."},
  UiAutoSaveFailed: {"pt-BR": "Não foi possível concluir a gravação. Tente novamente.", en: "Could not finish saving. Try again."},
  "UiServicenextcloud-bookmarks": {
    "pt-BR": "Seu servidor Nextcloud com o aplicativo Bookmarks.",
    en: "Your Nextcloud server with the Bookmarks app.",
  },
  UiServicelinkwarden: {
    "pt-BR": "Coleções de links no seu Linkwarden.",
    en: "Link collections in your Linkwarden.",
  },
  UiServicekarakeep: {
    "pt-BR": "Sua biblioteca de links no Karakeep.",
    en: "Your link library in Karakeep.",
  },
  UiServicewebdav: {
    "pt-BR": "Um arquivo no seu servidor ou nuvem WebDAV.",
    en: "A file on your WebDAV server or cloud.",
  },
  UiServices3: {
    "pt-BR": "Um bucket S3 ou serviço compatível.",
    en: "An S3 bucket or compatible service.",
  },
  UiServicegit: {
    "pt-BR": "Um arquivo em um repositório Git.",
    en: "A file in a Git repository.",
  },
  "UiServicegoogle-drive": {
    "pt-BR": "Um arquivo na sua conta Google Drive.",
    en: "A file in your Google Drive account.",
  },
  UiServicedropbox: {
    "pt-BR": "Um arquivo na sua conta Dropbox.",
    en: "A file in your Dropbox account.",
  },
  SyncInvalidIds: {
    "pt-BR":
      "Não foi possível identificar os favoritos com segurança. Nenhum dado foi substituído.",
    en: "Bookmarks could not be identified safely. No data was replaced.",
  },
  SyncFolderCycle: {
    "pt-BR":
      "As alterações criariam uma pasta dentro de si mesma. Confira a organização das pastas.",
    en: "The changes would create a folder cycle. Check your folder structure.",
  },
  SyncUnsupportedStrategy: {
    "pt-BR":
      "O modo de sincronização deste perfil não é suportado pelo novo motor.",
    en: "This profile’s synchronization mode is not supported by the new engine.",
  },
  SyncConflict: {
    "pt-BR":
      "O mesmo item foi alterado nos dois lados. Ajuste o conflito ou escolha Enviar/Receber uma vez nas ações avançadas.",
    en: "The same item changed on both sides. Resolve the conflict or choose Upload/Download once in the advanced actions.",
  },
  SyncOrderConflict: {
    "pt-BR":
      "A ordem dos favoritos mudou nos dois lados. Escolha a ordem desejada antes de sincronizar novamente.",
    en: "Bookmark order changed on both sides. Choose the desired order before syncing again.",
  },
  SyncDeletionGuard: {
    "pt-BR":
      "A proteção impediu uma exclusão grande ou de todos os itens. Confira os favoritos e o sentido da sincronização.",
    en: "Protection prevented a large deletion or deletion of all items. Check your bookmarks and synchronization direction.",
  },
  SyncWritePrecondition: {
    "pt-BR":
      "O Drive não forneceu uma revisão segura para gravar. A gravação sem proteção foi impedida.",
    en: "Drive did not provide a safe write revision. An unprotected upload was prevented.",
  },
  SyncCreateConflict: {
    "pt-BR":
      "O arquivo já foi criado por outra operação. Tente sincronizar novamente para verificar o resultado.",
    en: "The file was already created by another operation. Sync again to verify the result.",
  },
  SyncEncryptionRequired: {
    "pt-BR": "Este perfil já sincronizou um arquivo criptografado. Confira a senha e restaure a versão criptografada se o arquivo foi substituído.",
    en: "This profile previously synced an encrypted file. Check the password and restore the encrypted version if the file was replaced.",
  },
  SyncDecryptionFailed: {
    "pt-BR":
      "Não foi possível abrir o arquivo criptografado. Confira a senha do perfil.",
    en: "The encrypted file could not be opened. Check the profile password.",
  },
  SyncMigrationMappings: {
    "pt-BR":
      "Não foi possível aproveitar os mapeamentos anteriores. Confira seus favoritos antes de redefinir o cache para mesclar novamente.",
    en: "Previous mappings could not be reused. Check your bookmarks before resetting the cache to merge again.",
  },
  SyncRemoteLocked: {
    "pt-BR":
      "Outro dispositivo está sincronizando esse arquivo. Aguarde e tente novamente.",
    en: "Another device is syncing this file. Wait and try again.",
  },
  SyncUnsupportedState: {
    "pt-BR": "O estado salvo deste motor tem uma versão não suportada.",
    en: "The saved engine state has an unsupported version.",
  },
  SyncRemoteReplaced: {
    "pt-BR":
      "O arquivo original do perfil não foi encontrado ou foi substituído. Restaure o arquivo ou confira o perfil antes de redefinir o cache.",
    en: "The original profile file is missing or was replaced. Restore it or check the profile before resetting the cache.",
  },
  SyncProfileChanged: {
    "pt-BR":
      "O perfil mudou com uma operação pendente. Confira os dados antes de redefinir o cache.",
    en: "The profile changed while an operation was pending. Check your data before resetting the cache.",
  },
  UiEditCredential: {"pt-BR":"Atualizar credencial",en:"Update credential"},
  UiCheckGitAccess: {"pt-BR":"Revisar acesso",en:"Review access"},
  SyncGitAuthorizationRequired: {
    "pt-BR": "O servidor Git recusou a credencial. Confira o usuário e atualize a senha ou o token.",
    en: "The Git server rejected the credential. Check your username and update your password or token.",
  },
  SyncGitAccessDenied: {
    "pt-BR": "Acesso negado. Confira as permissões do token no repositório e na branch.",
    en: "Access denied. Check the token’s permissions for this repository and branch.",
  },
  SyncGitNotFound: {
    "pt-BR": "Repositório não encontrado. Confira o endereço e se a conta tem acesso.",
    en: "Repository not found. Check the address and your account’s access.",
  },
  SyncGitRateLimited: {
    "pt-BR": "O servidor Git limitou as requisições. Aguarde e tente novamente.",
    en: "The Git server limited requests. Wait and try again.",
  },
  SyncGoogleAccessDenied: {
    "pt-BR": "O Google Drive negou o acesso. Confira as permissões do arquivo e do aplicativo.",
    en: "Google Drive denied access. Check the file and app permissions.",
  },
  SyncGitRequestFailed: {
    "pt-BR": "Não foi possível concluir o acesso ao repositório Git. Confira a conexão e as credenciais do perfil e tente novamente.",
    en: "The Git repository could not be reached or updated. Check the connection and profile credentials and try again.",
  },
  SyncGitRevisionChanged: {
    "pt-BR": "A branch Git mudou durante a sincronização. As alterações foram preservadas. Tente sincronizar novamente.",
    en: "The Git branch changed during sync. Changes were preserved. Try syncing again.",
  },
  SyncGitPermissions: {
    "pt-BR": "Permita o acesso ao endereço do repositório nas opções do perfil Git.",
    en: "Grant access to the repository address in the Git profile settings.",
  },
  SyncGitInvalidPath: {
    "pt-BR": "Informe o caminho do arquivo de favoritos dentro do repositório Git.",
    en: "Enter the path to the bookmark file inside the Git repository.",
  },
  SyncRecoveryConflict: {
    "pt-BR":
      "Houve alterações simultâneas durante uma recuperação. Os backups foram preservados. Confira os dados antes de redefinir o cache.",
    en: "Concurrent changes interrupted recovery. Backups were preserved. Check your data before resetting the cache.",
  },
  SyncRecoveryDirection: {
    "pt-BR":
      "Há uma sincronização pendente em outro sentido. Retome o sentido original ou confira os dados antes de redefinir o cache.",
    en: "A synchronization is pending in another direction. Resume the original direction or check your data before resetting the cache.",
  },
  SyncOverlappingProfiles: {
    "pt-BR":
      "Há perfis com pastas sobrepostas. Separe as pastas antes de usar o motor próprio nessa configuração.",
    en: "Profiles have overlapping folders. Separate their folders before using the own engine for this configuration.",
  },
};

export const requestStageMessages = {
  oauth: { "pt-BR": "renovação do token", en: "token refresh" },
  list: { "pt-BR": "busca do arquivo", en: "file lookup" },
  metadata: { "pt-BR": "metadados do arquivo", en: "file metadata" },
  download: { "pt-BR": "leitura do arquivo", en: "file download" },
  upload: { "pt-BR": "gravação do arquivo", en: "file upload" },
  lock: { "pt-BR": "bloqueio do arquivo", en: "file locking" },
  createId: { "pt-BR": "preparação do arquivo", en: "file preparation" },
};
