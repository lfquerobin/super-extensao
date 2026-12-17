import { UiButton, UiForm, UiField, UiInput, UiStack, UiNote, UiActions, UiAsyncState } from "../../../ui";
import React from "react";
import { t } from "../../../locales/ui";
import { Provider, ProviderError, storedKey, saveProviderKey, watchProviderKeys, errorMessage } from "./provider";
export function useProviderRevision(): number {
  const [revision, setRevision] = React.useState(0);
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const stop = watchProviderKeys(() => {
      clearTimeout(timer);
      timer = setTimeout(() => setRevision(value => value + 1), 300);
    });
    return () => {clearTimeout(timer); stop();};
  }, []);
  return revision;
}
export function ProviderAccess({ provider }: { provider: Provider }) {
  const [failed, setFailed] = React.useState(false), [loadFailed, setLoadFailed] = React.useState(false), [reload, setReload] = React.useState(0);
  const [key, setKey] = React.useState(""), [status, setStatus] = React.useState(""), [loading, setLoading] = React.useState(true), [saving, setSaving] = React.useState(false);
  const generation = React.useRef(0), revision = React.useRef(0);
  React.useEffect(() => {
    const current = ++generation.current;
    setLoading(true); setLoadFailed(false); setSaving(false); setFailed(false); setStatus("");
    storedKey(provider).then(value => {
      if (generation.current === current) {setKey(value); setLoading(false);}
    }).catch(error => {
      if (generation.current === current) {setLoadFailed(true); setFailed(true); setStatus(errorMessage(error)); setLoading(false);}
    });
    return () => { generation.current++; };
  }, [provider, reload]);
  const save = async (value: string) => {
    const current = generation.current, change = ++revision.current;
    setSaving(true); setFailed(false); setStatus(t("Saving…"));
    try {
      await saveProviderKey(provider, value);
      if (generation.current === current && revision.current === change) {setSaving(false); setStatus(t("Saved. The background will retry automatically."));}
    } catch (error) {
      if (generation.current === current && revision.current === change) {setSaving(false); setFailed(true); setStatus(errorMessage(error));}
    }
  };
  return <UiStack className="provider-access">
    <UiField>{provider === "unsplash" ? t("Unsplash Access Key") : t("GIPHY API key")}
      <UiInput type="password" autoComplete="off" value={key} disabled={loading || loadFailed} onChange={event => {
        const value = event.target.value; setKey(value); void save(value);
      }} />
    </UiField>
    <UiNote className="info">{t("Saved only on this device; not included in exported settings.")}</UiNote>
    <UiActions>
      <a href={provider === "unsplash" ? "https://unsplash.com/documentation" : "https://developers.giphy.com/docs/api/"} target="_blank" rel="noopener noreferrer">{t("How to get an API key")}</a>
    </UiActions>
    <UiAsyncState kind={saving ? "loading" : status ? failed ? "error" : "success" : ""} text={status}
      retry={failed ? t("Try again") : undefined} onRetry={() => loadFailed ? setReload(value => value + 1) : void save(key)} />
  </UiStack>;
}
// A verified request already returned the requested background. Consume it once
// on the storage refresh instead of charging another request against the quota.
export function useProviderRequest<T>(provider: Provider, load: (key?: string) => Promise<T>, retry: () => void) {
  const verified = React.useRef<{ value: T; key: string }>();
  const request = async () => {
    const cached = verified.current;
    verified.current = undefined;
    if (cached && cached.key === await storedKey(provider)) return cached.value;
    return load();
  };
  const verify = async (key: string, signal: AbortSignal) => {
    const previous = await storedKey(provider);
    if (signal.aborted) return;
    const value = await load(key);
    if (signal.aborted) return;
    await saveProviderKey(provider, key, { previous, signal });
    if (signal.aborted) return;
    verified.current = { value, key };
    if (key === previous) retry(); // No storage event for unchanged values.
  };
  return {request, verify};
}

type Verify = (key: string, signal: AbortSignal) => Promise<void>;
function ReplaceKey({ provider, verify, cancel }: { provider: Provider; verify: Verify; cancel(): void }) {
  const [busy, setBusy] = React.useState(false), [failure, fail] = React.useState("");
  const operation = React.useRef<AbortController>();
  React.useEffect(() => () => operation.current?.abort(), []);
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = event.currentTarget.querySelector("input")!;
    const key = input.value.trim();
    if (!key || operation.current) return;
    const controller = operation.current = new AbortController();
    setBusy(true); fail("");
    try {
      await verify(key, controller.signal);
      if (!controller.signal.aborted) cancel();
    } catch (error) {
      if (controller.signal.aborted) return;
      operation.current = undefined; setBusy(false); fail(errorMessage(error));
    }
  };
  return <UiForm onSubmit={submit} onKeyDown={event => {if (event.key === "Escape" && !busy) cancel();}}>
    <UiField>{provider === "unsplash" ? t("Unsplash Access Key") : t("GIPHY API key")}
      <UiInput autoFocus type="password" required pattern=".*\S.*" maxLength={4096} autoComplete="off" disabled={busy}/>
    </UiField>
    <UiNote>{t("The key will be stored on this device once access is confirmed.")}</UiNote>
    {failure && <UiAsyncState kind="error" text={failure}/>}
    <UiActions>
      <UiButton type="submit" className="ui-button-primary" disabled={busy} aria-busy={busy}>
        {busy ? t("Checking access…") : t("Verify and continue")}
      </UiButton>
      <UiButton disabled={busy} onClick={cancel}>{t("Cancel")}</UiButton>
    </UiActions>
  </UiForm>;
}

export function ProviderStatus({ provider, error, retry, verify }: {
  provider: Provider; error: unknown; retry(): void; verify: Verify;
}) {
  const [editing, edit] = React.useState(false);
  React.useEffect(() => { if (!error) edit(false); }, [error]);
  if (!error) return null;
  const access = error instanceof ProviderError &&
    (error.code === "key" || (error.code === "http" && (error.status === 401 || error.status === 403)));
  return <div className="background-provider-status">
    {access && editing ? <ReplaceKey provider={provider} verify={verify} cancel={() => edit(false)}/>
      : <UiAsyncState kind="error" text={errorMessage(error)} retry={access ? t("Update credential") : t("Try again")}
        onRetry={access ? () => edit(true) : retry}/>}
    {access && !editing && error.status === 403 && <UiButton onClick={retry}>{t("Try again")}</UiButton>}
  </div>;
}
