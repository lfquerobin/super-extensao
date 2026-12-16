<template>
  <div>
    <UiActions>
      <UiButton :disabled="authenticating" @click="authenticate">{{ t('LabelLogingoogle') }}</UiButton>
      <span v-if="profile.refreshToken">{{profile.username}}</span>
    </UiActions>
    <p class="caption">{{t(profile.refreshToken?'DescriptionLoggedingoogle':'DescriptionLogingoogle')}}</p>
    <UiAsyncState :kind="authError?'error':authenticating?'loading':''" :text="authError || t('UiWorking')" />
    <SyncTextField :label="t('LabelBookmarksfile')" :value="profile.bookmark_file"
      :rules="[settings?settingsFile:driveFile]" :hint="t(settings?'SettingsFile':'DescriptionBookmarksfilegoogle')" @input="profile.bookmark_file=$event" />
    <OptionPassphrase :required="settings" :value="profile.password || ''" @input="profile.password=$event" />
  </div>
</template>
<script>
import {authorizeDrive} from "../../engine/authorize.cjs";
import {driveFile} from "./profileControls";
import OptionPassphrase from "./OptionPassphrase.vue";
import {validSettingsFile} from "../../settings-profile.cjs";
export default {
  computed:{settings(){return this.profile.localRoot==="settings";}},
  name:"OptionsGoogleDrive",props:{profile:Object},components:{OptionPassphrase},
  data:()=>({authError:"",authenticating:false}),
  methods:{
    driveFile,settingsFile(value){return validSettingsFile(value,this.profile.type);},
    async authenticate(){
      if (this.authenticating) return;
      this.authError="";
      this.authenticating=true;
      const target=this.profile;
      try {
        const {username,refresh_token}=await authorizeDrive();
        if (this.profile===target) Object.assign(target,{username,refreshToken:refresh_token});
      } catch {this.authError=this.t("LabelLoginFlowError");}
      finally {this.authenticating=false;}
    },
  },
};
</script>
