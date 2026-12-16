/* Super Extensão: inject compatibility components into the own editor. */
import React from "react";
import Editor from "../../../editor/Editor";
import { confirmAction } from "../../../../ui/confirmation";
import { UiContext } from "../../contexts/ui";
import { db, cache } from "../../db/state";
import { catalog } from "../../plugins";
import { BookmarkMapSetting } from "../../plugins/widgets/bookmarkMap/BookmarkMap";
import { t } from "../../locales/ui";
import * as ui from "../../ui";
import Logo from "../shared/Logo";
import Crashed from "../shared/Crashed";
import TimeZoneInput from "../shared/timeZone/TimeZoneInput";
import { Icon, IconButton } from "../shared";
const confirm = (message: string) => confirmAction(document, message);
export default function SettingsAdapter() {
  const { settings, toggleSettings, pushLoader, popLoader } = React.useContext(UiContext);
  // Only keep the editor mounted while its native dialog is entering or leaving.
  const [retained, retain] = React.useState(false);
  React.useLayoutEffect(() => { if (settings) retain(true); }, [settings]);
  if (!settings && !retained) return null;
  return (
    <Editor
      dialog={{ active: settings, onExited: () => retain(false) }}
      db={db}
      cache={cache}
      catalog={catalog}
      t={t}
      ui={ui}
      toggleSettings={toggleSettings}
      pushLoader={pushLoader}
      popLoader={popLoader}
      confirm={confirm}
      Logo={Logo}
      extraSystemSettings={<BookmarkMapSetting />}
      TimeZoneInput={TimeZoneInput}
      Failure={Crashed}
      Icon={Icon}
      IconButton={IconButton}
    />
  );
}
