<template>
  <UiCard class="sync-profile" as="article" :data-state="status" :aria-busy="!!data.syncing">
    <header class="sync-profile-top">
      <span class="sync-provider">{{ provider }}</span>
      <span class="sync-status" role="status">
        <SyncIcon aria-hidden="true" :class="{spinning:status==='syncing'}">{{indicator[0]}}</SyncIcon>
        {{t(indicator[1])}}
      </span>
    </header>
    <h3>{{data.label || folder || account.label}}</h3>
    <p class="sync-folder">
      <SyncIcon aria-hidden="true">{{data.localRoot==='tabs'?'mdi-tab':'mdi-folder-outline'}}</SyncIcon>
      {{folder}}
    </p>
    <p class="sync-destination">{{destination}}</p>
    <UiAsyncState :kind="level" :text="summary" :progress="progress" />
    <UiNotice v-if="supported && data.failsafe===false" kind="warning">{{t('StatusFailsafeoff')}}</UiNotice>
    <UiNotice v-if="data.ignoredBookmarks && !data.syncing && !data.error" kind="warning">
      {{t('SyncIgnoredBookmarks').replace('{count}',data.ignoredBookmarks)}}
    </UiNotice>
    <UiAsyncState v-if="actionError" kind="error" :text="actionError" />
    <UiActions class="sync-profile-actions">
      <router-link :to="settings" class="sync-button ui-button">
        <SyncIcon aria-hidden="true">mdi-cog-outline</SyncIcon>{{t("LabelOptions")}}
      </router-link>
      <router-link v-if="status==='authorize'" :to="settings" class="sync-button ui-button ui-button-primary">
        {{t("LabelAuthorize")}}
      </router-link>
      <UiButton v-else-if="status==='syncing'" :disabled="cancelling" @click="cancel">
        {{t("LabelCancelsync")}}
      </UiButton>
      <UiButton v-else class="sync-primary ui-button-primary" :disabled="!available" @click="onTriggerSync">
        <SyncIcon aria-hidden="true">mdi-sync</SyncIcon>{{t("LabelSyncnow")}}
      </UiButton>
    </UiActions>
    <details class="ui-disclosure sync-advanced" v-if="supported">
      <summary>{{t("UiAdvanced")}}</summary>
      <UiActions>
        <UiButton v-for="(item,direction) in directions" :key="direction" :disabled="!available" @click="confirmDirection=direction">
          {{t(item.title)}}
        </UiButton>
        <UiButton v-if="status==='scheduled'" :disabled="busy" @click="force">{{t('LabelScheduledforcesync')}}</UiButton>
        <UiButton @click="perform('DOWNLOAD_LOGS',false)">{{t('LabelDebuglogs')}}</UiButton>
      </UiActions>
    </details>
    <UiModal v-if="confirmation" :value="true" :title="t(confirmation.title)" @input="confirmDirection=''">
      <UiStack class="sync-confirm">
        <UiTitle>{{t(confirmation.title)}}</UiTitle>
        <p>{{t(confirmation.description)}}</p>
        <UiNotice kind="warning">{{t("UiDirectionWarning")}}</UiNotice>
        <UiActions>
          <UiButton @click="confirmDirection=''">{{t("LabelCancel")}}</UiButton>
          <UiButton class="ui-button-primary" :disabled="!available" @click="runDirection">{{t("LabelContinue")}}</UiButton>
        </UiActions>
      </UiStack>
    </UiModal>
  </UiCard>
