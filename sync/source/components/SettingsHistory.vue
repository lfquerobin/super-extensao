<template>
  <UiStack>
    <UiActions>
      <UiButton :disabled="disabled || busy" @click="load()">{{t("SettingsHistory")}}</UiButton>
    </UiActions>
    <UiAsyncState v-if="busy || error || restored" :kind="busy?'loading':error?'error':'success'"
      :text="t(busy?'UiWorking':error || 'SettingsRestored')" />
    <UiNote v-if="entries && !entries.length && !busy">{{t("SettingsNoHistory")}}</UiNote>
    <UiActions v-for="entry in entries" :key="entry.id">
      <UiButton :disabled="disabled || busy" @click="restore(entry)">
        {{t("SettingsRestore")}} · {{date(entry.at)}}
      </UiButton>
    </UiActions>
  </UiStack>
</template>
<script>
import {send} from "../bridge";
import {confirmAction} from "../../../ui/confirmation.js";
import {i18n} from "../catalog.cjs";
import {uiMessages} from "../messages";
export default {
  name:"SettingsHistory",
  emits:["refresh"],
  props:{id:String,disabled:Boolean},
  data:()=>({entries:null,busy:false,error:"",restored:false}),
  methods:{
    date(at){return new Date(at).toLocaleString(i18n.getLocale());},
    async restore(entry) {
      if (this.busy || this.disabled) return;
      if (await confirmAction(document,this.t("SettingsRestoreConfirm",[this.date(entry.at)])))
        await this.load(entry);
    },
    async load(entry) {
      if (this.busy || this.disabled) return;
      this.busy=true;
      this.error="";
      this.restored=false;
      this.entries=null;
      try {
        if (entry?.id != null) {
          await send("restoreSettings",this.id,entry.id);
          this.restored=true;
        } else this.entries=await send("settingsHistory",this.id);
      } catch (e) {
        this.error=Object.hasOwn(uiMessages,e.message)?e.message:"SyncActionFailed";
      } finally {
        if (entry?.id != null) this.$emit("refresh");
        this.busy=false;
      }
    },
  },
};
</script>
