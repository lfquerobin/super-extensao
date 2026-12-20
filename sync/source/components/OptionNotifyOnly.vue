<template>
  <section class="mb-4">
    <SyncSwitch :label="t('LabelNotifyonly')" :input-value="notifyOnly" @change="$emit('update:notifyOnly',$event)" />
    <p class="caption">{{t("DescriptionNotifyonly")}}</p>
  </section>
</template>
<script>
export default {
  name:"OptionNotifyOnly",props:{notifyOnly:Boolean},
  emits:["update:notifyOnly"],
};
</script>
