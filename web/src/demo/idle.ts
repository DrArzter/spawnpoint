import { initialState, type DemoState } from "./data";

// `?demo&fixture=idle`: nothing runs and nobody asks for access, so every
// root Home card that lists them shows its empty state (the page still fills).
export function idleState(): DemoState {
  const state = initialState();
  for (const game of state.snapshot.games) {
    if (game.lifecycle) game.lifecycle = { serverId: game.lifecycle.serverId, desiredState: "stopped", observedState: "stopped", activeSessionId: null, activeWorldId: null, updatedAtEpochSeconds: game.lifecycle.updatedAtEpochSeconds, idle: null };
    for (const world of game.worlds) world.session = null;
  }
  state.candidates = [];
  return state;
}
