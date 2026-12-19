<template>
  <UiCard as="section" class="sync-wizard ui-wizard">
    <UiSteps :steps="steps.map(key=>t(key))" :current="currentStep" :label="t('UiNew')" />
    <UiStack class="ui-wizard-body">
      <h2 class="headline">{{t(title)}}</h2>
      <UiAsyncState v-if="createError" kind="error" :text="createError" />
      <section v-if="currentStep===0">
        <p class="sync-wizard-help">{{t("UiWizardHelp")}}</p>
        <div class="sync-service-grid" role="group" :aria-label="t(title)">
          <UiButton v-for="provider in providers" :key="provider.id" class="sync-service"
            :class="{selected:adapter===provider.id}" :aria-pressed="adapter===provider.id" @click="choose(provider.id)">
            <span class="sync-service-heading">
              <SyncIcon aria-hidden="true">{{provider.icon}}</SyncIcon>
              <strong>{{provider.label}}</strong>
              <SyncIcon v-if="adapter===provider.id" aria-hidden="true">mdi-check-circle</SyncIcon>
            </span>
            <span>{{t('UiService'+provider.id)}}</span>
          </UiButton>
        </div>
      </section>
      <SyncTextField v-else-if="currentStep===1" :value="label" :label="t('LabelAccountlabel')"
        :hint="t('DescriptionAccountlabel')" @input="label=$event" @keydown.enter.prevent="advance" />
      <section v-else-if="currentStep===2">
        <template v-if="git">
          <SyncTextField :value="server" :rules="[repositoryUrl]" :label="t('LabelGiturl')" @input="server=$event"/>
          <UiNotice kind="warning" v-if="server.startsWith('http:')">{{t("DescriptionNonhttps")}}</UiNotice>
          <SyncTextField :value="username" :label="t('LabelUsername')" @input="username=$event"/>
          <SyncTextField :value="password" :type="visible?'text':'password'" :label="t('LabelPassword')"
            autocomplete="new-password" @input="password=$event">
            <template #append>
              <UiButton :aria-label="t(visible?'LabelHidepassword':'LabelShowpassword')" @click="visible=!visible">
                <SyncIcon aria-hidden="true">{{visible?'mdi-eye-off':'mdi-eye'}}</SyncIcon>
              </UiButton>
            </template>
          </SyncTextField>
        </template>
        <p v-else>{{t("DescriptionLogingoogle")}}</p>
      </section>
      <section v-else-if="currentStep===3">
        <OptionSyncFolder allow-settings :value="localRoot" @input="selectTarget" />
        <SyncTextField :label="t('LabelBookmarksfile')" :value="bookmark_file" :rules="[fileRule]"
          :hint="t(settings?'SettingsFile':git?'DescriptionBookmarksfilegit':'DescriptionBookmarksfilegoogle')" @input="bookmark_file=$event"/>
        <template v-if="git">
          <SyncTextField :value="branch" :label="t('LabelGitbranch')" @input="branch=$event"/>
          <OptionFileType v-if="!settings" :value="bookmark_file_type" @input="bookmark_file_type=$event" />
          <OptionPassphrase v-if="!settings" file-password :value="filePassphrase" @input="filePassphrase=$event" />
        </template>
        <SyncSwitch v-if="!settings" :label="t('IncludeSettings')" :input-value="includeSettings"
          @change="includeSettings=$event; settingsConsent=false" />
        <UiNote v-if="includeSettings">{{t("IncludeSettingsHelp")}}</UiNote>
        <OptionPassphrase v-if="!git || settings || includeSettings" :required="settings || includeSettings" :value="passphrase" @input="passphrase=$event" />
        <SettingsCategories v-if="settings || includeSettings" :value="settingsCategories" @input="settingsCategories=$event" v-model:consent="settingsConsent"/>
      </section>
      <section v-else-if="currentStep===4">
        <OptionAutoSync :value="enabled" @input="enabled=$event"/>
        <OptionSyncOnStartup :value="syncOnStartupEnabled" @input="syncOnStartupEnabled=$event"/>
        <OptionSyncIntervalEnabled :value="syncIntervalEnabled" @input="syncIntervalEnabled=$event"/>
        <OptionSyncInterval v-if="syncIntervalEnabled" :value="syncInterval" @input="syncInterval=$event"/>
        <OptionNotifyOnly v-model:notify-only="notifyOnly" v-model:notifications-enabled="notificationsEnabled"/>
        <OptionSyncStrategy :value="strategy" @input="strategy=$event"/>
        <OptionNestedSync v-if="!settings" :value="nestedSync" @input="nestedSync=$event"/>
      </section>
      <p v-else>{{t("DescriptionAccountcreated")}}</p>
      <UiActions class="form-buttons">
        <router-link v-if="currentStep===0" class="sync-button ui-button" to="/importexport">{{t('LabelImportExport')}}</router-link>
        <router-link v-else-if="currentStep===5" class="sync-button ui-button ui-button-primary" to="/">{{t('UiProfiles')}}</router-link>
        <UiButton v-else :disabled="busy" @click="back">{{t("LabelBack")}}</UiButton>
        <UiButton v-if="currentStep<5" class="ui-button-primary" :disabled="busy || !ready" @click="advance">
          {{t(busy?"UiWorking":nextLabel)}}
        </UiButton>
      </UiActions>
    </UiStack>
  </UiCard>
