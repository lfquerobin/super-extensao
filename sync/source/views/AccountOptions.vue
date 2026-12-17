<!-- SPDX-License-Identifier: MPL-2.0 -->
<template>
<section class="sync-settings">
  <UiHeading class="sync-section-title">
    <div>
      <p class="sync-eyebrow">{{ data.type }}</p>
      <h2>{{ data.label || folderName || t("LabelOptions") }}</h2>
    </div>
    <router-link class="sync-button ui-button" to="/">{{
      t("LabelBack")
    }}</router-link>
  </UiHeading>
  <UiNotice
    v-if="actionError" kind="error" class="sync-notice sync-error"
  >
    {{ actionError }}
  </UiNotice>
  <UiAsyncState v-if="loading" kind="loading" :text="t('UiWorking')" />
  <UiNotice v-if="!loading && !supported" kind="warning">{{ t("SyncProviderDisabled") }}</UiNotice>
  <UiButton v-if="!loading && !supported" @click="onDeleteUnsupported">{{ t("LabelRemoveaccount") }}</UiButton>
  <SyncForm v-if="!loading && supported" class="mt-3 mb-3">
    <SyncSwitch v-if="data.localRoot === 'tabs'" :label="t('SyncIgnorePinnedTabs')" :input-value="data.ignorePinnedTabs === true" @change="data.ignorePinnedTabs = $event" />
    <SyncTextField :value="data.label" :label="t('LabelAccountlabel')" :hint="t('DescriptionAccountlabel')" @input="data.label=$event" />
    <SyncCard v-for="section in sections" :key="section.id" class="mb-4">
      <SyncCardTitle :id="section.id" role="heading" aria-level="2">
        <SyncIcon aria-hidden="true">{{section.icon}}</SyncIcon> {{t(section.title)}}
      </SyncCardTitle>
      <SyncCardBody>
        <template v-if="section.id==='server'">
          <OptionsGit v-if="data.type==='git'" :profile="data" :review="$route.query.access==='git'"
            :can-retry="canRetry" @retry="retryGit"/>
          <OptionsGoogleDrive v-else :profile="data" :disabled="saving || !saved || !!saveError" @refresh="reloadProfile" />
        </template>
        <template v-if="section.id==='folder'">
          <template v-if="!settings">
            <OptionSyncFolder :value="data.localRoot" @input="data.localRoot=$event" />
            <SyncSwitch :label="t('IncludeSettings')" :input-value="data.includeSettings===true"
              @change="data.includeSettings=$event; data.settingsConsent=false" />
            <template v-if="data.includeSettings">
              <UiNote>{{t("IncludeSettingsHelp")}}</UiNote>
              <UiNote v-if="reuseKey">{{t("IncludeSettingsReuse")}}</UiNote>
              <OptionPassphrase v-else required :value="data.passphrase || ''" @input="data.passphrase=$event" />
            </template>
          </template>
          <template v-if="settings || data.includeSettings">
            <SettingsCategories :value="data.settingsCategories" @input="data.settingsCategories=$event" v-model:consent="data.settingsConsent"/>
            <SettingsHistory :key="id" :id="id" :disabled="saving || !saved" @refresh="reloadProfile" />
          </template>

        </template>
        <template v-if="section.id==='sync'">
          <template v-for="[field,component] in schedule" :key="field">
            <component v-if="(!settings || field!=='nestedSync') && (field!=='syncInterval' || data.syncIntervalEnabled)" :is="component" :value="data[field]" @input="data[field]=$event" />
          </template>
          <OptionNotifyOnly v-model:notify-only="data.notifyOnly" v-model:notifications-enabled="data.notificationsEnabled" />
        </template>
        <template v-if="section.id==='danger'">
          <OptionFailsafe v-if="!settings" :value="data.failsafe" @input="data.failsafe=$event" />
          <p class="caption">{{t('DescriptionDownloadlogs')}}</p>
          <UiActions>
            <UiButton @click="$store.dispatch('DOWNLOAD_LOGS',true)">{{t('LabelDownloadanonymizedlogs')}}</UiButton>
            <UiButton @click="$store.dispatch('DOWNLOAD_LOGS',false)">{{t('LabelDownloadfulllogs')}}</UiButton>
          </UiActions>
          <p class="caption">{{t('DescriptionResetcache')}}</p>
          <UiActions>
            <UiButton @click="onReset">{{t('LabelResetCache')}}</UiButton>
            <UiButton @click="onDeleteUnsupported">{{t('LabelRemoveaccount')}}</UiButton>
          </UiActions>
        </template>
      </SyncCardBody>
    </SyncCard>
  </SyncForm>
  <UiSaveState v-if="supported && !loading" :saving="saving" :dirty="!saved" :saved="saved"
    :invalid="invalid" :error="saveError" :labels="{ saving: t('UiWorking'), saved: t('UiSaved'), retry: t('UiRetry') }"
    @retry="autoSave.retry()" />
