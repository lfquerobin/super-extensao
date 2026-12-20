import React, { useEffect, useRef, useState } from "react";
import { createAutoSave } from "../../../../../ui/autosave";
import browser from "webextension-polyfill";
import { UiButton, UiField, UiForm, UiInput, UiSurfaceButton } from "../../../ui";
import { Icon } from "../../../views/shared";
import { t } from "../../../locales/ui";
import { repository } from "./githubRepository";
import { sealToken, openToken } from "./repositoryVault";

type Metadata = { name: string; favorite: boolean; restricted: boolean };
type Item = Metadata & { repo: string; credential: boolean };
type Props = {
  recent: string[]; busy: boolean; active?: string;
  open(repo: string, token: string, resume?: string, temporary?: boolean, revision?: string): void;
  forget(repo: string): void;
  credential(repo: string, revision?: string): void;
};
const key = (repo: string) => "bm.github." + repo + ":repository";
const vault = (repo: string) => "githubVault:" + repo;
const area = browser.storage.local;
const locks = (navigator as Navigator & {locks?: { request(name: string, action: () => Promise<void>): Promise<void> }}).locks;
const itemKey = /^bm\.github\.([\w-]+\/[\w.-]+):repository$/;
const isRecord = (m: Metadata) => m && typeof m.name === "string" && typeof m.favorite === "boolean" && typeof m.restricted === "boolean";
// A delayed storage event for our own verified replacement must not close the
// reopened book. Other tabs' replacements and removals still invalidate it.
function tokenRevision(value?: {iv?: number[]}) {
  const iv = value?.iv;
  return Array.isArray(iv) ? iv.join(".") : undefined;
}
export function accessChanged(repo: string, changes: Record<string, {newValue?: unknown}>, revision?: string) {
  const record = changes[key(repo)];
  const changed = changes[vault(repo)];
  return (!!record && record.newValue === undefined) || (!!changed &&
    (!revision || tokenRevision(changed.newValue as {iv?: number[]}) !== revision));
}

