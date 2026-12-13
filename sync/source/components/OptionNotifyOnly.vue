<template>
  <section class="mb-4">
    <SyncSwitch :label="t('LabelNotifyonly')" :input-value="notifyOnly" @change="$emit('update:notifyOnly',$event)" />
    <p class="caption">{{t("DescriptionNotifyonly")}}</p>
    <SyncSwitch v-if="notifyOnly" :label="t('LabelNotifyonlynotifications')" :input-value="notificationsEnabled" @change="changeAlerts" />
  </section>
</template>
<script>
export default {
  name:"OptionNotifyOnly",props:{notifyOnly:Boolean,notificationsEnabled:Boolean},
  emits:["update:notifyOnly","update:notificationsEnabled"],
  methods:{
    async changeAlerts(enabled) {
      const allowed=enabled && await this.$store.dispatch("REQUEST_NOTIFICATION_PERMISSIONS");
      this.$emit("update:notificationsEnabled",!!allowed);
    },
  },
};
</script>
