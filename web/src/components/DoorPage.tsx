import type { ReactNode } from "react";

import { initialState } from "../demo/data";
import { SpawnpointMark } from "../shell/AppBar";
import { DoorExample } from "../skins/console/DoorExample";

// The games Spawnpoint ships, for the example on the front door.
export const DOOR_GAMES = initialState().snapshot.games;

/**
 * A front-door page with one form: sign-in, registration, the reset and the
 * email links all use it. A band with the brand and the console's example on
 * the left, the form no wider than 420px under its title on the right. A phone
 * shows the form with the brand above it, which leads back to the front door.
 */
export function DoorPage({ title, busy = false, children }: Readonly<{ title: string; busy?: boolean; children: ReactNode }>) {
  return (
    <main className="door-split" id="main">
      <section className="door-band">
        <a className="door-brand" href="#/"><SpawnpointMark size={32} /><strong>Spawnpoint</strong></a>
        <DoorExample games={DOOR_GAMES} />
      </section>
      <section aria-busy={busy} aria-label={title} className="door-form">
        <div className="door-form-inner">
          <a className="door-brand door-brand-phone" href="#/"><SpawnpointMark size={32} /><strong>Spawnpoint</strong></a>
          <h1 className="door-title">{title}</h1>
          {children}
        </div>
      </section>
    </main>
  );
}
