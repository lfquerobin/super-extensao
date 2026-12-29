<!-- SPDX-License-Identifier: MPL-2.0 -->
<template>
  <div>
    <div>
      <UiTitle as="h3">{{ t("LabelLocaltarget") }}</UiTitle>
      <UiNote>{{ t(allowSettings?"DescriptionSettingsTarget":"DescriptionLocaltarget") }}</UiNote>
      <SyncRadioGroup :aria-label="t('LabelLocaltarget')" :value="mode" @input="mode = $event" column>
        <SyncRadio :label="t('LabelLocalfolder')" value="folder" />
        <UiButton class="sync-folder-picker" aria-haspopup="dialog"
          :aria-label="t('LabelLocalfolder') + ' ' + path" @click="onTriggerFinder">
          <SyncIcon aria-hidden="true">mdi-folder</SyncIcon>
          <span>{{ path }}</span>
        </UiButton>
        <UiNote class="sync-radio-note">{{ t("DescriptionLocalfolder") }}</UiNote>
        <SyncRadio :label="t('LabelSyncTabs')" value="tabs" />
        <UiNote class="sync-radio-note">{{ t("DescriptionSyncTabs") }}</UiNote>
        <SyncRadio v-if="allowSettings" :label="t('LabelSyncSettings')" value="settings" />
      </SyncRadioGroup>
      <UiNotice v-if="browserSynced && mode === 'folder'" kind="warning">{{ t("BrowserSyncWarning") }}</UiNotice>
    </div>
    <UiModal :value="finder" @input="finder = $event" :title="t('LabelLocalfolder')">
      <UiStack>
        <UiTitle>{{ t('LabelLocalfolder') }}</UiTitle>
        <UiAsyncState v-if="folderLoading" kind="loading" :text="t('UiFoldersLoading')" :progress="null" />
        <UiAsyncState v-else-if="folderError" kind="error" :text="t('UiFoldersFailed')" :retry="t('UiRetry')" @retry="onTriggerFinder" />
        <UiAsyncState v-else-if="!folders.length" kind="empty" :text="t('UiFoldersEmpty')" />
        <UiFolderTree v-else :value="selectedLocalRoot" @input="selectFolder" :items="folders" :label="t('LabelLocalfolder')" :empty-label="t('LabelUntitledfolder')" />
        <UiActions class="ui-actions-end">
          <UiButton @click="finder = false">{{ t('UiClose') }}</UiButton>
        </UiActions>
      </UiStack>
    </UiModal>
  </div>
</template>

<script>
import { isVivaldi } from "../folders";

export default {
  emits: ["input"],
  name: "OptionSyncFolder",
  props: { allowSettings:Boolean, value: { type: String, default: undefined } },
  data() {
    return {
      selectedLocalRoot: this.value,
      path: "",
      browserSynced: false,
      mode: "folder",
      finder: false,
      folders: [],
      folderLoading: false,
      folderError: false,
      folderRevision: 0,
    };
  },
  watch: {
    finder(open) { if (!open && ['tabs','settings'].includes(this.value)) this.mode = this.value; },
    value: {
      immediate: true,
      handler(root) {
        this.selectedLocalRoot = root;
        this.mode = ["tabs","settings"].includes(root) ? root : "folder";
        void this.updatePath(root);
      },
    },
    mode(next) {
      if (["tabs","settings"].includes(next) && this.value !== next) this.$emit("input", next);
      if (next === "folder" && ["tabs","settings"].includes(this.value)) void this.onTriggerFinder();
    },
  },
  beforeUnmount() {this.folderRevision++;},
  methods: {
    async updatePath(root) {
      this.browserSynced = false;
      this.path = this.t("LabelSelectfolder");
      if (!root || ["tabs","settings"].includes(root)) return;
      const { default: tree } = await import("../folders");
      const encoded = await tree.getPathFromLocalId(root);
      if (this.value !== root) return;
      const browser = (await import("../bridge")).default;
      try {
        const nodes = root === "0" ? (await browser.bookmarks.getTree())[0]?.children : await browser.bookmarks.get(root);
        if (this.value === root) this.browserSynced = !!nodes?.some(node => node.syncing === true);
      } catch { /* Older browsers may not expose sync status. */ }
      if (encoded && this.value === root) this.path = decodeURIComponent(encoded) + "/";
    },
    async onTriggerFinder() {
      if (this.finder && this.folderLoading) return;
      this.selectedLocalRoot = ["tabs","settings"].includes(this.value) ? "" : this.value;
      this.finder = true;
      const revision = ++this.folderRevision;
      this.folderLoading = true;
      this.folderError = false;
      try {
        const browser = (await import("../bridge")).default;
        const folders = this.filterOutBookmarks((await isVivaldi()) ? await browser.bookmarks.getSubTree("1") : await browser.bookmarks.getTree());
        if (revision === this.folderRevision && this.finder) this.folders = folders;
      } catch {
        if (revision === this.folderRevision && this.finder) this.folderError = true;
      } finally {
        if (revision === this.folderRevision) this.folderLoading = false;
      }
    },
    filterOutBookmarks(children) {
      return children.filter(node => !node.url).map(node =>
        node.children ? { ...node, children: this.filterOutBookmarks(node.children) } : node
      );
    },
    selectFolder(id) {
      if (this.folderLoading || this.folderError || !id) return;
      this.selectedLocalRoot = id;
      this.$emit('input', id);
    },
  },
};
</script>
