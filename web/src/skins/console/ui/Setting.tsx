import type { ReactNode } from "react";

import { cx } from "../../../lib/cx";

/**
 * Settings, one row a setting on shared tracks: its name at the start, its control at the end edge, ruled from edge
 * to edge (Appearance, Hosting & connection, Create world). A phone stacks each row: the name, then the control.
 * `fill`: in a page's `Grow` the rows share the card's height, so a wide setting's tiles grow with the screen.
 */
export function Settings({ fill = false, children }: Readonly<{ fill?: boolean; children: ReactNode }>) {
  return <div className={cx("c-settings", fill && "c-settings-fill")}>{children}</div>;
}

/**
 * One setting: its name and its control (a Choice, a field, a well). `wide`: the name stands over the control, which
 * takes the row's width (a Choice of tiles).
 */
export function Setting({ label, wide = false, children }: Readonly<{ label: string; wide?: boolean; children: ReactNode }>) {
  return (
    <div className={cx("c-setting", wide && "c-setting-wide")}>
      <span className="c-setting-label">{label}</span>
      <span className="c-setting-control">{children}</span>
    </div>
  );
}