</section>
</template>
<script>
import { createAutoSave } from "../../../ui/autosave.js";
import { isSupportedProvider } from "../../providers.cjs";
import { confirmAction } from "../../../ui/confirmation.js";
import BrowserTree, { folderTitle } from "../folders";
import { actions } from "../store/definitions";
import OptionsGoogleDrive from "../components/OptionsGoogleDrive";
import OptionPassphrase from "../components/OptionPassphrase.vue";
import {validPassphrase} from "../../settings-profile.cjs";
import OptionsGit from "../components/OptionsGit.vue";

import SettingsCategories from "../components/SettingsCategories.vue";
import SettingsHistory from "../components/SettingsHistory.vue";
import OptionSyncFolder from "../components/OptionSyncFolder";
import OptionNotifyOnly from "../components/OptionNotifyOnly";
import {OptionFailsafe,OptionAutoSync,OptionSyncInterval,OptionSyncIntervalEnabled,OptionSyncOnStartup,OptionSyncStrategy,OptionNestedSync} from "../components/profileControls";
export default {
  name: "AccountOptions",
  components: {
    OptionPassphrase,OptionsGit,OptionSyncFolder,OptionNotifyOnly,OptionFailsafe,OptionAutoSync,OptionSyncInterval,OptionSyncIntervalEnabled,OptionSyncOnStartup,OptionSyncStrategy,OptionNestedSync,
    OptionsGoogleDrive,SettingsCategories,SettingsHistory,
  },
  data() {
    return {
      sections:[
        {id:"server",title:"LabelOptionsServerDetails",icon:"mdi-account-box"},
        {id:"folder",title:"LabelOptionsFolderMapping",icon:"mdi-folder-outline"},
        {id:"sync",title:"LabelOptionsSyncBehavior",icon:"mdi-sync-circle"},
        {id:"danger",title:"LabelOptionsDangerous",icon:"mdi-alert-circle"},
      ],
      schedule:[
        ["enabled","OptionAutoSync"],["syncOnStartupEnabled","OptionSyncOnStartup"],
        ["syncIntervalEnabled","OptionSyncIntervalEnabled"],["syncInterval","OptionSyncInterval"],
        ["strategy","OptionSyncStrategy"],["nestedSync","OptionNestedSync"],
      ],
      folderName: "",
      data: {},
      savedData: false,
      actionError: "",
      invalid: "",
      saveError: "",
      saving: false,
      deleted: false,
      retrying: false,
    };
  },
  computed: {
    settings() { return this.data.localRoot==="settings"; },
    reuseKey() { return this.data.type==="google-drive" && !this.data.passphrase && validPassphrase(this.data.password); },
    consentScope() {
      return this.settings || this.data.includeSettings ? JSON.stringify(["localRoot","type","url","branch","bookmark_file","refreshToken","passphrase","password"].map(key=>this.data[key])) : null;
    },
    error() { return this.invalid || this.saveError || this.actionError; },
    supported() { return isSupportedProvider(this.data.type); },
    id() {
      return this.$route.params.accountId;
    },
    loading() {
      const account = this.$store.state.accounts[this.id];
      return Object.keys(account?.data ?? {}).length === 0;
    },
    canRetry() {
      const profile=this.$store.state.accounts[this.id]?.data;
      return this.saved && !this.saving && !this.saveError && !this.invalid && !this.retrying && !!profile &&
        !profile.scheduled && profile.syncing!==true && !Number.isFinite(profile.syncing);
    },
    saved() {
      return this.savedData === JSON.stringify(this.data);
    },
  },
  watch: {
    consentScope(next,previous) {
      if (previous && next!==previous && (this.settings || this.data.includeSettings)) this.data.settingsConsent=false;
    },
    data: {
      deep: true, flush: 'post',
      async handler() {
        await this.$nextTick();
        if (!this.autoSave || this.deleted || this.loading || !this.supported) return;
        this.invalid = '';
        if (this.saved && !this.saving && !this.autoSave.error) return;
        const form = this.$el.querySelector('form');
        if (form && !form.checkValidity()) { this.invalid = this.t('UiInvalidConfig'); return; }
        void this.autoSave.set(this.data);
      },
    },
    "data.localRoot"(root, _previous, onCleanup) {
      this.folderName = "";
      if (!root) return;
      let current = true;
      onCleanup(() => { current = false; });
      void BrowserTree.getPathFromLocalId(root).then(path => {
        if (current && path) this.folderName = folderTitle(path, this.t);
      });
    },
    loading() {
      if (this.loading) return;
      this.savedData = JSON.stringify(this.$store.state.accounts[this.id].data);
      this.data = JSON.parse(this.savedData);
    },
  },
  created() {
    const id = this.id;
    this.autoSave = createAutoSave({
      write: data => this.$store.dispatch(actions.STORE_ACCOUNT, {id, data}),
      onState: state => {
        this.saving = state.saving;
        if (state.value) this.savedData = JSON.stringify(state.value);
        const form = this.$el?.querySelector?.('form');
        this.invalid = form && !form.checkValidity() && !this.saved ? this.t('UiInvalidConfig') : '';
        this.saveError = state.error ? this.t('UiAutoSaveFailed') : '';
      },
    });
    if (!this.loading) {
      this.savedData = JSON.stringify(this.$store.state.accounts[this.id].data);
      this.data = JSON.parse(this.savedData);
    }
  },
  async beforeRouteLeave() {
    await this.$nextTick();
    await this.autoSave.flush();
    return this.deleted || this.saved || (!this.autoSave.error && !this.error);
  },
  methods: {
    async retryGit() {
      if (!this.canRetry || this.data.type!=="git") return;
      this.retrying=true;
      this.actionError="";
      try {
        // A credential edit can involve multiple keystrokes. Retry only on
        // request after the final write, never replay a one-time override.
        const id=this.id;
        await this.$store.dispatch(this.data.notifyOnly?"CHECK_ACCOUNT":"TRIGGER_SYNC",id);
        if (this.id===id) await this.$router.push("/");
      } catch {this.actionError=this.t("SyncActionFailed");}
      finally {this.retrying=false;}
    },
    async reloadProfile() {
      try {
        await this.$store.dispatch("LOAD_ACCOUNTS");
        if (!this.saved) return;
        this.savedData=JSON.stringify(this.$store.state.accounts[this.id].data);
        this.data=JSON.parse(this.savedData);
      } catch {this.actionError=this.t("SyncLoadFailed");}
    },
    async onDeleteUnsupported() {
      if (await confirmAction(document, this.t("SuperRemoveConfirm"))) await this.onDelete();
    },
    async onDelete() {
      this.actionError = '';
      this.deleted = true;
      await this.autoSave.flush();
      try {
        await this.$store.dispatch(actions.DELETE_ACCOUNT, this.id);
        this.$router.push("/");
      } catch (error) {
        this.deleted = false;
        this.actionError = error.message || String(error);
      }
    },
    async onReset() {
      this.actionError = '';
      try {
        await this.$store.dispatch(actions.RESET_ACCOUNT, this.id);
      } catch (error) {
        this.actionError = error.message || String(error);
      }
    },
  },
};
</script>
