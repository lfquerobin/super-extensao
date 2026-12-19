<!-- SPDX-License-Identifier: MPL-2.0 -->
<template>
  <div>
    <div class="text-h6" role="heading" aria-level="3">{{ t(label) }}</div>
    <p class="caption">{{ t(filePassword?'DescriptionFilePassphrase':required?'SettingsPassword':settingsPassword?'SettingsPasswordOptional':'DescriptionPassphrase') }}</p>
    <SyncTextField :rules="rules" :value="draft ?? value" :label="t(label)" :type="showPassphrase ? 'text' : 'password'"
      autocomplete="new-password" @input="edit" @blur="commit">
      <template #append>
        <UiButton :aria-label="showPassphrase ? t('LabelHidepassword') : t('LabelShowpassword')"
          @click="showPassphrase = !showPassphrase">
          <SyncIcon aria-hidden="true">{{ showPassphrase ? 'mdi-eye' : 'mdi-eye-off' }}</SyncIcon>
        </UiButton>
      </template>
    </SyncTextField>
  </div>
</template>
<script>
import {validPassphrase,validOptionalPassphrase} from "../../settings-profile.cjs";
export default {
  name: 'OptionPassphrase', emits: ['input'],
  props: {required:Boolean,filePassword:Boolean,settingsPassword:Boolean,commitOnBlur:Boolean,value: {type: String, required: true}},
  data: () => ({showPassphrase: false,draft:null}),
  computed: {
    label() { return this.filePassword ? 'LabelFilePassphrase' : this.settingsPassword ? 'IncludeSettingsKey' : 'LabelPassphrase'; },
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
