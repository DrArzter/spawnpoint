import { action } from "../../src/core/actions.ts";
import { stageFrame, type DoorStage } from "../../src/core/door-stage.ts";
import { stageWorld } from "../../src/demo/landing.ts";

/** The front door's stage at one tick, standing unless `playing`, with controls that do nothing. */
export function stageAt(tick: number, { playing = false }: { playing?: boolean } = {}): DoorStage {
  const frame = stageFrame(tick, stageWorld(), { now: Date.parse("2026-12-05T12:00:00.000Z") });
  const stops = frame.state === "running" || frame.state === "stopping";
  return {
    frame,
    playing,
    toggle: action("stage.toggle", playing ? "Pause the example" : "Play the example", () => undefined, { icon: playing ? "pause" : "play_arrow" }),
    show: () => undefined,
    ask: () => undefined,
    session: action(stops ? "session.stop" : "session.start", stops ? "Stop" : "Start", () => undefined, { busy: frame.glance.busy }),
  };
}
