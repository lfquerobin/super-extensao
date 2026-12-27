<!-- SPDX-License-Identifier: MPL-2.0 -->
<template>
<section class="sync-connections">
  <progress v-if="saving" class="ui-progress sync-saving" :aria-label="t('UiSaving')"></progress>
  <SyncHeading :title="t('UiConnections')" :description="t('UiConnectionHelp')" />
  <UiForm class="sync-form" @submit.prevent>
    <UiNotice class="sync-notice">{{ t("SuperOAuthHelp") }}</UiNotice>
    <UiField
      >{{ t("SuperRedirect")
      }}<UiControl
        :value="redirectUrl"
        readonly
        @focus="$event.target.select()"
    /></UiField>
    <UiFieldset :disabled="loading || loadError || recovering">
      <legend>Google Drive</legend>
      <UiField
        >{{ t("SuperGoogleId")
        }}<UiControl
          v-model.trim="oauth.googleClientId"
          autocomplete="off"
      /></UiField>
      <UiField
        >{{ t("SuperGoogleSecret")
        }}<UiControl
          v-model.trim="oauth.googleClientSecret"
          type="password"
          autocomplete="new-password"
      /></UiField>
    </UiFieldset>
    <UiAsyncState v-if="loadError || loading" :kind="loadError ? 'error' : 'loading'" :text="error || t('UiWorking')"
      :retry="loadError ? t('UiRetry') : ''" @retry="load" />
    <UiSaveState v-else :saving="saving" :error="error"
      :labels="{ retry: t('UiRetry') }" @retry="retry" />
  </UiForm>
  <UiStack v-if="!loading && !loadError">
    <UiNote>{{t("DriveLocalOnly")}}</UiNote>
    <UiActions>
      <UiButton data-action="find-drive-backups" :disabled="recovering || saving || !!error" @click="recover()">
        {{t("DriveFindBackups")}}
      </UiButton>
    </UiActions>
    <UiAsyncState v-if="recovering || recoveryError" :kind="recovering?'loading':'error'"
      :text="t(recovering?'UiWorking':recoveryError)" />
    <UiNote v-if="restored" role="status">{{t("DriveRestored")}}</UiNote>
    <UiNote v-else-if="backups && !backups.length && !recoveryError" role="status">{{t("DriveNoBackup")}}</UiNote>
    <UiActions v-for="entry in backups" :key="entry.key+entry.id">
      <UiButton data-action="restore-drive-backup" :disabled="recovering || saving || !!error" @click="recover(entry)">
        {{t("DriveRestore")}} · {{date(entry.at)}}
      </UiButton>
    </UiActions>
  </UiStack>
</section>
</template>
<script>
import { createAutoSave } from "../../../ui/autosave.js";
import browser from "../bridge";
import {findDriveBackups,restoreDrive} from "../drive-recovery.cjs";
import {confirmAction} from "../../../ui/confirmation.js";
import {i18n} from "../catalog.cjs";
export default {
  name: "Connections",
  data() {
    return {
      oauth: {
        googleClientId: "",
        googleClientSecret: "",
      },
      redirectUrl: chrome.identity.getRedirectURL(),
      backups:null, recovering:false, recoveryError:"", restored:false,
      saved: false,
      savedData: "",
      saving: false,
      loading: true,
      loadError: false,
      error: "",
    };
  },
  watch: {
    oauth: {
      deep: true, flush: 'post',
      handler() {
        if (this.loading || (!this.saving && !this.autoSave.error && JSON.stringify(this.oauth) === this.savedData)) return;
        this.restored=false; this.backups=null; this.recoveryError="";
        this.saved = false;
        void this.autoSave.set(this.oauth);
      },
    },
  },
  async created() {
    this.autoSave = createAutoSave({
      write: oauthClients => browser.storage.local.set({oauthClients}),
      onState: state => {
        this.saving = state.saving;
        this.error = state.error ? this.t('UiAutoSaveFailed') : '';
        if (state.value) this.savedData = JSON.stringify(state.value);
        this.saved = !state.saving && !state.error && JSON.stringify(this.oauth) === this.savedData;
      },
    });
    await this.load();
  },
  methods: {
    date(at){return new Date(at).toLocaleString(i18n.getLocale());},
    async recover(entry) {
      if (this.recovering || this.saving || this.error || this.loading || this.loadError) return;
      this.recovering=true;
      this.recoveryError="";
      this.restored=false;
      try {
        if (!entry) {
          const result=await findDriveBackups(chrome.storage.local);
          this.backups=result.entries;
          if (result.unreadable) this.recoveryError="DriveUnreadable";
        } else if (await confirmAction(document,this.t("DriveRestoreConfirm",[this.date(entry.at)]))) {
          const next=await restoreDrive(chrome.storage.local,entry,this.oauth);
          this.savedData=JSON.stringify(next);
          this.oauth=next;
          this.backups=null;
          this.restored=true;
        }
      } catch (err) {
        this.recoveryError=["SyncProfilesLocked","SyncSettingsChanged"].includes(err.message)?err.message:"DriveRecoveryFailed";
      } finally {this.recovering=false;}
    },
    retry() {return this.loadError ? this.load() : this.autoSave.retry();},
    async load() {
      this.loading = true; this.error = ''; this.loadError = false;
      try {
        const data = await browser.storage.local.get({oauthClients: {}});
        this.oauth = {...this.oauth, ...data.oauthClients};
        this.savedData = JSON.stringify(this.oauth);
      } catch {
        this.loadError = true;
        this.error = this.t('UiConnectionLoadFailed');
      } finally {this.loading = false;}
    },
  },
  async beforeRouteLeave() {
    if (this.recovering) return false;
    await this.$nextTick();
    await this.autoSave.flush();
    return this.loadError || !this.error;
  },
};
</script>
