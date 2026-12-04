import type { ReactNode } from "react";

import type { StatusDescriptor } from "../../../core/status";
import { Status } from "./Status";
import { Tick } from "./Tick";

/** Status count tiles above a list: the cells of one ruled strip that wraps, on a phone as on a desktop. */
export function Tiles({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return <div aria-label={label} className="c-tiles" data-layout="grid" role="group" /* NOSONAR a labelled set of filter buttons; <fieldset> adds a frame and a legend */>{children}</div>;
}

/** One state and how many rows hold it; pressing it filters the list. Disabled at zero. */
export function Tile({ status, count, pressed, onPress }: Readonly<{ status: StatusDescriptor; count: number; pressed: boolean; onPress: () => void }>) {
  return (
    <button aria-pressed={pressed} className="c-tile" disabled={count === 0} onClick={onPress} type="button">
      <Status status={status} />
      <Tick className="c-tile-count" value={count} />
    </button>
  );
}
