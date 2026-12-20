import { UiSurfaceButton } from "../../../ui";
import React, { useState } from "react";
import { Icon } from "../../../views/shared";
import { t } from "../../../locales/ui";
import { useKeyPress } from "../../../hooks";
import { Props, defaults, destination } from "./types";
import "./Links.sass";

export default function Links({ data }: Props) {
  const { links, visible, columns, linkOpenStyle } = { ...defaults, ...data };
  const [expanded, expand] = useState(false);
  useKeyPress((event) => {
    const target = destination(links[Number(event.key) - 1]?.url);
    if (!target || event.repeat || event.target instanceof HTMLSelectElement) return;
    event.preventDefault();
    if (linkOpenStyle) window.open(target.href, "_blank", "noopener,noreferrer");
    else location.assign(target.href);
  }, Array.from("123456789"));
  if (!visible && !expanded)
    return (
      <UiSurfaceButton className="LinksToggle" title={t("Expand shortcuts")} onClick={() => expand(true)}>
        <Icon name="link-2" />
      </UiSurfaceButton>
    );
  const count = Number.isSafeInteger(columns) && columns > 0 ? Math.min(columns, links.length || 1) : 1;
  return (
    <div
      className="Links"
      style={{ gridTemplateColumns: "repeat(" + count + ", 1fr)", textAlign: count > 1 ? "left" : "inherit" }}
    >
      {links.map(({ url, name, icon }, i) => {
        const target = destination(url);
        if (!target) return null;
        const label = name || target.hostname + (target.pathname === "/" ? "" : target.pathname) || url;
        const hint =
          i < 9
            ? t("Open with the {number} key or a click").replace("{number}", String(i + 1))
            : t("Open this shortcut");
        return (
          <a
            key={i}
            href={target.href}
            aria-label={label}
            title={hint}
            target={linkOpenStyle ? "_blank" : "_self"}
            rel="noopener noreferrer"
          >
            {icon === "_favicon" ? (
              <img
                alt=""
                src={
                  new URL("/_favicon/", location.href).href +
                  "?pageUrl=" +
                  encodeURIComponent(target.origin) +
                  "&size=32"
                }
              />
            ) : icon ? (
              <Icon name={icon} />
            ) : null}
            <span className="LinkText">{name || (!icon && label)}</span>
          </a>
        );
      })}
    </div>
  );
}
