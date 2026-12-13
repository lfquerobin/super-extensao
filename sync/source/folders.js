import browser from "./bridge";
import {i18n} from "./catalog.cjs";
export function isVivaldi(){return !!globalThis.vivaldi || /Vivaldi\//.test(navigator.userAgent);}
export const PathHelper={pathToArray:value=>String(value).split("/").filter(Boolean)};
export default {
  async getPathFromLocalId(id) {
    if (id==="tabs") return i18n.getMessage("LabelSyncTabs");
    const path=[],seen=new Set();
    try {
      while (id && id!=="0" && !seen.has(id)) {
        seen.add(id);
        const [node]=await browser.bookmarks.get(String(id));
        path.unshift(encodeURIComponent(node.title));
        id=node.parentId;
      }
    } catch { return ""; }
    return path.length?"/"+path.join("/"):i18n.getMessage("LabelRootfolder");
  },
};
