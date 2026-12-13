<template>
  <div>
    <SyncTextField :label="t('LabelGiturl')" :value="profile.url" :rules="[repositoryUrl]" @input="profile.url=$event" />
    <SyncTextField :label="t('LabelUsername')" :value="profile.username" @input="profile.username=$event" />
    <SyncTextField :label="t('LabelPassword')" :type="visible?'text':'password'" :value="profile.password"
      autocomplete="new-password" @input="profile.password=$event">
      <template #append>
        <UiButton :aria-label="t(visible?'LabelHidepassword':'LabelShowpassword')" @click="visible=!visible">
          <SyncIcon aria-hidden="true">{{ visible?'mdi-eye-off':'mdi-eye' }}</SyncIcon>
        </UiButton>
      </template>
    </SyncTextField>
    <SyncTextField :label="t('LabelGitbranch')" :rules="[value=>!!value?.trim()]" :value="profile.branch" @input="profile.branch=$event" />
    <SyncTextField :label="t('LabelBookmarksfile')" :hint="t('DescriptionBookmarksfilegit')" :rules="[gitFile]"
      :value="profile.bookmark_file" @input="profile.bookmark_file=$event" />
    <OptionFileType :value="profile.bookmark_file_type" @input="profile.bookmark_file_type=$event" />
    <OptionClientCert :value="profile.includeCredentials" @input="profile.includeCredentials=$event" />
    <OptionAllowRedirects :value="profile.allowRedirects" @input="profile.allowRedirects=$event" />
  </div>
</template>
<script>
import {OptionFileType,OptionAllowRedirects,OptionClientCert,repositoryUrl,gitFile} from "./profileControls";
export default {
  name:"OptionsGit",components:{OptionFileType,OptionAllowRedirects,OptionClientCert},props:{profile:Object},
  data:()=>({visible:false}),methods:{repositoryUrl,gitFile},
};
</script>
