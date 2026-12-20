import { VpnIOError } from "../engine/io";
import { validateGuard } from "../engine/guard-plan.cjs";
/* SPDX-License-Identifier: GPL-3.0-only */
// Compatibility boundary with the existing Proton engine. No credentials are
// exposed to the view; sign-in remains on the official Proton account page.
import { openForkTab } from "@vpn-engine/account/openForkTab";
import { sendMessageToBackground as request } from "@vpn-engine/tools/sendMessageToBackground";
import { getDisplayLogicals, isLogicalUp } from "@vpn-engine/vpn/getLogicals";
import { getUserContext } from "@vpn-engine/account/user/getUserContext";
import { getUserMaxTier } from "@vpn-engine/account/user/getUserMaxTier";
import {
  requireBestLogical,
  requireRandomLogical,
} from "@vpn-engine/vpn/getLogical";
import { pickServerInLogical } from "@vpn-engine/vpn/pickServerInLogical";
import { isServerUp } from "@vpn-engine/vpn/isServerUp";
import { assertServerAccess } from "@vpn-engine/vpn/assertServerAccess";
import { getSecureCorePredicate } from "@vpn-engine/vpn/getSecureCorePredicate";
import { getSplitTunnelingConfig } from "@vpn-engine/vpn/getSplitTunnelingConfig";
import { loadAllFeatures } from "@vpn-engine/vpn/features/loadAllFeatures";
import {
  getLastChoices,
  setLastChoice,
  forgetLastChoices,
  getLogicalsFilteredByChoice,
} from "@vpn-engine/vpn/lastChoice";
import { preventLeak } from "@vpn-engine/webrtc/preventLeak";
import { storage } from "@vpn-engine/tools/storage";
import { getRuntime } from "@vpn-engine/tools/getRuntime";
import { updateLastActivityTime } from "@vpn-engine/tools/activity";
import type { Choice } from "@vpn-engine/vpn/lastChoice";
import type { Logical } from "@vpn-engine/vpn/Logical";
import type { User } from "@vpn-engine/account/user/User";
import type { AllFeatures } from "@vpn-engine/vpn/features/AllFeatures";
import type { StoredWebsiteFilterList } from "@vpn-engine/vpn/WebsiteFilter";

type ToggleName =
  | "secureCore"
  | "reconnectFastest"
  | "autoConnect"
  | "notification"
  | "preventWebrtcLeak"
  | "recents";
