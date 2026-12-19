<template>
  <div>
    <SyncTextField data-git-url :label="t('LabelGiturl')" :value="profile.url" :rules="[repositoryUrl]" @input="profile.url=$event" />
    <SyncTextField :label="t('LabelUsername')" :value="profile.username" @input="profile.username=$event" />
    <SyncTextField data-git-secret :label="t('LabelPassword')" :type="visible?'text':'password'" :value="profile.password"
      autocomplete="new-password" @input="profile.password=$event">
      <template #append>
        <UiButton :aria-label="t(visible?'LabelHidepassword':'LabelShowpassword')" @click="visible=!visible">
          <SyncIcon aria-hidden="true">{{ visible?'mdi-eye-off':'mdi-eye' }}</SyncIcon>
        </UiButton>
      </template>
    </SyncTextField>
    <UiActions v-if="review">
      <UiButton :disabled="!canRetry" @click="$emit('retry')">{{t('UiRetry')}}</UiButton>
    </UiActions>
    <SyncTextField :label="t('LabelGitbranch')" :rules="[value=>!!value?.trim()]" :value="profile.branch" @input="profile.branch=$event" />
    <SyncTextField :label="t('LabelBookmarksfile')" :hint="t(settings?'SettingsFile':'DescriptionBookmarksfilegit')" :rules="[settings?settingsFile:gitFile]"
      :value="profile.bookmark_file" @input="profile.bookmark_file=$event" />
    <OptionPassphrase v-if="settings" required :value="profile.passphrase || ''" @input="profile.passphrase=$event" />
    <template v-else>
      <OptionFileType :value="profile.bookmark_file_type" @input="profile.bookmark_file_type=$event" />
      <OptionPassphrase file-password commit-on-blur :value="profile.filePassphrase || ''" @input="profile.filePassphrase=$event" />
    </template>
    <OptionClientCert :value="profile.includeCredentials" @input="profile.includeCredentials=$event" />
    <OptionAllowRedirects :value="profile.allowRedirects" @input="profile.allowRedirects=$event" />
  </div>
</template>
<script>
import OptionPassphrase from "./OptionPassphrase.vue";
import {OptionFileType,OptionAllowRedirects,OptionClientCert,repositoryUrl,gitFile} from "./profileControls";
import {validSettingsFile} from "../../settings-profile.cjs";
export default {
  computed:{settings(){return this.profile.localRoot==="settings";}},
  name:"OptionsGit",components:{OptionPassphrase,OptionFileType,OptionAllowRedirects,OptionClientCert},
  props:{profile:Object,review:Boolean,canRetry:Boolean},emits:["retry"],
  data:()=>({visible:false}),
  mounted(){
    if (!this.review) return;
    const target=this.profile.errorCode==="SyncGitNotFound"?"[data-git-url]":"[data-git-secret]";
    const field=this.$el.querySelector(target);
    field?.focus();
    field?.select();
  },
  methods:{repositoryUrl,gitFile,settingsFile(value){return validSettingsFile(value,this.profile.type);}},
};
</script>
