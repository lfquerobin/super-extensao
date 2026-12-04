/** Disable speculative DNS/preconnect while the browser proxy is armed. */
export function predictionIsProtected(details: { value?: unknown; levelOfControl?: string }): boolean {
  return details.value === false &&
    (details.levelOfControl === "controlled_by_this_extension" ||
      details.levelOfControl === "controlled_by_other_extensions" ||
      details.levelOfControl === "not_controllable");
}
export function chromiumPrediction(api: typeof chrome) {
  const setting = () => api.privacy?.network?.networkPredictionEnabled;
  function call<T>(run: (done: (value: T) => void) => void): Promise<T> {
    return new Promise((resolve, reject) => {
      try {
        run((value) => {
          if (api.runtime.lastError)
            reject(new Error("VpnNetworkPredictionFailed"));
          else resolve(value);
        });
      } catch {
        reject(new Error("VpnNetworkPredictionFailed"));
      }
    });
  }
  const read = () => call<chrome.types.ChromeSettingGetResult<boolean>>(
    (done) => setting()!.get({ incognito: false }, done),
  );
  return {
    async isProtected(): Promise<boolean> {
      return !!setting() && predictionIsProtected(await read());
    },
    async protect(): Promise<void> {
      if (!setting()) throw new Error("VpnNetworkPredictionFailed");
      const before = await read();
      // Another extension or browser policy can already enforce OFF. Check the
      // effective value rather than demanding ownership; onChange still blocks
      // the connection if that protection is removed.
      if (predictionIsProtected(before)) return;
      if (
        ![
          "controllable_by_this_extension",
          "controlled_by_this_extension",
        ].includes(before.levelOfControl)
      )
        throw new Error("VpnNetworkPredictionFailed");
      await call<void>((done) =>
        setting()!.set({ value: false, scope: "regular" }, done),
      );
      const after = await call<chrome.types.ChromeSettingGetResult<boolean>>(
        (done) => setting()!.get({ incognito: false }, done),
      );
      if (!predictionIsProtected(after))
        throw new Error("VpnNetworkPredictionFailed");
    },
    async restore(): Promise<void> {
      if (!setting()) return;
      const current = await call<chrome.types.ChromeSettingGetResult<boolean>>(
        (done) => setting()!.get({ incognito: false }, done),
      );
      if (current.levelOfControl === "not_controllable") return;
      await call<void>((done) => setting()!.clear({ scope: "regular" }, done));
    },
  };
}
