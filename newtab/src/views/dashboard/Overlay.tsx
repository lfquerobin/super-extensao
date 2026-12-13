/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { useIntl } from "react-intl";
import { db } from "../../db/state";
import { toggleFocus } from "../../db/action";
import { useValue } from "../../lib/db/react";
import { UiContext } from "../../contexts/ui";
import { ErrorContext } from "../../contexts/error";
import { useFullscreen, useKeyPress } from "../../hooks";
import { UiActions, UiButton } from "../../ui";
import { Icon } from "../shared";
import "./Overlay.sass";

export default function Controls() {
  const { formatMessage } = useIntl();
  const { pending, toggleSettings, toggleErrors } = React.useContext(UiContext);
  const { errors } = React.useContext(ErrorContext);
  const focused = useValue(db, "focus");
  const [full, toggle] = useFullscreen();
  useKeyPress(toggle, ["f"]);
  useKeyPress(toggleSettings, ["s"]);
  useKeyPress(toggleFocus, ["w"]);
  const label = (id: string) => formatMessage({ id: "dashboard." + id + "Hint" });
  function button(id: string, icon: string, activate: () => void, shortcut?: string, pressed?: boolean) {
    const name = label(id);
    return <UiButton onClick={activate} aria-label={name} aria-pressed={pressed}
      className={id === "error" ? "ui-button-danger" : undefined}
      title={shortcut ? name + " (" + shortcut + ")" : name}>
      <span aria-hidden="true"><Icon name={icon} /></span>
    </UiButton>;
  }
  return <UiActions role="group" className="Overlay" aria-label={label("settings")}>
    {button("settings", "settings", toggleSettings, "S")}
    {!!errors.length && button("error", "alert-triangle", toggleErrors)}
    {pending > 0 && <span role="status" className="overlay-loading" aria-label={label("loading")} title={label("loading")}>
      <Icon name="zap" />
    </span>}
    {button("focus", focused ? "eye-off" : "eye", toggleFocus, "W", !focused)}
    {toggle && button("fullscreen", full ? "minimize-2" : "maximize-2", toggle, "F", full)}
  </UiActions>;
}
