import type { SVGProps } from "react";

import { cx } from "./lib/cx";

// One icon family, drawn for the console (ADR-0115): strokes on a 24px grid, 1.5 wide, square caps and mitre
// joins, set once in Icon. `solid` names the small parts that are filled (the overflow's dots, a dot under a mark).
type Glyph = Readonly<{ d: string; solid?: string }>;

const paths = {
  menu: { d: "M4 7h16M4 12h16M4 17h16" },
  close: { d: "m6 6 12 12M18 6 6 18" },
  search: { d: "M4.5 10.5a6 6 0 1 0 12 0a6 6 0 1 0 -12 0M15 15l5 5" },
  expand_more: { d: "m6.5 9.5 5.5 5.5 5.5-5.5" },
  expand_less: { d: "m6.5 14.5 5.5-5.5 5.5 5.5" },
  unfold_more: { d: "m8 9 4-4 4 4M8 15l4 4 4-4" },
  chevron_right: { d: "m9.5 6.5 5.5 5.5-5.5 5.5" },
  chevron_left: { d: "m14.5 6.5-5.5 5.5 5.5 5.5" },
  arrow_back: { d: "M19 12H5m6-6-6 6 6 6" },
  more_vert: { d: "", solid: "M10.5 5.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0M10.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0M10.5 18.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0" },
  drag_indicator: { d: "", solid: "M7.75 6a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0M13.75 6a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0M7.75 12a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0M13.75 12a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0M7.75 18a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0M13.75 18a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0" },
  check: { d: "m5 12.5 4.5 4.5L19 7.5" },
  check_circle: { d: "M4 12a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M8.5 12.2l2.5 2.5 4.5-5" },
  error: { d: "M4 12a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M12 7.5v5.5", solid: "M11 16.2a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" },
  warning: { d: "M12 4 21 19.5H3zM12 10v4.5", solid: "M11 17a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" },
  info: { d: "M4 12a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M12 11v5.5", solid: "M11 8a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" },
  help: { d: "M4 12a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M9.6 9.6a2.4 2.4 0 1 1 3.4 2.2c-.7.3-1 .9-1 1.6v.6", solid: "M11 16.8a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" },
  pending: { d: "M4 12a8 8 0 1 0 16 0a8 8 0 1 0 -16 0", solid: "M7.5 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M14.5 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" },
  cancel: { d: "M4 12a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M9 9l6 6m0-6-6 6" },
  play_arrow: { d: "M8 5.5v13l10-6.5z" },
  stop: { d: "M6.5 6.5h11v11h-11z" },
  refresh: { d: "M19 12a7 7 0 1 1-2.05-4.95M19 4.5V9h-4.5" },
  content_copy: { d: "M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4" },
  open_in_new: { d: "M13 5h6v6M19 5l-8 8M17 13.5V19H5V7h5.5" },
  download: { d: "M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14" },
  tune: { d: "M4 8h9M17 8h3M4 16h3M11 16h9M13 8a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M7 16a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" },
  add: { d: "M12 5v14M5 12h14" },
  send: { d: "m4.5 11.5 15-7-4.5 15-3.2-6.3zM11.8 13.2l3.4-3.4" },
  mail: { d: "M4 6h16v12H4zM4 6l8 6.5L20 6" },
  logout: { d: "M10 4.5H5v15h5M9 12h11m-3.5-3.5L20 12l-3.5 3.5" },
  dark_mode: { d: "M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z" },
  light_mode: { d: "M8.5 12a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" },
  public: { d: "M4 12a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M4 12h16M12 4c2.4 2.5 3.4 5.2 3.4 8s-1 5.5-3.4 8c-2.4-2.5-3.4-5.2-3.4-8s1-5.5 3.4-8z" },
  terminal: { d: "M4 5h16v14H4zM7.5 9.5 10 12l-2.5 2.5M12 15h4.5" },
  inventory: { d: "M4 6h16v13H4zM4 10.5h16M10 14h4" },
  group: { d: "M5.8 9a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0 -6.4 0M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6M15 6.2a3 3 0 0 1 0 5.6M17 14.6c1.8.5 3 1.9 3.5 4.4" },
  person: { d: "M9 9a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M6.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6" },
  person_add: { d: "M7 9a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M4.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6M18.5 8v6M15.5 11h6" },
  account_circle: { d: "M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0 -17 0M9 10a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M6.8 18.2c1.2-2 3-3 5.2-3s4 1 5.2 3" },
  dns: { d: "M4 4.5h16v6H4zM4 13.5h16v6H4zM7.5 7.5h1M7.5 16.5h1" },
  history: { d: "M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v3.7h3.7M12 8v4.3l2.8 1.7" },
  backup: { d: "M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 10.5a4 4 0 0 1-.5 8zM12 16v-5m-2.5 2.5L12 11l2.5 2.5" },
  restore: { d: "M5 12a7 7 0 1 0 2.05-4.95M5 4.5V9h4.5M12 8.5V12l2.5 1.5" },
  archive: { d: "M4 5h16v4H4zM5.5 9v10h13V9M12 11.5v5m-2-2 2 2 2-2" },
  edit: { d: "M5 19l1-4 10-10 3 3-10 10zM13.5 7.5l3 3" },
  delete_forever: { d: "M5 7h14M9.5 7V4.5h5V7M7 7l1 12.5h8L17 7M10 11l4 4m0-4-4 4" },
  link: { d: "M10 14a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1M14 10a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1" },
  notifications: { d: "M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.5h4" },
  filter_list: { d: "M4 7h16M7 12h10M10 17h4" },
  lock: { d: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" },
  sync: { d: "M5 11a7 7 0 0 1 12.5-3.5M19 4.5V8h-3.5M19 13a7 7 0 0 1-12.5 3.5M5 19.5V16h3.5" },
  sports_esports: { d: "M7 8h10a4 4 0 0 1 4 4v1.5a3.5 3.5 0 0 1-6.3 2.1L14 14.5h-4l-.7 1.1A3.5 3.5 0 0 1 3 13.5V12a4 4 0 0 1 4-4zM8 10.5v3M6.5 12h3", solid: "M14.6 11a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0M16.6 13a0.9 0.9 0 1 0 1.8 0a0.9 0.9 0 1 0 -1.8 0" },
  admin_panel_settings: { d: "M12 3.5 19 6v5.5c0 4.3-3 7.6-7 9-4-1.4-7-4.7-7-9V6zM9.8 11.5a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0 -4.4 0" },
  radio_button_unchecked: { d: "M4.5 12a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0 -15 0" },
  keyboard_return: { d: "M18.5 6.5v7h-13m4-4-4 4 4 4" },
  home: { d: "M4.5 10.2 12 4l7.5 6.2v9.3h-5v-5h-5v5h-5z" },
  cloud_off: { d: "M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 10.5a4 4 0 0 1-.5 8zM4 4l16 16" },
  view_sidebar: { d: "M4 5h16v14H4zM14 5v14" },
  bolt: { d: "M13 3 5.5 13.5H11L10 21l8.5-11H13z" },
  table_rows: { d: "M4 5h16v14H4zM4 9.5h16M4 14.5h16" },
  filter_alt_off: { d: "M4 7h16M7 12h10M10 17h4M4 4l16 16" },
  bedtime: { d: "M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10zM17 3.5v3M15.5 5h3" },
  done_all: { d: "m3 12.5 4 4 9.5-9.5M12 16.5l9-9.5" },
  layers: { d: "m12 4 8.5 4.5L12 13 3.5 8.5zM3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5" },
  deployed_code: { d: "M12 3.5 19.5 7.5v9L12 20.5 4.5 16.5v-9zM4.5 7.5l7.5 4 7.5-4M12 11.5v9" },
  verified_user: { d: "M12 3.5 19 6v5.5c0 4.3-3 7.6-7 9-4-1.4-7-4.7-7-9V6zM9 12l2 2 4-4" },
  monitoring: { d: "M4 4.5v15h16M7.5 15l3.5-4 3 2.5 5-6" },
  receipt: { d: "M6 3.5h12v17l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5zM9 8h6M9 11.5h6M9 15h3" },
  power_settings_new: { d: "M12 4v7M7.2 6.8a7 7 0 1 0 9.6 0" },
  contrast: { d: "M4 12a8 8 0 1 0 16 0a8 8 0 1 0 -16 0", solid: "M12 4a8 8 0 0 1 0 16z" },
  language: { d: "M4 6h9M8.5 4v2M6 6c.5 3 2.5 5.5 5 7M11 6c-.5 3-2.5 5.5-5 7M12 20l4-9 4 9M13.3 17h5.4" },
  hub: { d: "M9.8 12a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0 -4.4 0M3.4 6a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0M17.4 6a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0M3.4 18a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0M17.4 18a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0M6.3 7l4 3.6M17.7 7l-4 3.6M6.3 17l4-3.6M17.7 17l-4-3.6" },
  settings: { d: "M10.5 2.6h3l.5 2.3 1.6.7 2-1.3 2.1 2.1-1.3 2 .7 1.6 2.3.5v3l-2.3.5-.7 1.6 1.3 2-2.1 2.1-2-1.3-1.6.7-.5 2.3h-3l-.5-2.3-1.6-.7-2 1.3-2.1-2.1 1.3-2-.7-1.6-2.3-.5v-3l2.3-.5.7-1.6-1.3-2 2.1-2.1 2 1.3 1.6-.7zM9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0" },
  arrow_upward: { d: "M12 19V5m-6 6 6-6 6 6" },
  arrow_downward: { d: "M12 5v14m-6-6 6 6 6-6" },
  inventory_2: { d: "M4 5h16v4H4zM5.5 9v10h13V9M10 13h4" },
} satisfies Record<string, Glyph>;

export type IconName = keyof typeof paths;

/** The icon scale (ADR-0115): 16 in dense rows and the address, 18 by default, 20 on the rail and the bottom bar, 28 in an empty state. */
export const ICON_SIZES = [16, 18, 20, 28] as const;
export type IconSize = (typeof ICON_SIZES)[number];

export function Icon({ name, size = 18, className, ...rest }: Readonly<{ name: IconName; size?: IconSize; className?: string } & Omit<SVGProps<SVGSVGElement>, "name">>) {
  const glyph: Glyph = paths[name];
  return (
    <svg aria-hidden="true" className={cx("icon", className)} fill="none" focusable="false" height={size} stroke="currentColor" strokeLinecap="square" strokeLinejoin="miter" strokeWidth={1.5} viewBox="0 0 24 24" width={size} {...rest}>
      {glyph.d && <path d={glyph.d} />}
      {glyph.solid && <path d={glyph.solid} fill="currentColor" stroke="none" />}
    </svg>
  );
}

// Indeterminate progress ring: the one continuous motion in the console.
export function ProgressRing({ size = 20, className, label }: Readonly<{ size?: number; className?: string; label?: string }>) {
  return (
    <svg aria-hidden={label ? undefined : "true"} aria-label={label} className={cx("ring", className)} focusable="false" height={size} role={label ? "img" : undefined} viewBox="0 0 24 24" width={size} /* NOSONAR an inline svg has no <img> form */>
      <circle cx="12" cy="12" fill="none" r="9" stroke="currentColor" strokeDasharray="40 17" strokeLinecap="round" strokeWidth="2.5" />
    </svg>
  );
}
