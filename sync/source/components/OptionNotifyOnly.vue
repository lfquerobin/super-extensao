<template>
  <section class="mb-4">
    <SyncSwitch :hint="t('DescriptionNotifyonly')" :label="t('LabelNotifyonly')" :input-value="notifyOnly" @change="$emit('update:notifyOnly',$event)" />
  </section>
</template>
<script>
export default {
  name:"OptionNotifyOnly",props:{notifyOnly:Boolean},
  emits:["update:notifyOnly"],
};
</script>
