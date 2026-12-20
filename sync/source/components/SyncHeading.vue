<template>
  <UiHeading class="sync-section-title">
    <div>
      <UiTitle>{{ title }} <span v-if="count != null" class="sync-count ui-count">{{ count }}</span></UiTitle>
      <UiNote v-if="description">{{ description }}</UiNote>
    </div>
    <slot />
  </UiHeading>
</template>
<script>
export default { name:"SyncHeading", props:{ title:String, description:String, count:Number } };
</script>