export function createEngine(initialConnection?: () => Promise<any>) {
  let user: User | undefined;
  let features: AllFeatures;
  let context: Awaited<ReturnType<typeof getUserContext>> | undefined;
  let logicals: Logical[] = [];
  let reconnectFastest = false;
  let connected = false;
  let connectionRevision = 0;
  let sessionRevision = 0;
  let latestConnection: any;
  const runtime = getRuntime();
  const checkAccess = () => {
    if (!user) throw new Error("No Proton session");
  };
  const summary = (logical: Logical) => ({
    id: String(logical.ID),
    name: logical.Name,
    country: logical.ExitCountry,
    city: logical.Translations?.City || logical.City || "",
    tier: logical.Tier,
    load: logical.Load,
    secureCore: Boolean(logical.Features & 1),
    available:
      Boolean(context && isLogicalUp(logical, context.country, context.location)) &&
      Boolean(logical.Servers?.some(isServerUp)),
    allowed: logical.Tier <= getUserMaxTier(user),
  });
  const featureSummary = () =>
    ({
      reconnectFastest: {enabled: reconnectFastest, available: true, controllable: Boolean(user)},
      ...Object.fromEntries(
        (
          [
            "secureCore",
            "autoConnect",
            "notification",
            "preventWebrtcLeak",
            "recents",
          ] as Exclude<ToggleName, "reconnectFastest">[]
        ).map((key) => {
          const item = features[key];
          return [
            key,
            {
              enabled: key === "preventWebrtcLeak" || item.config.value,
              available: item.feature.isAvailable(),
              controllable:
                Boolean(user) &&
                key !== "preventWebrtcLeak" &&
                item.feature.isControllable() &&
                (key !== "secureCore" || getUserMaxTier(user) > 0),
              message: item.feature.getControlMessage(),
            },
          ];
        }),
      ),
    });
  return {
    async readConnection() {
      const revision = connectionRevision;
      const initial = initialConnection;
      initialConnection = undefined;
      const snapshot =
        (initial && (await initial())) ||
        (await request<any>("connectionState"));
      if (revision !== connectionRevision && latestConnection)
        return latestConnection;
      if (
        !snapshot ||
        typeof snapshot.signedIn !== "boolean" ||
        !["connected", "connecting", "blocked", "disconnected", "logged-out"].includes(
          snapshot.state?.state,
        )
      )
        throw new Error("The VPN background did not answer the request.");
      connected = snapshot.state.state === "connected";
      latestConnection = snapshot;
      return snapshot;
    },
    async load(onProgress?: (snapshot: any) => void, refreshServers = false) {
      const revision = sessionRevision;
      const current = () => {
        if (revision !== sessionRevision)
          throw new VpnIOError("VpnOperationCancelled");
      };
      const connection = await this.readConnection();
      current();
      if (!connection.signedIn) {
        user = undefined;
        context = undefined;
        logicals = [];
        connected = false;
        return { signedIn: false, state: connection.state };
      }
      onProgress?.({...connection, featuresReady: false});
      const accountRequest = request<User>("user");
      void accountRequest.catch(() => {}); // The local controls can render first even if the account request fails.
      const [loadedFeatures, recents, reconnectPreference] = await Promise.all([
        loadAllFeatures(),
        getLastChoices(),
        storage.getItem<{value: boolean}>("reconnect-fastest"),
      ]);
      reconnectFastest = reconnectPreference?.value === true;
      current();
      features = loadedFeatures;
      const local = {
        signedIn: true,
        features: featureSummary(),
        split: features.splitTunneling.config,
        splitControllable: false,
        featuresReady: false,
        state: connection.state,
        recents,
      };
      onProgress?.(local);
      const loadedUser = await accountRequest;
      current();
      const previous = user?.VPN;
      user = loadedUser;
      if (!user?.VPN) throw new Error("Unable to load Proton account");
      const tier = getUserMaxTier(user);
      const ready = {
        ...local,
        featuresReady: true,
        account: {
          name: user.VPN.Name,
          plan: user.VPN.PlanTitle || user.VPN.PlanName,
          tier,
        },
        features: featureSummary(),
        splitControllable:
          features.splitTunneling.feature.isControllable() &&
          features.splitTunneling.feature.isAvailable(),
      };
      const accessChanged = previous && (
        previous.Name !== user.VPN.Name || previous.MaxTier !== user.VPN.MaxTier ||
        JSON.stringify(previous.Groups ?? []) !== JSON.stringify(user.VPN.Groups ?? [])
      );
      if (accessChanged) {
        context = undefined;
        logicals = [];
      }
      onProgress?.(accessChanged ? { ...ready, servers: undefined } : ready);
      const [loadedContext, catalog] = await Promise.all([
        getUserContext(tier),
        getDisplayLogicals(refreshServers, () => {
          current();
          if (refreshServers) onProgress?.({ ...ready, servers: undefined });
        }),
      ]);
      current();
      context = loadedContext;
      logicals = catalog.value;
      let servers = logicals.map(summary);
      if (catalog.refresh) {
        onProgress?.({ ...ready, servers });
        const updated = await catalog.refresh();
        current();
        if (updated !== catalog.value) {
          logicals = updated;
          servers = updated.map(summary);
        } else if (logicals !== catalog.value) {
          servers = logicals.map(summary);
        }
      }
      return { ...ready, servers, features: featureSummary(), split: features.splitTunneling.config };
    },
    async signIn() {
      if (!(await browser.permissions.request({ permissions: ["proxy"] })))
        throw new Error("VPN permission was not granted.");
      await request("proxy");
      await openForkTab();
    },
    async connect(
      id?: string,
      pick: "fastest" | "random" = "fastest",
      choice?: Choice,
    ) {
      checkAccess();
      if (!context) throw new Error("VpnCatalogChanged");
      const candidates = (
        choice ? getLogicalsFilteredByChoice(logicals, choice) : logicals
      ).filter(
        getSecureCorePredicate(
          getUserMaxTier(user),
          features.secureCore.config,
        ),
      );
      const manualId =
        id ||
        (choice?.logicalId !== undefined && !choice.pick
          ? String(choice.logicalId)
          : undefined);
      const logical = manualId
        ? logicals.find((item) => String(item.ID) === manualId)
        : pick === "random"
          ? requireRandomLogical(candidates, context)
          : requireBestLogical(candidates, context);
      if (!logical) throw new Error("Server is no longer available.");
      assertServerAccess(user, logical);
      if (!isLogicalUp(logical, context.country, context.location))
        throw new Error("Server is under maintenance.");
      const server = pickServerInLogical(logical);
      if (!server || !isServerUp(server))
        throw new Error("No available server.");
      await updateLastActivityTime();
      await request("connect", {
        logical,
        server,
        splitTunneling: getSplitTunnelingConfig(
          getUserMaxTier(user),
          features.splitTunneling.config,
        ),
      });
      await setLastChoice({
        connected: true,
        logicalId: logical.ID,
        exitCountry: logical.ExitCountry,
        requiredFeatures: logical.Features & 1,
        excludedFeatures: logical.Features & 1 ? 0 : 1,
        tier: logical.Tier,
        ...(!manualId ? { pick } : {}),
      });
    },
    async connectRecent(choice: Choice) {
      return this.connect(
        undefined,
        choice.pick === "random" ? "random" : "fastest",
        choice,
      );
    },
    async disconnect() {
      connectionRevision++;
      await request("disconnect");
    },
    async signOut() {
      connectionRevision++;
      sessionRevision++;
      user = undefined;
      context = undefined;
      logicals = [];
      await request("signOut");
      user = undefined;
      connected = false;
    },
    async retryConnection(mode?: "fastest") {
      await request("retryProtection", mode);
    },
    async checkConnection(time: number) {
      await request("connecting", { connectionAttemptTime: time });
    },
    async setToggle(name: ToggleName, value: boolean) {
      checkAccess();
      if (name === "reconnectFastest") {
        await storage.setItem("reconnect-fastest", {value});
        reconnectFastest = value;
        return featureSummary();
      }
      const item = features[name];
      if (name === "preventWebrtcLeak") {
        if (!value || !item?.feature.isAvailable()) throw new Error("VpnWebRTCRequired");
        if (connected) await preventLeak(true);
        return featureSummary();
      }
      if (
        !item?.feature.isAvailable() ||
        !item.feature.isControllable() ||
        (name === "secureCore" && getUserMaxTier(user) === 0)
      )
        throw new Error("This option cannot be changed.");
      await item.feature.getCacheItem().set({ value });
      item.config = { value };
      if (name === "recents" && !value) await forgetLastChoices();
      return featureSummary();
    },
    async saveSplit(config: StoredWebsiteFilterList) {
      checkAccess();
      const item = features.splitTunneling;
      if (!item.feature.isAvailable() || !item.feature.isControllable())
        throw new Error("This option cannot be changed.");
      await validateGuard(config, globalThis.chrome?.declarativeNetRequest);
      // Apply active connection rules before reporting the form as saved.
      await item.feature.getCacheItem().set(config);
      await request(
          "bypassList",
          getSplitTunnelingConfig(getUserMaxTier(user), config),
        );
      item.config = config;
    },
    async readView() {
      return (
        (await storage.getItem<any>("interface-view")) ||
        (await storage.getItem<any>("view-state"))
      );
    },
    async saveView(value: { page: string; scrollTop: number }) {
      await storage.setItem("interface-view", value);
    },
    subscribe(listener: (type: string, data: any) => void) {
      const handler = (message: any, sender: any) => {
        if (
          message?.channel !== "super-vpn" ||
          message.respondTo !== "none" ||
          (sender?.id && sender.id !== runtime.id)
        )
          return;
        if (
          message.type === "changeState" &&
          ["connected", "connecting", "blocked", "disconnected", "logged-out"].includes(
            message.data?.state,
          )
        ) {
          connectionRevision++;
          connected = message.data.state === "connected";
          if (message.data.state === "logged-out") {
            sessionRevision++;
            user = undefined;
            context = undefined;
            logicals = [];
          }
          latestConnection = {
            signedIn: message.data.state !== "logged-out",
            state: message.data,
          };
        }
        if (
          message.type === "logicalUpdate" &&
          Array.isArray(message.data) &&
          user && context
        ) {
          logicals = message.data;
          listener("servers", logicals.map(summary));
          return;
        }
        listener(message.type, message.data);
      };
      runtime.onMessage.addListener(handler);
      return () => runtime.onMessage.removeListener(handler);
    },
  };
}
