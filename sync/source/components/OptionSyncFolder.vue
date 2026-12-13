<!-- SPDX-License-Identifier: MPL-2.0 -->
<template>
  <div>
    <div>
      <h3 class="text-h6">{{ t("LabelLocaltarget") }}</h3>
      <p class="caption">{{ t("DescriptionLocaltarget") }}</p>
      <SyncRadioGroup :value="mode" @input="mode = $event" column>
        <SyncRadio value="folder">
          <template #label>
            {{ t("LabelLocalfolder") }}
            <SyncTextField
              outlined
              dense
              :value="path" @input="path = $event"
              class="ms-2"
              readonly
              :aria-label="t('LabelLocalfolder')"
              @click="onTriggerFinder"
            >
              <template #append>
                <SyncIcon
                  color="blue darken-1"
                  aria-hidden="true"
                  @click="onTriggerFinder"
                >
                  mdi-folder
                </SyncIcon>
              </template>
            </SyncTextField>
          </template>
        </SyncRadio>
        <div class="caption ms-8 mb-6">
          {{ t("DescriptionLocalfolder") }}
        </div>
        <SyncRadio :label="t('LabelSyncTabs')" value="tabs" />
        <div class="caption ms-8 mb-2">
          {{ t("DescriptionSyncTabs") }}
        </div>
      </SyncRadioGroup>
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
  props: { value: { type: String, default: undefined } },
  data() {
    return {
      selectedLocalRoot: this.value,
      path: "",
      mode: "folder",
      finder: false,
      folders: [],
      folderLoading: false,
      folderError: false,
      folderRevision: 0,
    };
  },
  watch: {
    finder(open) { if (!open && this.value === 'tabs') this.mode = 'tabs'; },
    value: {
      immediate: true,
      handler(root) {
        this.selectedLocalRoot = root;
        this.mode = root === "tabs" ? "tabs" : "folder";
        void this.updatePath(root);
      },
    },
    mode(next) {
      if (next === "tabs" && this.value !== "tabs") this.$emit("input", next);
      if (next === "folder" && this.value === "tabs") void this.onTriggerFinder();
    },
  },
  beforeUnmount() {this.folderRevision++;},
  methods: {
    async updatePath(root) {
      this.path = this.t("LabelSelectfolder");
      if (!root || root === "tabs") return;
      const { default: tree } = await import("../folders");
      const encoded = await tree.getPathFromLocalId(root);
      if (encoded && this.value === root) this.path = decodeURIComponent(encoded) + "/";
    },
    async onTriggerFinder() {
      this.selectedLocalRoot = this.value === "tabs" ? "" : this.value;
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