</template>
<script>
import {openWizardTab} from "../wizardTransfer";
import {authorizeDrive} from "../../engine/authorize.cjs";
import {defaultCategories,validPassphrase,validOptionalPassphrase,validSettingsFile} from "../../settings-profile.cjs";
import SettingsCategories from "../components/SettingsCategories.vue";
import OptionSyncFolder from "../components/OptionSyncFolder";
import OptionPassphrase from "../components/OptionPassphrase";
import OptionNotifyOnly from "../components/OptionNotifyOnly";
import {
  OptionAutoSync,OptionSyncInterval,OptionSyncIntervalEnabled,OptionSyncOnStartup,OptionSyncStrategy,
  OptionNestedSync,OptionFileType,repositoryUrl,gitFile,driveFile,
} from "../components/profileControls";

const defaultConnection=()=>({
  username:"",password:"",passphrase:"",filePassphrase:"",refreshToken:"",
  server:"https://",branch:"main",bookmark_file:"bookmarks.xbel",bookmark_file_type:"xbel",
});
const defaultDraft=()=>({
  adapter:"google-drive",label:"",currentStep:0,
  includeSettings:false,settingsCategories:[...defaultCategories],settingsConsent:false,localRoot:null,enabled:true,syncIntervalEnabled:true,syncInterval:15,syncOnStartupEnabled:false,
  notifyOnly:false,notificationsEnabled:false,strategy:"default",nestedSync:true,...defaultConnection(),
});
const draftFields=Object.keys(defaultDraft());
export default {
  name:"NewAccount",
  components:{SettingsCategories,OptionAutoSync,OptionSyncInterval,OptionSyncIntervalEnabled,OptionSyncOnStartup,OptionSyncStrategy,
    OptionNestedSync,OptionFileType,OptionSyncFolder,OptionNotifyOnly,OptionPassphrase},
  data:()=>({
    providers:[{id:"google-drive",icon:"mdi-google-drive",label:"Google Drive"},{id:"git",icon:"mdi-git",label:"Git"}],
    steps:["UiProvider","UiName","UiAccess","UiFolder","UiDone"],
    ...defaultDraft(),busy:false,visible:false,createError:"",
  }),
  async mounted(){
    document.getElementById("openOptions")?.addEventListener("click",this.openInTab);
    const host=document.getElementById("syncApp");
    const id=host?.dataset.handoff;
    if(!id) return;
    delete host.dataset.handoff;
    this.busy=true;
    try {
      const draft=await chrome.runtime.sendMessage({action:"sync:takeDraft",id});
      if(!draft) throw Error();
      for(const key of draftFields) this[key]=draft[key];
      const tab=await chrome.tabs.getCurrent();
      await chrome.tabs.update(tab.id,{active:true});
      if(draft.authorize && !this.git && this.currentStep===2) await this.signIn();
    } catch {this.createError=this.t("UiDraftTransferFailed");}
    finally {this.busy=false;}
  },
  beforeUnmount(){
    document.getElementById("openOptions")?.removeEventListener("click",this.openInTab);
    this.transfer?.abort();
  },
  watch:{
    consentScope(next,previous){
      if(previous && next!==previous) this.settingsConsent=false;
    },
  },
  computed:{
    consentScope(){
      return this.settings || this.includeSettings?JSON.stringify([this.adapter,this.server,this.branch,this.bookmark_file,this.refreshToken,this.passphrase,this.password]):null;
    },
    git(){return this.adapter==="git";},
    title(){return ["LabelChooseadapter","LabelAccountlabel",this.git?"LabelServersetup":"LabelGoogledrivesetup",
      "LabelSyncfoldersetup","LabelSyncbehaviorsetup","LabelAccountcreated"][this.currentStep];},
    nextLabel(){return this.currentStep===2 && !this.git?"LabelLogingoogle":this.currentStep===4?"UiCreate":"LabelContinue";},
    settings(){return this.localRoot==="settings";},
    fileRule(){return this.settings?value=>validSettingsFile(value,this.adapter):this.git?gitFile:driveFile;},
    validTarget(){
      return !!this.localRoot && this.fileRule(this.bookmark_file) &&
        (!(this.settings || this.includeSettings) || validPassphrase(this.passphrase)) &&
        (!this.git || (!!this.branch.trim() && (this.settings || validOptionalPassphrase(this.filePassphrase))));
    },
    ready(){
      if(this.currentStep===2) return !this.git || repositoryUrl(this.server);
      if(this.currentStep>=3) return this.validTarget;
      return true;
    },
  },
  methods:{
    repositoryUrl,
    async openInTab(event){
      if(document.body.dataset.activeTab!=="sync" || this.currentStep===5) return;
      event.preventDefault();
      if(this.busy) return;
      this.busy=true;
      try {await this.transferDraft(false);}
      finally {this.busy=false;}
    },
    async transferDraft(authorize){
      this.transfer=new AbortController();
      try {
        const draft=Object.fromEntries(draftFields.map(key=>[key,this[key]]));
        await openWizardTab({...draft,authorize},this.transfer.signal);
      } catch {this.createError=this.t("UiDraftTransferFailed");}
      finally {this.transfer=null;}
    },
    async signIn(){
      try {
        const {username,refresh_token}=await authorizeDrive();
        if(this.git || this.currentStep!==2) return;
        Object.assign(this,{username,refreshToken:refresh_token,currentStep:3});
      } catch {this.createError=this.t("LabelLoginFlowError");}
    },
    selectTarget(root){
      if ((root==="settings")!==this.settings) {
        this.bookmark_file=root==="settings"?"settings.json":"bookmarks.xbel";
        this.passphrase="";
        this.filePassphrase="";
        this.includeSettings=false;
        this.settingsConsent=false;
        this.syncOnStartupEnabled=root==="settings";
      }
      this.localRoot=root;
    },
    choose(id){
      if(id!==this.adapter) Object.assign(this,defaultConnection(),{adapter:id,settingsConsent:false,bookmark_file:this.settings?"settings.json":"bookmarks.xbel"});
    },
    back(){this.createError="";this.currentStep--;this.visible=false;},
    async advance(){
      if(this.busy || !this.ready) return;
      this.createError="";
      this.visible=false;
      if(this.currentStep===4) return this.onCreate();
      if(this.currentStep===2 && !this.git) {
        this.busy=true;
        try {
          if(!await this.$store.dispatch("REQUEST_NETWORK_PERMISSIONS")) throw Error();
          // A new profile has no durable ID. Transfer its one-time draft
          // before opening Google so the wizard survives loss of popup focus.
          if(location.pathname==="/popup.html" && new URLSearchParams(location.search).get("view")!=="sidepanel")
            return await this.transferDraft(true);
          return await this.signIn();
        } catch {this.createError=this.t("LabelLoginFlowError");return;}
        finally {this.busy=false;}
      }
      this.currentStep++;
    },
    async onCreate(){
      if(this.busy) return;
      if(!this.validTarget || (this.git?!repositoryUrl(this.server):!this.refreshToken)){
        this.createError=this.t("UiInvalidConfig");
        return;
      }
      this.busy=true;
      this.createError="";
      try {
        const shared=["username","label","localRoot","bookmark_file","enabled","syncInterval","syncIntervalEnabled",
          "syncOnStartupEnabled","notifyOnly","notificationsEnabled","strategy","nestedSync"];
        const details=this.git?{url:this.server,password:this.password,branch:this.branch,bookmark_file_type:this.bookmark_file_type}
          :{password:this.passphrase,refreshToken:this.refreshToken,bookmark_file_type:"xbel"};
        if (this.git && !this.settings && this.filePassphrase) details.filePassphrase=this.filePassphrase;
        if (this.settings || this.includeSettings) {
          if (this.settings) details.bookmark_file_type="xbel";
          else details.includeSettings=true;
          details.settingsCategories=[...this.settingsCategories];
          details.settingsConsent=this.settingsConsent;
          if(this.git) details.passphrase=this.passphrase;
        }
        await this.$store.dispatch("CREATE_ACCOUNT",{
          type:this.adapter,...Object.fromEntries(shared.map(key=>[key,this[key]])),...details,
        });
        this.currentStep=5;
      } catch(error) {this.createError=this.t(error.message);}
      finally {this.busy=false;}
    },
  },
};
</script>
