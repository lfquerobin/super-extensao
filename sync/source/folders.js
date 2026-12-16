import browser from "./bridge";
import {i18n} from "./catalog.cjs";
export function isVivaldi(){return !!globalThis.vivaldi || /Vivaldi\//.test(navigator.userAgent);}
// Only separators between folder names are literal slashes. Decode the leaf
// independently so a slash in its actual title never splits it in two.
export function folderTitle(path, translate) {
  if (!path) return translate("LabelRootfolder");
  const leaf = path.slice(path.lastIndexOf("/") + 1);
  if (!leaf) return translate("LabelUntitledfolder");
  try { return decodeURIComponent(leaf); }
  catch { return leaf; }
}
export default {
  async getPathFromLocalId(id) {
    if (id==="settings") return i18n.getMessage("LabelSyncSettings");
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