</template>
<script>
import humanize from "humanize-duration";
import {confirmAction} from "../../../ui/confirmation.js";
import {isSupportedProvider} from "../../providers.cjs";
import {i18n} from "../catalog.cjs";
const indicators={
  disabled:["mdi-pause-circle-outline","StatusDisabled"],
  syncing:["mdi-sync","StatusSyncing"],
  scheduled:["mdi-clock-outline","StatusScheduled"],
  authorize:["mdi-account-key","StatusAuthorizationneeded"],
  error:["mdi-alert-circle-outline","StatusError"],
  pending:["mdi-cloud-sync-outline","StatusNeedssync"],
  ok:["mdi-check-circle-outline","StatusAllgood"],
};
export default {
  name:"AccountCard",
  props:{account:{type:Object,required:true}},
  data:()=>({
    confirmDirection:"",busy:false,cancelling:false,actionError:"",
    directions:{
      down:{title:"LabelSyncDownOnce",description:"DescriptionSyncDown",action:"TRIGGER_SYNC_DOWN"},
      up:{title:"LabelSyncUpOnce",description:"DescriptionSyncUp",action:"TRIGGER_SYNC_UP"},
    },
  }),
  computed:{
    data(){return this.account.data;},
    settings(){return {name:"ACCOUNT_OPTIONS",params:{accountId:this.account.id}};},
    supported(){return isSupportedProvider(this.data.type);},
    provider(){return this.data.type==="git"?"Git":this.data.type==="google-drive"?"Google Drive":this.data.type;},
    folder(){
      if(this.data.localRoot==="tabs") return this.t("LabelSyncTabs");
      if(!this.data.localRoot) return this.t("LabelSelectfolder");
      try {return decodeURIComponent(this.account.fullPath) || this.t("LabelRootfolder");}
      catch {return this.account.fullPath;}
    },
    destination(){
      if(!this.supported) return "";
      const {url,bookmark_file,branch}=this.data;
      if(this.data.type==="git") {
        try {return [new URL(url).hostname,branch,bookmark_file].filter(Boolean).join(" · ");}
        catch {return bookmark_file;}
      }
      return bookmark_file;
    },
    status(){
      const p=this.data;
      if(!this.supported) return "disabled";
      if(p.syncing) return "syncing";
      if(p.scheduled) return "scheduled";
      if(p.type==="google-drive" && !p.refreshToken) return "authorize";
      if(p.error) return "error";
      if(p.pendingChanges) return "pending";
      return p.enabled || p.syncIntervalEnabled || p.syncOnStartupEnabled?"ok":"disabled";
    },
    indicator(){return indicators[this.status];},
    available(){return this.supported && !this.busy && !["syncing","scheduled","authorize"].includes(this.status);},
    progress(){return typeof this.data.syncing==="number"?this.data.syncing*100:this.data.syncing?null:undefined;},
    level(){return ({error:"error",syncing:"loading",pending:"warning",authorize:"warning"})[this.status] || "info";},
    summary(){
      if(!this.supported) return this.t("SyncProviderDisabled");
      const p=this.data,changes=p.pendingChanges;
      switch(this.status) {
        case "syncing":return this.t("DescriptionSyncinprogress");
        case "scheduled":return this.t("DescriptionSyncscheduled");
        case "authorize":return this.t("DescriptionAuthorizationneeded");
        case "pending":return changes.initial ? this.t("DescriptionPendingInitialSync")
          : this.t("DescriptionPendingChanges",[changes.local,changes.server]);
      }
      const last=p.lastSync?this.t("StatusLastsynced",[humanize(Date.now()-p.lastSync,{
        largest:1,round:true,language:i18n.getLocale()==="pt-BR"?"pt":"en",
      })]):this.t("StatusNeversynced");
      return [p.error,last].filter(Boolean).join(" · ");
    },
    confirmation(){return this.directions[this.confirmDirection];},
  },
  methods:{
    async perform(action,value=this.account.id){
      if(this.busy) return;
      this.actionError="";
      this.busy=true;
      try {await this.$store.dispatch(action,value);}
      catch (error) {this.actionError=this.t(error.message);}
      finally {this.busy=false;}
    },
    async cancel(){
      this.cancelling=true;
      try {await this.$store.dispatch("CANCEL_SYNC",this.account.id);}
      catch (error) {this.actionError=this.t(error.message);}
      finally {this.cancelling=false;}
    },
    onTriggerSync(){if(this.available) return this.perform("TRIGGER_SYNC");},
    runDirection(){
      const plan=this.confirmation;
      this.confirmDirection="";
      if(plan && this.available) return this.perform(plan.action);
    },
    async force(){
      if(await confirmAction(document,this.t("DescriptionScheduledforcesync"))) return this.perform("FORCE_SYNC");
    },
  },
};
</script>
