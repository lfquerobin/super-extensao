<!-- SPDX-License-Identifier: MPL-2.0 -->
<template>
<section class="sync-overview">
  <SyncHeading :title="t('UiProfiles')" :count="accounts.length" :description="t('UiProfilesHelp')">
    <UiButton
      v-if="accounts.length && !error"
      class="sync-button"
      :disabled="busy || loading"
      @click="syncAll"
     type="submit">
      <SyncIcon small aria-hidden="true">mdi-sync</SyncIcon
      >{{ t("LabelSyncall") }}
    </UiButton>
  </SyncHeading>
  <UiAsyncState :kind="error ? 'error' : busy || (loading && !accounts.length) ? 'loading' : ''"
    :text="error ? t(error) : t('UiWorking')" :retry="error ? t('LabelSyncall') : ''" :disabled="busy" @retry="syncAll" />
  <template v-if="accounts.length">
    <UiField class="sync-search ui-focus-within ui-search"
      ><span class="ui-icon ui-icon-search" aria-hidden="true"></span
      ><UiSr>{{ t("UiSearch") }}</UiSr
      ><UiControl v-model="query" type="search" :placeholder="t('UiSearch')"
    /></UiField>
    <div class="sync-profiles">
      <AccountCard
        v-for="account in filtered"
        :key="account.id"
        :account="account"
      />
    </div>
    <UiEmpty as="p" role="status" v-if="!filtered.length" class="sync-empty">{{ t("UiNoMatches") }}</UiEmpty>
    <router-link class="sync-add-profile" to="/new"
      ><SyncIcon small aria-hidden="true">mdi-plus</SyncIcon
      >{{ t("UiNew") }}</router-link
    >
  </template>
  <UiCard v-else-if="!loading" class="sync-empty sync-welcome">
    <div class="sync-empty-icon">
      <SyncIcon large aria-hidden="true">mdi-bookmark-multiple-outline</SyncIcon>
    </div>
    <UiTitle>{{ t("UiEmptyTitle") }}</UiTitle>
    <UiNote>{{ t("UiEmptyHelp") }}</UiNote>
    <router-link
      class="sync-button sync-primary ui-button ui-button-primary"
      to="/new"
      >{{ t("UiCreate")
      }}<SyncIcon small aria-hidden="true">mdi-arrow-right</SyncIcon></router-link
    >
    <router-link to="/importexport">{{ t("LabelImport") }}</router-link>
  </UiCard>
</section>
</template>
<script>
import AccountCard from "../components/AccountCard";
import { actions } from "../store/definitions";
import { uiMessages } from "../messages";
export default {
  name: "Overview",
  components: { AccountCard },
  data() {
    return { query: "", error: "", busy: false };
  },
  computed: {
    accounts() {
      return Object.values(this.$store.state.accounts).sort(
        (a, b) =>
          Number(Boolean(b.data.enabled)) - Number(Boolean(a.data.enabled))
      );
    },
    filtered() {
      const query = this.query.trim().toLocaleLowerCase();
      return this.accounts.filter((a) =>
        [a.data.label, a.label, a.fullPath, a.data.type]
          .join(" ")
          .toLocaleLowerCase()
          .includes(query)
      );
    },
    loading() {
      return this.$store.state.loading.accounts;
    },
  },
  methods: {
    async syncAll() {
      if (this.busy || this.loading) return;
      this.busy = true;
      this.error = "";
      try {
        await this.$store.dispatch(actions.TRIGGER_SYNC_ALL);
      } catch (error) {
        this.error = Object.hasOwn(uiMessages,error.message) ? error.message : "SyncActionFailed";
      } finally {
        this.busy = false;
      }
    },
  },
};
</script>
