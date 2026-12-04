import type { ReactNode } from "react";

import { Icon, type IconName, type IconSize } from "../../../icons";

/**
 * A small icon beside a secondary fact: players, an account, a person's detail, the refreshed time. The icon
 * sits on the text's centreline (R5): Plex's centre lies below its line box's, so the drop is one token.
 */
export function IconText({ icon, size = 16, children }: Readonly<{ icon?: IconName; size?: IconSize; children: ReactNode }>) {
  return (
    <span className="c-icontext">
      {icon && <Icon name={icon} size={size} />}
      <span className="c-icontext-text">{children}</span>
    </span>
  );
}
