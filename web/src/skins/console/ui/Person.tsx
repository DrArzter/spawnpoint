import type { ReactNode } from "react";

import type { IconName } from "../../../icons";
import { IconText } from "./IconText";
import { cx } from "../../../lib/cx";
import { Avatar, type AvatarSize } from "./Avatar";
import { Skeleton } from "./Skeleton";

/** A person: avatar, name and an optional detail line (the account, with its provider's icon). */
export function Person({ name, photoUrl, detail, detailIcon, tone = "person", size = "sm", after, className }: Readonly<{
  name: string;
  photoUrl?: string | null;
  detail?: string;
  detailIcon?: IconName;
  tone?: "person" | "request" | "quiet";
  size?: AvatarSize;
  /** A chip after the name: "You", a role. */
  after?: ReactNode;
  className?: string;
}>) {
  return (
    <span className={cx("c-person", className)}>
      <Avatar name={name} photoUrl={photoUrl} size={size} tone={tone} />
      <span className="c-person-text">
        <span className="c-person-name-row">
          <span className="c-person-name" data-cut={name}>{name}</span>
          {after}
        </span>
        {detail && (
          <span className="c-person-detail" data-cut={detail}>
            <IconText icon={detailIcon}>{detail}</IconText>
          </span>
        )}
      </span>
    </span>
  );
}

const AVATAR_PX: Readonly<Record<AvatarSize, number>> = { sm: 30, md: 34, lg: 44 };

/** A person while the list loads, on the same shell: the avatar's square, the name and, with `detail`, its line. */
export function PersonSkeleton({ detail = false, size = "sm" }: Readonly<{ detail?: boolean; size?: AvatarSize }>) {
  return (
    <span className="c-person">
      <Skeleton height={AVATAR_PX[size]} width={AVATAR_PX[size]} />
      <span className="c-person-text">
        <span className="c-person-name-row"><Skeleton inline width="8em" /></span>
        {detail && <span className="c-person-detail"><Skeleton inline width="6em" /></span>}
      </span>
    </span>
  );
}
