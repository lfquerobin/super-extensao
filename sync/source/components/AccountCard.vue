<template>
  <UiCard class="sync-profile" as="article" :aria-labelledby="'sync-profile-'+account.id" :data-state="status" :aria-busy="status==='syncing' || busy">
    <header class="sync-profile-top">
      <span class="sync-provider">{{ provider }}</span>
      <span v-if="status!=='ok'" class="sync-status" role="status">
        <SyncIcon aria-hidden="true" :class="{spinning:status==='syncing'}">{{indicator[0]}}</SyncIcon>
        {{t(indicator[1])}}
      </span>
    </header>
    <UiTitle as="h3" :id="'sync-profile-'+account.id">{{data.label || folder || account.label}}</UiTitle>
    <p class="sync-folder">
      <SyncIcon aria-hidden="true">{{data.localRoot==='settings'?'mdi-cog-outline':data.localRoot==='tabs'?'mdi-tab':'mdi-folder-outline'}}</SyncIcon>
      {{folder}}
    </p>
    <UiNote class="sync-destination">{{destination}}</UiNote>
    <UiNote v-if="status==='ok'" class="sync-destination">{{lastSync}}</UiNote>
    <progress v-else-if="status==='syncing'" class="ui-progress" max="100" :value="progress"
      :aria-label="t('StatusSyncing')"></progress>
    <UiAsyncState v-else :kind="level" :text="summary"
      :detail="status==='error' ? lastSync : ''"
      :retry="inlineAction" :disabled="busy" @retry="recover" />
    <UiNotice v-if="supported && data.localRoot!=='settings' && data.failsafe===false" kind="warning">{{t('StatusFailsafeoff')}}</UiNotice>
    <UiNotice v-if="data.ignoredBookmarks && status!=='syncing' && !data.error" kind="warning">
      {{t('SyncIgnoredBookmarks').replace('{count}',data.ignoredBookmarks)}}
    </UiNotice>
    <UiAsyncState v-if="actionError" kind="error" :text="actionError"
      :retry="retrySync && available ? t('UiRetry') : ''" @retry="onTriggerSync" />
    <UiActions class="sync-profile-actions">
      <router-link :to="settings" class="sync-button ui-button">
        <SyncIcon aria-hidden="true">mdi-cog-outline</SyncIcon>{{t("LabelOptions")}}
      </router-link>
      <router-link v-if="needsLogin" to="/connections" class="sync-button ui-button">{{t("UiConnections")}}</router-link>
      <UiButton v-else-if="status==='syncing'" :disabled="cancelling" @click="cancel">
        {{t("LabelCancelsync")}}
      </UiButton>
      <UiButton v-else-if="!hasInlineRetry" class="sync-primary ui-button-primary" :disabled="!available" @click="onTriggerSync">
        <SyncIcon aria-hidden="true">mdi-sync</SyncIcon>{{t("LabelSyncnow")}}
      </UiButton>
    </UiActions>
    <details class="ui-disclosure sync-advanced" v-if="supported">
      <summary>{{t("UiAdvanced")}}</summary>
      <UiActions>
        <UiButton v-if="(needsLogin || gitAccess) && status==='error'" :disabled="!available" @click="onTriggerSync">
          {{t("UiRetry")}}
        </UiButton>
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
import {uiMessages} from "../messages";
import {loginText} from "../../engine/drive-diagnostics.cjs";
import {isDriveAuthError} from "../../engine/authorize.cjs";
const indicators={
  disabled:["mdi-pause-circle-outline","StatusDisabled"],
  syncing:["mdi-sync","StatusSyncing"],
  scheduled:["mdi-clock-outline","StatusScheduled"],
  authorize:["mdi-account-key","StatusAuthorizationneeded"],
  error:["mdi-alert-circle-outline","StatusError"],
  pending:["mdi-cloud-sync-outline","StatusNeedssync"],
  ready:["mdi-cloud-sync-outline","StatusReady"],
};
export default {
  name:"AccountCard",
  props:{account:{type:Object,required:true}},
  data:()=>({
    confirmDirection:"",busy:false,cancelling:false,actionError:"",retrySync:false,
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
      if(this.data.localRoot==="settings") return this.t("LabelSyncSettings");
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
      if(p.syncing === true || Number.isFinite(p.syncing)) return "syncing";
      if(p.scheduled) return "scheduled";
      if(p.type==="google-drive" && !p.refreshToken) return "authorize";
      if(p.error) return "error";
      if(p.pendingChanges) return "pending";
      if(!p.enabled && !p.syncIntervalEnabled && !p.syncOnStartupEnabled) return "disabled";
      return p.lastSync ? "ok" : "ready";
    },
    needsLogin(){
      if(this.status==="authorize") return true;
      return this.status==="error" && this.data.type==="google-drive" && isDriveAuthError(this.data,uiMessages);
    },
    gitAccess(){
      return this.status==="error" && this.data.type==="git" &&
        ["SyncGitAuthorizationRequired","SyncGitAccessDenied","SyncGitNotFound"].includes(this.data.errorCode);
    },
    inlineAction(){
      if(this.gitAccess) return this.t(this.data.errorCode==="SyncGitAuthorizationRequired"?"UiEditCredential":"UiCheckGitAccess");
      if(this.needsLogin) {
        if(this.busy) return this.t("UiGoogleConnecting");
        return this.t(this.status==="authorize"?"LabelAuthorize":"UiGoogleReconnect");
      }
      return this.status==="error" && !this.actionError ? this.t("UiRetry") : "";
    },
    indicator(){return indicators[this.status];},
    available(){return this.supported && !this.busy && !["syncing","scheduled","authorize"].includes(this.status);},
    hasInlineRetry(){return (this.status==="error" && !this.actionError) || (this.retrySync && this.available);},
    progress(){
      if(this.status !== "syncing") return undefined;
      if(!Number.isFinite(this.data.syncing)) return null;
      return Math.round(Math.min(1,Math.max(0,this.data.syncing))*100);
    },
    lastSync(){
      return this.data.lastSync?this.t("StatusLastsynced",[humanize(Date.now()-this.data.lastSync,{
        largest:1,round:true,language:i18n.getLocale()==="pt-BR"?"pt":"en",
      })]):this.t("StatusNeversynced");
    },
    level(){return ({error:"error",pending:"warning",authorize:"warning"})[this.status] || "info";},
    summary(){
      if(!this.supported) return this.t("SyncProviderDisabled");
      const p=this.data,changes=p.pendingChanges;
      switch(this.status) {
        case "error":
          if(!this.needsLogin) return p.error;
          for (const prefix of Object.values(uiMessages.SyncGoogleAuthorizationRequired)) {
            if (String(p.error).startsWith(prefix)) return this.t("UiGoogleReconnectHelp")+p.error.slice(prefix.length);
          }
          return p.error;
        case "scheduled":return this.t("DescriptionSyncscheduled");
        case "authorize":return this.t("DescriptionAuthorizationneeded");
        case "pending":return changes.initial ? this.t("DescriptionPendingInitialSync")
          : this.t("DescriptionPendingChanges",[changes.local,changes.server]);
      }
      return this.lastSync;
    },
    confirmation(){return this.directions[this.confirmDirection];},
  },
  watch:{
    status(next){
      if(next==="syncing" || next==="scheduled") {
        this.actionError="";
        this.retrySync=false;
      }
    },
  },
  methods:{
    async perform(action,value=this.account.id){
      if(this.busy) return;
      this.actionError="";
      this.retrySync=false;
      this.busy=true;
      try {await this.$store.dispatch(action,value);}
      catch (error) {
        // One-way overrides always require another explicit confirmation.
        this.retrySync=action==="TRIGGER_SYNC";
        this.actionError=loginText(error,i18n.getLocale()) || this.t(Object.hasOwn(uiMessages,error.message) ? error.message : "SyncActionFailed");
      }
      finally {this.busy=false;}
    },
    async cancel(){
      this.actionError="";
      this.retrySync=false;
      this.cancelling=true;
      try {await this.$store.dispatch("CANCEL_SYNC",this.account.id);}
      catch (error) {this.actionError=this.t(Object.hasOwn(uiMessages,error.message) ? error.message : "SyncActionFailed");}
      finally {this.cancelling=false;}
    },
    recover(){
      if(this.gitAccess) return this.$router.push({...this.settings,query:{access:"git"}});
      if(this.needsLogin) return this.perform("RECONNECT_DRIVE");
      return this.onTriggerSync();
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
