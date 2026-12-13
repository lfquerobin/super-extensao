/* SPDX-License-Identifier: GPL-3.0-only */
import React from "react";
import { UiButton } from "../../../ui";

type Action = React.ComponentProps<typeof UiButton> & { primary?: boolean };
export default function IconButton({ primary, className, ...action }: Action) {
  const classes = ["ui-button-icon", "button--icon", primary && "button--primary", className].filter(Boolean);
  return <UiButton aria-label={action.title} {...action} className={classes.join(" ")} />;
}
