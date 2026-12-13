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
    v-if="error"
    role="alert"
    class="ui-notice sync-notice sync-error ui-notice-error"
  >
    {{ error }}
  </UiNotice>
  <p v-if="loading" role="status">{{ t("UiWorking") }}</p>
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
        <component v-if="section.id==='server'" :is="data.type==='git'?'OptionsGit':'OptionsGoogleDrive'" :profile="data" />
        <OptionSyncFolder v-if="section.id==='folder'" :value="data.localRoot" @input="data.localRoot=$event" />
        <template v-if="section.id==='sync'">
          <template v-for="[field,component] in schedule" :key="field">
            <component v-if="field!=='syncInterval' || data.syncIntervalEnabled" :is="component" :value="data[field]" @input="data[field]=$event" />
          </template>
          <OptionNotifyOnly v-model:notify-only="data.notifyOnly" v-model:notifications-enabled="data.notificationsEnabled" />
        </template>
        <template v-if="section.id==='danger'">
          <OptionFailsafe :value="data.failsafe" @input="data.failsafe=$event" />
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
  <UiAsyncState v-if="supported" :kind="saving ? 'loading' : error ? 'error' : saved ? 'success' : ''"
    :text="saving ? t('UiWorking') : error || (saved ? t('UiSaved') : '')"
    :retry="error === t('UiAutoSaveFailed') ? t('UiRetry') : ''" @retry="autoSave.retry()" />
</section>
</template>
<script>
import { createAutoSave } from "../../../ui/autosave.js";
import { isSupportedProvider } from "../../providers.cjs";
import { confirmAction } from "../../../ui/confirmation.js";
import { PathHelper } from "../folders";
import BrowserTree from "../folders";
import { actions } from "../store/definitions";
import OptionsGoogleDrive from "../components/OptionsGoogleDrive";
import OptionsGit from "../components/OptionsGit.vue";

import OptionSyncFolder from "../components/OptionSyncFolder";
import OptionNotifyOnly from "../components/OptionNotifyOnly";
import {OptionFailsafe,OptionAutoSync,OptionSyncInterval,OptionSyncIntervalEnabled,OptionSyncOnStartup,OptionSyncStrategy,OptionNestedSync} from "../components/profileControls";
export default {
  name: "AccountOptions",
  components: {
    OptionsGit,OptionSyncFolder,OptionNotifyOnly,OptionFailsafe,OptionAutoSync,OptionSyncInterval,OptionSyncIntervalEnabled,OptionSyncOnStartup,OptionSyncStrategy,OptionNestedSync,
    OptionsGoogleDrive,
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
      error: "",
      saving: false,
      deleted: false,
    };
  },
  computed: {
    supported() { return isSupportedProvider(this.data.type); },
    id() {
      return this.$route.params.accountId;
    },
    loading() {
      return (
        !this.$store.state.accounts[this.id] ||
        !this.$store.state.accounts[this.id].data ||
        !Object.keys(this.$store.state.accounts[this.id].data).length
      );
    },
    localRoot() {
      return this.data ? this.data.localRoot : null;
    },
    saved() {
      return this.savedData === JSON.stringify(this.data);
    },
  },
  watch: {
    data: {
      deep: true, flush: 'post',
      async handler() {
        await this.$nextTick();
        if (!this.autoSave || this.deleted || this.loading || !this.supported) return;
        if (this.saved && !this.saving && !this.autoSave.error) {this.error = ''; return;}
        const form = this.$el.querySelector('form');
        if (form && !form.checkValidity()) { this.error = this.t('UiInvalidConfig'); return; }
        void this.autoSave.set(this.data);
      },
    },
    localRoot() {
      this.updateFolderName();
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
        this.error = form && !form.checkValidity() && !this.saved ? this.t('UiInvalidConfig')
          : state.error ? this.t('UiAutoSaveFailed') : '';
      },
    });
    this.updateFolderName();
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
    async onDeleteUnsupported() {
      if (await confirmAction(document, this.t("SuperRemoveConfirm"))) await this.onDelete();
    },
    async updateFolderName() {
      const pathArray = PathHelper.pathToArray(
        decodeURIComponent(await BrowserTree.getPathFromLocalId(this.localRoot))
      );
      this.folderName = pathArray[pathArray.length - 1];
    },
    async onDelete() {
      this.deleted = true;
      await this.autoSave.flush();
      try {
        await this.$store.dispatch(actions.DELETE_ACCOUNT, this.id);
        this.$router.push("/");
      } catch (error) {
        this.deleted = false;
        this.error = error.message || String(error);
      }
    },
    async onReset() {
      try {
        await this.$store.dispatch(actions.RESET_ACCOUNT, this.id);
      } catch (error) {
        this.error = error.message || String(error);
      }
    },
  },
};
</script>
