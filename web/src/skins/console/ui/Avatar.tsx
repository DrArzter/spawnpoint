import { useState } from "react";

import { cx } from "../../../lib/cx";
import { Skeleton } from "./Skeleton";

export type AvatarSize = "sm" | "md" | "lg";

const AVATAR_PX: Readonly<Record<AvatarSize, number>> = { sm: 30, md: 34, lg: 44 };

/** An avatar's square while its list loads, at the avatar's size. */
export function AvatarSkeleton({ size = "md" }: Readonly<{ size?: AvatarSize }>) {
  return <Skeleton height={AVATAR_PX[size]} width={AVATAR_PX[size]} />;
}

export function initialsOf(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
}

/** How many colours people share (`--c-person-1` to `-6`). */
export const PERSON_HUES = 6;

/** A person's own colour, 1 to 6: the same name takes the same one on every page and in both themes. */
export function hueOf(name: string): number {
  let sum = 0;
  for (const letter of name.trim().toLowerCase()) sum = (sum * 31 + letter.codePointAt(0)!) % 9973;
  return (sum % PERSON_HUES) + 1;
}

/**
 * A person's photo or initials, or a thing's picture (a mod's, in the quiet tone). The name always stands beside it,
 * so it is hidden from assistive technology.
 * A person without a photo wears their own colour (`data-hue`); a request and a thing stay grey: colour says "one of us". A picture from another site is asked for without a referrer.
 */
export function Avatar({ name, photoUrl, size = "md", tone = "person", className }: Readonly<{ name: string; photoUrl?: string | null; size?: AvatarSize; tone?: "person" | "request" | "quiet"; className?: string }>) {
  const [failed, setFailed] = useState(false);
  const classes = cx("c-avatar", `c-avatar-${size}`, tone !== "person" && `c-avatar-${tone}`, className);
  if (photoUrl && !failed) return <img alt="" className={classes} onError={() => setFailed(true)} referrerPolicy="no-referrer" src={photoUrl} />;
  return <span aria-hidden="true" className={classes} data-hue={tone === "person" ? hueOf(name) : undefined}>{initialsOf(name)}</span>;
}
