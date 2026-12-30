<!-- SPDX-License-Identifier: MPL-2.0 -->
<template>
<SyncContainer class="sync-backup">
  <SyncHeading :title="t('UiBackup')" :description="t('UiBackupHelp')" />
  <UiNotice class="sync-notice">{{ t("UiBackupPrivacy") }}</UiNotice>
  <SyncCard v-if="received.length || receivedError">
    <SyncCardBody class="ui-stack">
      <UiTitle as="h3">{{ t("ReceivedProfiles") }}</UiTitle>
      <UiNote>{{ t("ReceivedProfilesHelp") }}</UiNote>
      <UiAsyncState v-if="receivedError" kind="error" :text="t('BackupFailed')" />
      <UiActions class="sync-received ui-actions-between" v-for="profile in received" :key="profile.key">
        <span>{{ profile.label }} · {{ getProviderName(profile.type) }}</span>
        <SyncButton :aria-label="t('LabelImport')+' '+profile.label" :disabled="receivedBusy" @click="addReceived(profile.key)">{{t('LabelImport')}}</SyncButton>
      </UiActions>
    </SyncCardBody>
  </SyncCard>
  <SyncCard>
    <SyncCardBody class="ui-stack">
      <UiTitle as="h3">{{ t("LabelExport") }}</UiTitle>
      <UiNote>{{ t("BackupExport") }}</UiNote>
      <div v-if="Object.keys(accounts).length" class="sync-backup-profiles">
        <UiCheck v-for="(account, id) in accounts" :key="id" class="sync-backup-profile">
          <UiCheckbox :disabled="busy" v-model="selected[id]" />
          <span>
            <span class="sync-backup-folder">
              <SyncIcon aria-hidden="true">
                {{ account.data.localRoot === "settings" ? "mdi-cog-outline" : account.data.localRoot === "tabs" ? "mdi-tab" : "mdi-folder" }}
              </SyncIcon>
              {{ getFolderName(account.fullPath) }}
            </span>
            <span class="caption">{{ getProviderName(account.data.type) }} · {{ account.label }}</span>
          </span>
        </UiCheck>
      </div>
      <UiCheck>
        <UiCheckbox v-model="protect" :disabled="busy"
          @change="exportPassword = ''" />
        {{ t("BackupProtect") }}
      </UiCheck>
      <UiField v-if="protect">
        {{ t("BackupPassword") }}
        <UiControl v-model="exportPassword" type="password" autocomplete="off"
          maxlength="256" :disabled="busy" @keydown.enter.prevent="onTriggerExport" />
      </UiField>
      <div v-if="operation === 'export'" ref="exportStatus" tabindex="-1">
        <UiAsyncState :kind="kind" :text="t(message)" />
      </div>
      <UiActions>
        <SyncButton
          :disabled="!canExport"
          @click="onTriggerExport"
        >
          <SyncIcon aria-hidden="true">mdi-export</SyncIcon>
          {{ t("LabelExport") }}
        </SyncButton>
      </UiActions>
    </SyncCardBody>
  </SyncCard>
  <SyncCard>
    <SyncCardBody class="ui-stack">
      <UiTitle as="h3">{{ t("LabelImport") }}</UiTitle>
      <UiNote>{{ t("BackupImport") }}</UiNote>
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
      <UiField v-if="unlock">
        {{ t("BackupPassword") }}
        <UiControl ref="filePassword" v-model="importPassword" type="password"
          autocomplete="off" maxlength="256" :disabled="busy" @keydown.enter.prevent="runImport()" />
      </UiField>
      <UiActions>
        <SyncButton v-if="unlock || retry" :disabled="busy || (unlock && !importPassword)"
          @click="runImport()">{{ t(retry || kind === 'error' ? "UiRetry" : "LabelImport") }}</SyncButton>
        <SyncButton v-if="!retry" :disabled="busy" @click="onTriggerFilePicker">
          <SyncIcon aria-hidden="true">mdi-import</SyncIcon>
          {{ t(unlock ? "BackupOther" : operation === "import" && kind === "error" ? "UiRetry" : "LabelImport") }}
        </SyncButton>
      </UiActions>
      <template v-if="!retry && !busy">
        <SyncButton v-for="(id, index) in created" :key="id"
          @click="$router.push({ name: 'ACCOUNT_OPTIONS', params: { accountId: id } })">
          {{ t("BackupReview") }} {{ index + 1 }} · {{ getProviderName(accounts[id]?.data.type) }}
        </SyncButton>
      </template>
    </SyncCardBody>
  </SyncCard>
  <UiModal v-if="picker" :value="true" :title="t('LabelSelectfolder')" @input="finishPicker(null)">
    <UiStack>
      <UiTitle>{{ t('LabelSelectfolder') }} · {{ picker.index + 1 }} · {{ picker.name }}</UiTitle>
      <UiNote>{{ t(picker.duplicate ? 'BackupFolderDuplicate' : 'BackupFolderMissing') }}</UiNote>
      <UiNote v-if="picker.path">{{ picker.path }}</UiNote>
      <UiFolderTree :items="picker.tree" :value="picker.id" @input="picker.id = $event"
        :label="t('LabelLocalfolder')" :empty-label="t('LabelUntitledfolder')" />
      <UiActions>
        <SyncButton @click="finishPicker(null)">{{ t('LabelCancel') }}</SyncButton>
        <SyncButton :disabled="!picker.id" @click="finishPicker(picker.id)">{{ t('LabelContinue') }}</SyncButton>
      </UiActions>
    </UiStack>
  </UiModal>
