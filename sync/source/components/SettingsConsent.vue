<template>
  <UiNotice as="div" kind="warning" class="ui-stack">
    <p>{{t("SettingsConsentInfo")}}</p>
    <UiButton @click="authorize">{{t(consent?'SettingsRevoke':'SettingsAllow')}}</UiButton>
  </UiNotice>
</template>
<script>
import {confirmAction} from "../../../ui/confirmation.js";
export default {
  name:"SettingsConsent",
  props:{consent:Boolean},
  emits:["update:consent"],
  methods:{
    async authorize() {
      if (this.consent) this.$emit("update:consent",false);
      else if (await confirmAction(document,this.t("SettingsConsentConfirm"),{confirmLabel:this.t("SettingsAllow")}))
        this.$emit("update:consent",true);
    },
  },
};
</script>
