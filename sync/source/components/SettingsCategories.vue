<template>
  <UiStack class="sync-categories">
    <UiTitle as="h3">{{t("LabelSyncSettings")}}</UiTitle>
    <UiNote>{{t("DescriptionSyncSettings")}}</UiNote>
    <UiActions>
      <UiButton :disabled="selected.length===categories.length" @click="select(categories)">{{t("SettingsAll")}}</UiButton>
      <UiButton @click="select(defaultCategories)">{{t("SettingsDefaults")}}</UiButton>
    </UiActions>
    <div class="sync-category-grid" role="group" :aria-label="t('LabelSyncSettings')">
      <SyncCheckbox v-for="category in categories" :key="category" :label="t('Settings_'+category)"
        :input-value="selected.includes(category)" :disabled="selected.length===1 && selected.includes(category)"
        @change="toggle(category,$event)" />
    </div>
    <UiNote v-if="selected.includes('reading')">{{t("SettingsPrivateReading")}}</UiNote>
    <UiNote v-if="selected.includes('images')">{{t("SettingsImagesInfo")}}</UiNote>
    <UiNotice v-if="sensitive" kind="warning">
      <p>{{t("SettingsConsentInfo")}}</p>
      <UiButton @click="authorize">{{t(consent?'SettingsRevoke':'SettingsAllow')}}</UiButton>
    </UiNotice>
  </UiStack>
</template>
<script>
import {categories,defaultCategories,selectCategories} from "../../settings-profile.cjs";
import {confirmAction} from "../../../ui/confirmation.js";
export default {
  name:"SettingsCategories",
  props:{value:Array,consent:Boolean},
  emits:["input","update:consent"],
  data:()=>({categories,defaultCategories}),
  computed:{
    selected(){return selectCategories(this.value);},
    sensitive(){return this.selected.some(id=>["cleanup","vpn","modules"].includes(id));},
  },
  methods:{
    toggle(category,active) {
      this.select(active?[...this.selected,category]:this.selected.filter(id=>id!==category));
    },
    select(list) {
      const next=selectCategories(list);
      if (["cleanup","modules","vpn"].some(id=>next.includes(id)!==this.selected.includes(id)))
        this.$emit("update:consent",false);
      this.$emit("input",next);
    },
    async authorize() {
      if (this.consent) this.$emit("update:consent",false);
      else if (await confirmAction(document,this.t("SettingsConsentConfirm"),{confirmLabel:this.t("SettingsAllow")}))
        this.$emit("update:consent",true);
    },
  },
};
</script>
