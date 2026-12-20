<template>
  <SyncTextField :type="visible ? 'text' : 'password'" autocomplete="new-password" v-bind="$attrs">
    <template #append>
      <UiButton class="ui-button-icon" :disabled="$attrs.disabled"
        :aria-label="t(visible?'LabelHidepassword':'LabelShowpassword')" @click="visible=!visible">
        <SyncIcon aria-hidden="true">{{visible?'mdi-eye-off':'mdi-eye'}}</SyncIcon>
      </UiButton>
    </template>
  </SyncTextField>
</template>
<script>
export default { name:"SyncSecret", inheritAttrs:false, data:()=>({visible:false}) };
</script>