</SyncContainer>
</template>

<script>
import { folderTitle } from "../folders";
import { confirmAction } from "../../../ui/confirmation.js";
import { importDrivePair } from "../drive-recovery.cjs";
import { usesFolder, resolveFolders } from "../backup-folders.cjs";
import { readFile, prepareImport } from "../backups.cjs";
import browser, { send } from "../bridge.js";

export default {
  name: "ImportExport",
  components: {},
  data() {
    return {
      picker: null,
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
      received: [],
      receivedBusy: false,
      receivedError: false,
    };
  },
  beforeUnmount() { this.finishPicker(null); },
  async mounted() {
    try {
      const result = await send("receivedProfiles");
      if (Array.isArray(result)) this.received = result;
    } catch { this.receivedError = true; }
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
  watch: {
    accounts: {
      immediate: true,
      handler(profiles, previous) {
        if (previous && Object.keys(previous).length) return;
        this.selected = Object.fromEntries(Object.keys(profiles).map(id => [id, true]));
      },
    },
  },
  methods: {
    chooseFolder({index, profile, path, duplicate, tree}) {
      return new Promise(resolve => {
        this.picker = {
          index, duplicate, resolve, id: "",
          tree: tree.map(root => ({...root, title: this.t("LabelRootfolder")})),
          name: [this.getProviderName(profile.type), profile.label, profile.bookmark_file].filter(Boolean).join(" · "),
          path: path?.map(title => title || this.t("LabelUntitledfolder")).join(" › "),
        };
      });
    },
    finishPicker(id) {
      const picker = this.picker;
      this.picker = null;
      picker?.resolve(id);
    },
    async addReceived(key) {
      this.receivedBusy = true;
      this.receivedError = false;
      try {
        const id = await send("addReceivedProfile",key);
        await this.$store.dispatch("LOAD_ACCOUNTS");
        await this.$router.push({name:"ACCOUNT_OPTIONS",params:{accountId:id}});
      } catch { this.receivedError = true; }
      finally { this.receivedBusy = false; }
    },
    getProviderName(type) {
      if (type === "google-drive") return this.t("LabelAdaptergoogledrive");
      if (type === "git") return this.t("LabelAdaptergit");
      return type;
    },
    getFolderName(path) {
      return folderTitle(path, this.t);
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
        this.operation = this.kind = this.message = "";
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
          const payload = await this.unlock(this.importPassword);
          this.unlock = null;
          this.importPassword = "";
          const list = Array.isArray(payload) ? payload : payload.profiles;
          prepareImport(list);
          const tree = list.some(usesFolder) ? await browser.bookmarks.getTree() : [];
          const roots = await resolveFolders(list, tree, this.chooseFolder);
          if (!roots || (payload.google && !await importDrivePair(chrome.storage.local, payload.google,
            () => confirmAction(document, this.t("BackupReplaceGoogle"))))) {
            this.operation = this.kind = this.message = "";
            return;
          }
          profiles = { list, roots };
        }
        const result = this.retry ? await this.retry() :
          await this.$store.dispatch("IMPORT_ACCOUNTS", profiles);
        this.created = result.ids;
        this.total = result.total;
        this.retry = result.retry;
        if (this.retry) this.status("import", "error", "BackupPartial");
        else this.operation = this.kind = this.message = "";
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
