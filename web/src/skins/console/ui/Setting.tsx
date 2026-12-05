import type { ReactNode } from "react";

/**
 * Settings, one row a setting on shared tracks: its name at the start, its control at the end edge, ruled from edge
 * to edge (Appearance, Hosting & connection, Create world). A phone stacks each row: the name, then the control.
 */
export function Settings({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="c-settings">{children}</div>;
}

/** One setting: its name and its control (a Choice, a field, a well). */
export function Setting({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="c-setting">
      <span className="c-setting-label">{label}</span>
      <span className="c-setting-control">{children}</span>
    </div>
  );
}
