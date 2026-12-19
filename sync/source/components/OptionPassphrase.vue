<!-- SPDX-License-Identifier: MPL-2.0 -->
<template>
  <SyncTextField :rules="rules" :value="draft ?? value" :label="t(label)" :hint="t(hint)"
    :type="showPassphrase ? 'text' : 'password'" autocomplete="new-password" @input="edit" @blur="commit">
    <template #append>
      <UiButton :aria-label="showPassphrase ? t('LabelHidepassword') : t('LabelShowpassword')"
        @click="showPassphrase = !showPassphrase">
        <SyncIcon aria-hidden="true">{{ showPassphrase ? 'mdi-eye' : 'mdi-eye-off' }}</SyncIcon>
      </UiButton>
    </template>
  </SyncTextField>
</template>
<script>
import {validPassphrase,validOptionalPassphrase} from "../../settings-profile.cjs";
export default {
  name: 'OptionPassphrase', emits: ['input'],
  props: {required:Boolean,filePassword:Boolean,settingsPassword:Boolean,commitOnBlur:Boolean,value: {type: String, required: true}},
  data: () => ({showPassphrase: false,draft:null}),
  computed: {
    label() { return this.filePassword ? 'LabelFilePassphrase' : this.settingsPassword ? 'IncludeSettingsKey' : 'LabelPassphrase'; },
    hint() {
      if (this.filePassword) return 'DescriptionFilePassphrase';
      if (this.required) return 'SettingsPassword';
      return this.settingsPassword ? 'SettingsPasswordOptional' : 'DescriptionPassphrase';
    },
    rules() { return this.required ? [validPassphrase] : this.filePassword || this.settingsPassword ? [validOptionalPassphrase] : []; },
  },
  methods: {
    edit(value) {
      if (this.commitOnBlur) this.draft=value;
      else this.$emit('input',value);
    },
    commit() {
      if (this.draft===null) return;
      this.$emit('input',this.draft);
      this.draft=null;
    },
  },
};
</script>
