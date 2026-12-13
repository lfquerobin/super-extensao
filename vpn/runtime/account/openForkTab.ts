import { requestFork } from "./fork/requestFork";
import { baseDomainURL } from "../config";
import { getTabs } from "../tools/getTabs";
import { openTab } from "../tools/openTab";
import { isSuspended, suspend } from "../tools/exponentialBackoff";
import { getGlobalBrowser } from "../tools/getGlobalBrowser";
import type { LoginOptions } from "../../engine/login";

export async function openForkTab(options: Omit<LoginOptions,"host"> = {}) {
  const key = "openForkTab";
  if (await isSuspended(key)) throw new Error("Fork in progress");
  suspend(key,500);
  const url = await requestFork({...options, host:baseDomainURL});
  const {id} = await openTab(url, "fork");
  if (id === undefined) return;
  const {onRemoved} = getTabs();
  function resume(closed:number) {
    if (closed !== id) return;
    onRemoved.removeListener(resume);
    void getGlobalBrowser().action?.openPopup?.()?.catch(() => undefined);
  }
  onRemoved.addListener(resume);
}
