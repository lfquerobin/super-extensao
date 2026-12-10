<!-- SPDX-License-Identifier: MPL-2.0 -->
<template>
<SyncContainer class="sync-backup">
  <UiHeading class="sync-section-title">
    <div>
      <h2>{{ t("UiBackup") }}</h2>
      <p>{{ t("UiBackupHelp") }}</p>
    </div>
  </UiHeading>
  <UiNotice class="ui-notice sync-notice">{{ t("UiBackupPrivacy") }}</UiNotice>
  <SyncCard>
    <SyncCardBody class="ui-stack">
      <h3 class="ui-title">{{ t("LabelExport") }}</h3>
      <p class="ui-note">{{ t("DescriptionExport") }}</p>
      <div v-if="Object.keys(accounts).length" class="sync-backup-profiles">
        <label v-for="(account, id) in accounts" :key="id" class="ui-check sync-backup-profile">
          <input v-model="selected[id]" type="checkbox" class="ui-checkbox" />
          <span>
            <span class="sync-backup-folder">
              <SyncIcon aria-hidden="true">
                {{ account.data.localRoot === "tabs" ? "mdi-tab" : "mdi-folder" }}
              </SyncIcon>
              {{ getFolderName(account.fullPath) }}
            </span>
            <span class="caption">{{ getProviderName(account.data.type) }} · {{ account.label }}</span>
          </span>
        </label>
      </div>
      <SyncCardActions>
        <SyncButton
          :disabled="!Object.values(selected).some(Boolean)"
          @click="onTriggerExport"
        >
          <SyncIcon aria-hidden="true">mdi-export</SyncIcon>
          {{ t("LabelExport") }}
        </SyncButton>
      </SyncCardActions>
    </SyncCardBody>
  </SyncCard>
  <SyncCard>
    <SyncCardBody class="ui-stack">
      <h3 class="ui-title">{{ t("LabelImport") }}</h3>
      <p class="ui-note">{{ t("DescriptionImport") }}</p>
      <input
        ref="filePicker"
        type="file"
        hidden
        accept=".json,application/json"
        @change="onFileSelect"
      />
      <SyncCardActions>
        <SyncButton @click="onTriggerFilePicker">
          <SyncIcon aria-hidden="true">mdi-import</SyncIcon>
          {{ t("LabelImport") }}
        </SyncButton>
      </SyncCardActions>
    </SyncCardBody>
  </SyncCard>
</SyncContainer>
</template>

<script>
import PathHelper from "@sync-engine/PathHelper";
import { needsAuthorization } from "@sync-engine/AccountAuthorization";

export default {
  name: "ImportExport",
  components: {},
  data() {
    return {
      selected: {},
    };
  },
  computed: {
    accounts() {
      return this.$store.state.accounts;
    },
  },
  created() {
    for (const id of Object.keys(this.accounts))
      this.selected[id] = true;
  },
  watch: {
    accounts(newValue, old) {
      if (!old || !Object.keys(old).length) {
        // first time this is set
        for (const id of Object.keys(this.accounts)) {
          this.selected[id] = true;
        }
      }
    },
  },
  methods: {
    getProviderName(type) {
      if (type === "google-drive") return this.t("LabelAdaptergoogledrive");
      if (type === "git") return this.t("LabelAdaptergit");
      return type;
    },
    getFolderName(rootPath) {
      const pathArray = PathHelper.pathToArray(
        rootPath || this.t("LabelRootfolder")
      );
      return pathArray[pathArray.length - 1] || this.t("LabelUntitledfolder");
    },
    async onTriggerExport() {
      try {
        const ids = Object.keys(this.selected).filter((id) =>
          Boolean(this.selected[id])
        );
        if (!ids.length) {
          return;
        }
        await this.$store.dispatch("EXPORT_ACCOUNTS", ids);
      } catch (e) {
        alert(this.t(e.message));
      }
    },
    async onTriggerFilePicker() {
      this.$refs.filePicker.click();
      if (this.isBrowser) {
        await this.$store.dispatch("REQUEST_NETWORK_PERMISSIONS");
      }
    },
    async onFileSelect() {
      const file = this.$refs.filePicker.files[0];
      if (!file) return;
      try {
        const accounts = JSON.parse(await file.text());
        const ids = await this.$store.dispatch("IMPORT_ACCOUNTS", accounts);
        const incomplete = await this.findIncompleteProfile(ids || []);
        if (incomplete) {
          alert(this.t(incomplete.description));
          this.$router.push({
            name: "ACCOUNT_OPTIONS",
            params: { accountId: incomplete.accountId },
          });
          return;
        }
        alert(this.t("LabelImportsuccessful"));
      } catch (e) {
        alert(this.t(e.message));
      } finally {
        this.$refs.filePicker.value = "";
      }
    },

    /**
     * Imported profiles can arrive missing something only the user can supply:
     * a login, which cannot travel in the file, or a local folder, because
     * bookmark ids from another device mean nothing here. Point the user at the
     * first such profile instead of letting them find out through a failed sync.
     */
    async findIncompleteProfile(ids) {
      for (const accountId of ids) {
        const account = this.$store.state.accounts[accountId];
        if (!account) {
          continue;
        }
        if (needsAuthorization(account.data)) {
          return {
            accountId,
            description: "DescriptionImportauthorizationneeded",
          };
        }
        if (this.isBrowser && !(await this.hasLocalFolder(account.data))) {
          return {
            accountId,
            description: "DescriptionImportsyncfolderneeded",
          };
        }
      }
      return null;
    },

    async hasLocalFolder(data) {
      if (data.localRoot === "tabs") {
        return true;
      }
      const BrowserTree = (await import("@sync-engine/browser/BrowserTree"))
        .default;
      return BrowserTree.folderExists(data.localRoot);
    },
  },
};
</script>