export async function replaceCredential(repo: string, token: string, previous: string | undefined,
  signal: AbortSignal, onWrite: (revision: string) => void) {
  const sealed = await sealToken(repo,token);
  const write = async () => {
    const data = await area.get([key(repo),vault(repo)]);
    const record = data[key(repo)];
    if (signal.aborted || !isRecord(record) || tokenRevision(data[vault(repo)]) !== previous) throw Error();
    onWrite(tokenRevision(sealed)!);
    await area.set({[key(repo)]:{...record,restricted:true},[vault(repo)]:sealed});
  };
  if (locks) await locks.request(key(repo),write);
  else await write();
}
async function records(): Promise<Item[]> {
  const storage = area as typeof area & {getKeys?(): Promise<string[]>};
  const data = await area.get(storage.getKeys ? (await storage.getKeys()).filter(k => itemKey.test(k) || k.startsWith("githubVault:")) : null);
  const result: Item[] = [];
  for (const [k,m] of Object.entries(data)) {
    const repo = itemKey.exec(k)?.[1];
    if (repo && repository(repo) === repo && isRecord(m))
      result.push({ repo, name: m.name, favorite: m.favorite, restricted: m.restricted, credential: !!data[vault(repo)] });
  }
  return result.sort((a,b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
}
function Cover({repo}: {repo: string}) {
  const hue = Array.from(repo).reduce((n,c) => (n*31 + c.charCodeAt(0)) % 360, 0);
  return <span className="gh-cover" style={{"--hue": hue} as React.CSSProperties} aria-hidden="true">
    <svg viewBox="0 0 40 50"><circle cx="26" cy="15" r="8" fill="#fff2ca"/>
      <path d="M0 34 10 15 19 30 26 22 40 36V50H0Z" fill="#171730" opacity=".55"/>
      <path d="M0 26 16 36 25 32 31 35 40 28V50H0Z" fill="#12142b" opacity=".85"/>
      <path d="M20 35Q9 38 18 42T9 50H25Q30 46 22 42T20 35" fill="#fff" opacity=".18"/>
    </svg>
  </span>;
}
function lastRead(repo: string): {path: string; percent?: number; at: number} | undefined {
  try {
    const path = JSON.parse(localStorage.getItem("bm.github." + repo + ":last") || "null");
    if (typeof path !== "string" || !path) return;
    const info = JSON.parse(localStorage.getItem("bm.resume." + repo) || "null");
    return info?.path === path ? { path, at: info.at, percent: info.percent } : { path, at: 0 };
  } catch { return; }
}
function RepositoryEditor({repo, initial, close, credential}: {
  repo: string; initial: string; close(): void; credential: Props["credential"];
}) {
  const [name, setName] = useState(initial);
  const [failed, setFailed] = useState(false);
  const [writer] = useState(() => createAutoSave<string>({
    async write(value) {
      const update = async () => {
        const record = (await area.get([key(repo)]))[key(repo)];
        if (!isRecord(record)) throw Error();
        await area.set({[key(repo)]: {...record, name:value.trim() || repo.split("/")[1]}});
      };
      if (locks) await locks.request(key(repo),update);
      else await update();
    },
    onState: state => setFailed(!!state.error && !state.saving),
  }));
  const [readError, setReadError] = useState(false);
  async function leave(changeToken = false) {
    await writer.flush();
    if (writer.error) return;
    if (!changeToken) return close();
    try {
      const entry = (await area.get([vault(repo)]))[vault(repo)];
      credential(repo,tokenRevision(entry));
    } catch { setReadError(true); }
  }
  return <UiForm onSubmit={event => {event.preventDefault(); void leave();}}>
    <header><strong>{t("Edit repository")}</strong>
      <UiButton onClick={() => void leave()}>{t("Close")}</UiButton></header>
    <UiField>{t("Repository")}<UiInput readOnly value={repo} /></UiField>
    <UiField>{t("Display name")}<UiInput autoFocus value={name} maxLength={80} placeholder={t("Optional")}
      onChange={event => {const value = event.currentTarget.value; setName(value); void writer.set(value);}} /></UiField>
    {failed && <UiButton role="alert" onClick={() => void writer.retry()}>{t("Save failed. Retry")}</UiButton>}
    <UiButton onClick={() => void leave(true)}>{t("Update credential")}</UiButton>
    {readError && <p role="alert">{t("Could not unlock this credential. Edit the token to replace it.")}</p>}
  </UiForm>;
}

export default function RepositoryShelf({recent,busy,active,open,forget,credential}: Props) {
  const [items,setItems] = useState<Item[]>([]);
  const [editing,edit] = useState<string>();
  const [address,setAddress] = useState("");
  const [name,setName] = useState("");
  const token = useRef<HTMLInputElement>(null);
  const [query,search] = useState("");
  const [pinned,pin] = useState(false);
  const [menu,more] = useState("");
  const [confirm,ask] = useState("");
  const [error,fail] = useState("");
  const [pending,wait] = useState(false);
  const alive = useRef(true);
  const revision = useRef(0);
  const unlocking = useRef<string>();
  const locked = busy || pending;
  async function refresh() {
    const version = ++revision.current;
    const next = await records();
    if (alive.current && version === revision.current) setItems(next);
  }
  useEffect(() => {
    alive.current = true;
    const update = () => refresh().catch(() => fail(t("Could not load saved repositories.")));
    const listener = (changes: Record<string,{newValue?: unknown}>, location: string) => {
      if (location !== "local") return;
      if (unlocking.current && accessChanged(unlocking.current, changes)) unlocking.current = undefined;
      if (Object.keys(changes).some(k => itemKey.test(k) || k.startsWith("githubVault:"))) void update();
    };
    browser.storage.onChanged.addListener(listener);
    void update();
    return () => { alive.current = false; browser.storage.onChanged.removeListener(listener); };
  }, []);
  function start(item?: Item) {
    edit(item?.repo || ""); setName(item?.name || ""); setAddress(item?.repo || "");
    fail(""); more(""); ask("");
  }
  async function perform(task: () => Promise<void>, message: string) {
    if (locked) return;
    wait(true); fail("");
    try { await task(); }
    catch { fail(message); }
    finally { wait(false); }
  }
  function save() {
    const repo = repository(address);
    if (!repo) return fail(t("Enter owner/repository or a GitHub URL."));
    const value = token.current!.value.trim();
    void perform(async () => {
      const write = async () => {
        const data = await area.get([key(repo),vault(repo)]);
        const old = data[key(repo)];
        if (old) { fail(t("Already saved. Edit the existing repository.")); return; }
        const metadata: Metadata = {name:name.trim() || repo.split("/")[1],favorite:false,
          restricted:!!value || !!data[vault(repo)]};
        const patch: Record<string,unknown> = {[key(repo)]:metadata};
        if (value) patch[vault(repo)] = await sealToken(repo,value);
        await area.set(patch);
        if (value) forget(repo);
        await refresh();
        edit(undefined); search(""); pin(false);
      };
      if (locks) await locks.request(key(repo), write);
      else await write();
    },t("Could not save. Check the fields and try again."));
  }
  function enter(item: Item, resume?: string) {
    if (item.restricted && !item.credential) { credential(item.repo); return; }
    void perform(async () => {
      unlocking.current = item.repo;
      try {
        const data = await area.get([key(item.repo), vault(item.repo)]);
        const metadata = data[key(item.repo)], sealed = data[vault(item.repo)];
        if (!isRecord(metadata) || ((item.credential || metadata.restricted) && !sealed)) throw Error();
        const secret = sealed ? await openToken(item.repo,sealed) : "";
        if (alive.current && unlocking.current === item.repo) open(item.repo,secret,resume,false,tokenRevision(sealed));
      } finally { unlocking.current = undefined; }
    },t("Could not unlock this credential. Edit the token to replace it."));
  }
  function action(item: Item, kind: string) {
    const repo = item.repo;
    void perform(async () => {
      const write = async () => {
        if (kind === "star") {
          const old = (await area.get([key(repo)]))[key(repo)];
          if (!old) throw Error();
          await area.set({[key(repo)]:{...old,favorite:!old.favorite}});
        } else {
          await area.remove(kind === "remove" ? [key(repo),vault(repo)] : vault(repo));
          forget(repo);
        }
        await refresh(); more(""); ask("");
      };
      if (locks) await locks.request(key(repo),write);
      else await write();
    },t("Could not save. Check the fields and try again."));
  }
  const matches = (s: string) => s.toLowerCase().includes(query.trim().toLowerCase());
  const visible = items.filter(i => (!pinned || i.favorite) && matches(i.name+" "+i.repo));
  const history = recent.filter(repo => !pinned && matches(repo) && !items.some(i => i.repo === repo));
  const resume = items.map(item => ({item,last:lastRead(item.repo)})).filter(r => r.last)
    .sort((a,b) => b.last!.at-a.last!.at)[0];
  return <div className="gh-picker">
    {editing ? <RepositoryEditor key={editing} repo={editing} initial={name} close={() => edit(undefined)} credential={credential} /> : editing === "" ? <UiForm onSubmit={e => { e.preventDefault(); save(); }}>
      <header><strong>{t("Add repository")}</strong>
        <UiButton disabled={pending} onClick={() => {edit(undefined);fail("");}}>{t("Cancel")}</UiButton></header>
      <UiField>{t("Repository")}<UiInput autoFocus required value={address} placeholder="owner/repository"
        onChange={e=>setAddress(e.target.value)} /></UiField>
      <UiField>{t("Display name")}<UiInput value={name} maxLength={80} placeholder={t("Optional")} onChange={e=>setName(e.target.value)} /></UiField>
      <UiField>{t("Read-only token for private repositories")}<UiInput ref={token} type="password" autoComplete="off" maxLength={4096}
        placeholder={t("Optional")} /></UiField>
      <small><Icon name="lock" size={13}/> {t("Use Contents: read-only. Encrypted sync can include repository names and credentials.")}</small>
      <div className="gh-buttons">
        <UiButton disabled={locked} className="ui-button-secondary" onClick={()=>{
          const repo=repository(address);
          if (repo) open(repo,token.current!.value.trim(),undefined,true);
          else fail(t("Enter owner/repository or a GitHub URL."));
        }}>{t("Open once")}</UiButton>
        <UiButton type="submit" disabled={locked} className="ui-button-primary">{t("Add")}</UiButton>
      </div>
    </UiForm> : <>
      <div className="gh-tools">
        <div><Icon name="search" size={16}/><UiInput type="search" value={query} aria-label={t("Search repositories")}
          placeholder={t("Search repositories")} onChange={e=>search(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter" && visible[0]) enter(visible[0]);}}/></div>
        <UiButton className="ui-button-primary gh-add" onClick={()=>start()} disabled={locked} aria-label={t("Add repository")}><Icon name="plus" size={17}/>{t("Add")}</UiButton>
      </div>
      {!query && !active && resume?.last && <UiSurfaceButton className="gh-resume" disabled={locked} onClick={()=>enter(resume.item,resume.last!.path)}>
        <span>{t("Resume reading")}</span><b>{resume.item.name}</b><small>{resume.last.path}</small>
        <Icon name="arrow-right" size={17}/>
        {resume.last.percent !== undefined && <progress max={100} value={resume.last.percent}/>}
      </UiSurfaceButton>}
      <header className="gh-heading"><strong>{t("My library")} · {items.length}</strong>
        <UiButton aria-pressed={pinned} onClick={()=>pin(!pinned)}>{pinned?t("All"):t("Favorites")}</UiButton></header>
      {!visible.length && <small>{items.length ? t("No matching repositories.") : t("Add a repository to keep it here.")}</small>}
      {visible.map(item=><div className="gh-row" key={item.repo}>
        <div><UiSurfaceButton className="gh-open" disabled={locked} title={item.repo} onClick={()=>enter(item)}>
          <Cover repo={item.repo}/><span><b>{item.name}</b><small>{item.repo}</small>
            <small className="gh-access"><Icon name={item.credential?"lock":item.restricted?"key":"globe"} size={11}/>
              {item.credential?t("With credential"):item.restricted?t("Token required"):t("No token")}</small></span>
        </UiSurfaceButton>
        <UiButton disabled={locked} className="gh-star" aria-label={t("Favorites")+" · "+item.name} aria-pressed={item.favorite}
          onClick={()=>action(item,"star")}><Icon name="star" size={15}/></UiButton>
        <UiButton disabled={locked} aria-label={t("More options")+" · "+item.name} aria-expanded={menu===item.repo}
          onClick={()=>{more(menu===item.repo?"":item.repo);ask("");}}><Icon name="more-horizontal" size={17}/></UiButton></div>
        {menu===item.repo && <div className="gh-menu">{confirm ? <>
          <small>{confirm==="remove"?t("Remove from this library? GitHub files are kept."):t("Forget the token on this device?")}</small>
          <UiButton onClick={()=>ask("")}>{t("Cancel")}</UiButton>
          <UiButton disabled={locked} onClick={()=>action(item,confirm)}>{t("Confirm")}</UiButton>
        </> : <>
          <UiButton onClick={()=>start(item)}>{t("Edit")}</UiButton>
          {item.credential && <UiButton onClick={()=>ask("forget")}>{t("Forget credential")}</UiButton>}
          <UiButton onClick={()=>ask("remove")}>{t("Remove")}</UiButton>
        </>}</div>}
      </div>)}
      {!!history.length && <details><summary>{t("Recent public repositories")}</summary>
        {history.map(repo=><UiSurfaceButton key={repo} onClick={()=>open(repo,"",undefined,true)}>{repo}</UiSurfaceButton>)}</details>}
    </>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
