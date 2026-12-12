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
      <p class="ui-note">{{ t("BackupExport") }}</p>
      <div v-if="Object.keys(accounts).length" class="sync-backup-profiles">
        <label v-for="(account, id) in accounts" :key="id" class="ui-check sync-backup-profile">
          <input :disabled="busy" v-model="selected[id]" type="checkbox" class="ui-checkbox" />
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
      <label class="ui-check">
        <input v-model="protect" type="checkbox" class="ui-checkbox" :disabled="busy"
          @change="exportPassword = ''" />
        {{ t("BackupProtect") }}
      </label>
      <label v-if="protect" class="ui-field">
        {{ t("BackupPassword") }}
        <input v-model="exportPassword" type="password" class="ui-control" autocomplete="off"
          maxlength="256" :disabled="busy" @keydown.enter.prevent="onTriggerExport" />
      </label>
      <div v-if="operation === 'export'" ref="exportStatus" tabindex="-1">
        <UiAsyncState :kind="kind" :text="t(message)" />
      </div>
      <SyncCardActions>
        <SyncButton
          :disabled="!canExport"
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
      <p class="ui-note">{{ t("BackupImport") }}</p>
      <input
        ref="filePicker"
        type="file"
        hidden
        accept=".json,application/json"
        @change="onFileSelect"
      />
      <div v-if="operation === 'import'" ref="importStatus" tabindex="-1">
        <UiAsyncState :kind="kind" :text="t(message) + (retry ? ' ' + created.length + '/' + total : '')" />
      </div>
      <label v-if="unlock" class="ui-field">
        {{ t("BackupPassword") }}
        <input ref="filePassword" v-model="importPassword" type="password" class="ui-control"
          autocomplete="off" maxlength="256" :disabled="busy" @keydown.enter.prevent="runImport()" />
      </label>
      <SyncCardActions>
        <SyncButton v-if="unlock || retry" :disabled="busy || (unlock && !importPassword)"
          @click="runImport()">{{ t(retry || kind === 'error' ? "UiRetry" : "LabelImport") }}</SyncButton>
        <SyncButton v-if="!retry" :disabled="busy" @click="onTriggerFilePicker">
          <SyncIcon aria-hidden="true">mdi-import</SyncIcon>
          {{ t(unlock ? "BackupOther" : operation === "import" && kind === "error" ? "UiRetry" : "LabelImport") }}
        </SyncButton>
      </SyncCardActions>
      <template v-if="!retry && !busy">
        <SyncButton v-for="(id, index) in created" :key="id"
          @click="$router.push({ name: 'ACCOUNT_OPTIONS', params: { accountId: id } })">
          {{ t("BackupReview") }} {{ index + 1 }} · {{ getProviderName(accounts[id]?.data.type) }}
        </SyncButton>
      </template>
    </SyncCardBody>
  </SyncCard>
</SyncContainer>
</template>

<script>
import PathHelper from "@sync-engine/PathHelper";
import { readFile } from "../backups.cjs";

export default {
  name: "ImportExport",
  components: {},
  data() {
    return {
      selected: {},
      protect: false,
      exportPassword: "",
      importPassword: "",
      operation: "",
      kind: "",
      message: "",
      unlock: null,
      retry: null,
      created: [],
      total: 0,
    };
  },
  computed: {
    busy() {
      return this.kind === "loading";
    },
    ids() {
      return Object.keys(this.accounts).filter(id => this.selected[id]);
    },
    canExport() {
      return !this.busy && !this.retry && this.ids.length && (!this.protect || this.exportPassword.trim().length >= 12);
    },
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
    status(operation, kind, message) {
      this.operation = operation;
      this.kind = kind;
      this.message = message;
      if (!this.busy) this.$nextTick(() => this.$refs[operation + "Status"]?.focus());
    },
    async onTriggerExport() {
      if (!this.canExport) return;
      this.status("export", "loading", "UiWorking");
      try {
        await this.$store.dispatch("EXPORT_ACCOUNTS", {
          ids: this.ids, password: this.protect ? this.exportPassword : null,
        });
        this.status("export", "success", this.protect ? "BackupEncrypted" : "BackupPlain");
        this.protect = false;
      } catch {
        this.status("export", "error", "BackupFailed");
      } finally {
        this.exportPassword = "";
      }
    },
    onTriggerFilePicker() {
      this.$refs.filePicker.click();
    },
    async onFileSelect() {
      const picker = this.$refs.filePicker;
      const file = picker.files[0];
      picker.value = "";
      if (!file || this.busy || this.retry) return;
      this.unlock = null;
      this.importPassword = "";
      this.created = [];
      this.status("import", "loading", "UiWorking");
      try {
        const value = await readFile(file);
        if (typeof value === "function") {
          this.unlock = value;
          this.operation = this.kind = "";
          this.$nextTick(() => this.$refs.filePassword?.focus());
          return;
        }
        await this.runImport(value);
      } catch {
        this.status("import", "error", "BackupInvalid");
      }
    },
    async runImport(profiles) {
      if (!profiles && (this.busy || (!this.retry && !this.importPassword))) return;
      this.status("import", "loading", "UiWorking");
      try {
        if (this.unlock) {
          profiles = await this.unlock(this.importPassword);
          this.unlock = null;
        }
        const result = this.retry ? await this.retry() :
          await this.$store.dispatch("IMPORT_ACCOUNTS", profiles);
        this.created = result.ids;
        this.total = result.total;
        this.retry = result.retry;
        if (this.retry) this.status("import", "error", "BackupPartial");
        else this.status("import", "success", "BackupDone");
      } catch (error) {
        this.status("import", "error", this.unlock ? "BackupLocked" :
          error.message === "SyncProviderDisabled" ? "BackupDisabled" : "BackupInvalid");
      } finally {
        this.importPassword = "";
      }
    },
  },
};
</script>
