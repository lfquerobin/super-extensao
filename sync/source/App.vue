<!-- SPDX-License-Identifier: MPL-2.0 -->
<template>
<div id="app" class="sync-workspace">
  <header v-if="!embedded" class="sync-heading">
    <UiField v-if="!embedded" class="sync-language"
      ><UiSr>{{ t("SuperLanguage") }}</UiSr
      ><UiControl as="select"
        v-model="locale"
        :aria-label="t('SuperLanguage')"
        @change="changeLocale"
      >
        <option value="pt-BR">PT-BR</option>
        <option value="en">EN</option>
      </UiControl></UiField
    >
  </header>
  <UiNav
    ref="navigation"
    :class="hostNavigation ? 'sub-nav ui-submenu' : 'sync-navigation'"
    :aria-label="t('SuperSyncTitle')"
  >
    <router-link
      v-for="item in navigation"
      :key="item.path"
      :class="{ tab: hostNavigation, active: active(item.path) }"
      :to="item.path"
      :exact="item.path === '/'"
      :aria-current="active(item.path) ? 'page' : null"
      ><SyncIcon v-if="!hostNavigation" small aria-hidden="true">{{
        item.icon
      }}</SyncIcon
      >{{ t(item.label) }}</router-link
    >
  </UiNav>
  <UiAsyncState v-if="!initialized" kind="loading" :text="t('UiWorking')" />
  <UiNotice
    v-if="loadError"
    role="alert"
    class="sync-notice sync-error" kind="error"
  >
    {{ t("SyncLoadFailed") }}
    <UiButton class="sync-button" @click="load" :disabled="retrying">
      {{ t(retrying ? "UiWorking" : "UiRetry") }}
    </UiButton>
  </UiNotice>
  <!-- Preserve unsaved drafts across transient refresh errors. A lock still
       unmounts the profile and credentials screens immediately. -->
  <main class="sync-main" v-if="profilesReady && !locked" v-show="!loadError"
    ><router-view :key="$route.path"
  /></main>
  <section v-if="initialized && locked" class="sync-unlock">
    <SyncIcon large aria-hidden="true">mdi-lock-outline</SyncIcon>
    <UiTitle>{{ t("LabelUnlock") }}</UiTitle>
    <UiForm @submit.prevent="onUnlock">
      <UiField
        >{{ t("LabelKey")
        }}<UiControl
          v-model="key"
          type="password"
          autocomplete="current-password"
          required
      /></UiField>
      <UiNotice
        v-if="unlockError"
        role="alert"
        class="sync-error" kind="error"
      >
        {{ unlockError }}
      </UiNotice>
      <UiButton
        class="sync-button sync-primary ui-button-primary"
        :disabled="unlocking"
       type="submit">
        {{ unlocking ? t("UiWorking") : t("LabelUnlock") }}
      </UiButton>
    </UiForm>
  </section>
</div>
</template>
<script>
import { actions } from "./store/definitions";
import Controller from "./bridge";
import { i18n } from "./catalog.cjs";
import { translationState, setupDirection } from "./plugins/i18n";
export default {
  name: "SuperSync",
  data() {
    return {
      locale: i18n.getLocale(),
      embedded: Boolean(document.getElementById("language")),
      hostNavigation: Boolean(document.getElementById("syncSubmenu")),
      key: "",
      unlockError: "",
      loadError: "",
      initialized: false,
      profilesReady: false,
      retrying: false,
      unlocking: false,
      navigation: [
        {
          path: "/",
          label: "UiProfiles",
          icon: "mdi-bookmark-multiple-outline",
        },
        { path: "/new", label: "UiNew", icon: "mdi-plus" },
        { path: "/importexport", label: "UiBackup", icon: "mdi-tray-arrow-up" },
        {
          path: "/connections",
          label: "UiConnections",
          icon: "mdi-link-variant",
        },
      ],
    };
  },
  computed: {
    locked() {
      return this.$store.state.locked;
    },
  },
  mounted() {
    const target = document.getElementById("syncSubmenu");
    const navigation = this.$refs.navigation?.$el;
    if (target && navigation) {
      target.append(navigation);
      this.cleanupNavigation = () => { if (navigation.parentElement === target) navigation.remove(); };
    }
  },
  async created() {
    const preferences = globalThis.SuperPreferences;
    const root = document.getElementById("syncPanel") || document.documentElement;
    const stopTheme = preferences.bindTheme(root);
    const stopLocale = preferences.locale.watch(async (locale) => {
      this.locale = locale;
      if (locale === i18n.getLocale()) return;
      i18n.setLocales([locale]);
      await i18n.load();
      translationState.version++;
      setupDirection();
    });
    let unregister = () => {};
    let disposed = false;
    const onPageHide = event => { if (!event.persisted) cleanup(); };
    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      window.removeEventListener("pagehide", onPageHide);
      stopTheme();
      stopLocale();
      unregister();
    };
    this.cleanupPreferences = cleanup;
    window.addEventListener("pagehide", onPageHide);
    await this.load();
    try {
      const controller = await Controller.getSingleton();
      if (disposed) return;
      unregister = controller.onStatusChange(() => {
        if (this.profilesReady && !this.locked && !this.retrying) this.loadAccounts();
      });
    } catch (error) {
      this.loadError = error.message;
    }
  },
  beforeUnmount() { this.cleanupNavigation?.(); this.cleanupPreferences?.(); },
  methods: {
    active(path) {
      return path === "/"
        ? this.$route.path === "/" || this.$route.path.startsWith("/options/")
        : this.$route.path === path;
    },
    async changeLocale() {
      await globalThis.SuperPreferences.locale.set(this.locale);
    },
    async loadAccounts() {
      try {
        await this.$store.dispatch(actions.LOAD_ACCOUNTS);
        this.profilesReady = true;
        this.loadError = "";
      } catch (error) {
        if (error.message === "SyncProfilesLocked") {
          this.profilesReady = false;
          this.$store.commit("SET_LOCKED", true);
          this.loadError = "";
          return;
        }
        this.loadError = error.message || String(error);
      }
    },
    async load() {
      if (this.retrying) return;
      this.retrying = true;
      try {
        await this.$store.dispatch(actions.LOAD_LOCKED);
        if (this.locked) {
          this.profilesReady = false;
          this.loadError = "";
        } else await this.loadAccounts();
      } catch (error) {
        this.loadError = error.message || String(error);
      } finally {
        this.initialized = true;
        this.retrying = false;
      }
    },
    async onUnlock() {
      this.unlocking = true;
      this.unlockError = "";
      try {
        await this.$store.dispatch(actions.UNLOCK, this.key);
        this.key = "";
        await this.loadAccounts();
      } catch (error) {
        this.unlockError = error.message;
        this.key = "";
      } finally {
        this.unlocking = false;
      }
    },
  },
};
</script>
