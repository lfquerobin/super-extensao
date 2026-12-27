<template>
  <div class="ui-stack sync-drive-options">
    <div class="sync-drive-access">
      <div>
        <strong v-if="profile.refreshToken && profile.username">{{ profile.username }}</strong>
        <UiNote>{{ t(profile.refreshToken ? 'DescriptionLoggedingoogle' : 'DescriptionLogingoogle') }}</UiNote>
      </div>
      <UiButton :disabled="authenticating || disabled" @click="authenticate">{{ t('LabelLogingoogle') }}</UiButton>
    </div>
    <UiAsyncState v-if="authError || authenticating" :kind="authError ? 'error' : 'loading'" :text="authError || t('UiWorking')" />
    <SyncTextField :label="t('LabelBookmarksfile')" :value="profile.bookmark_file"
      :rules="[settings?settingsFile:driveFile]" :hint="t(settings?'SettingsFile':'DescriptionBookmarksfilegoogle')" @input="profile.bookmark_file=$event" />
    <OptionPassphrase :required="settings" :value="profile.password || ''" @input="profile.password=$event" />
  </div>
</template>
<script>
import {loginText} from "../../engine/drive-diagnostics.cjs";
import {i18n} from "../catalog.cjs";
import {uiMessages} from "../messages";
import {driveFile} from "./profileControls";
import OptionPassphrase from "./OptionPassphrase.vue";
import {validSettingsFile} from "../../settings-profile.cjs";
export default {
  computed:{settings(){return this.profile.localRoot==="settings";}},
  name:"OptionsGoogleDrive",props:{profile:Object,disabled:Boolean},emits:["refresh"],components:{OptionPassphrase},
  data:()=>({authError:"",authenticating:false}),
  methods:{
    driveFile,settingsFile(value){return validSettingsFile(value,this.profile.type);},
    async authenticate(){
      if (this.authenticating || this.disabled) return;
      this.authError="";
      this.authenticating=true;
      const id=this.$route.params.accountId;
      try {
        // The worker retains the operation if the OAuth window closes the popup.
        await this.$store.dispatch("RECONNECT_DRIVE",id);
        if (this.$route.params.accountId===id) this.$emit("refresh");
      } catch (error) {
        this.authError=loginText(error,i18n.getLocale()) || this.t(Object.hasOwn(uiMessages,error.message)?error.message:"LabelLoginFlowError");
      }
      finally {this.authenticating=false;}
    },
  },
};
</script>
