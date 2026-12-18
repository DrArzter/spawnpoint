import type { Context } from "grammy";

import { replies } from "../../domain/telegram-bot.ts";
import { addressKeyboard, networkKeyboard } from "../keyboards/main-menu.ts";
import { env, readWorldRecord } from "../services/aws.ts";
import { catalogWithPresets, worldAddress } from "../../control-plane/catalog.ts";
import { findGameModule } from "../../control-plane/game-modules.ts";
import type { WorldRecord } from "../../control-plane/world-registry.ts";
import { render, type RenderMode } from "../ui/render.ts";

export async function networkCommand(ctx: Context, mode: RenderMode = "reply"): Promise<void> {
  const networkId = env("ZEROTIER_NETWORK_ID");
  await render(ctx, replies.network(networkId), networkKeyboard(networkId), mode);
}

/** The bot's world's address, composed from its record as the panel and the host compose it; null without a record. */
export async function botWorldAddress(publicIp: string | null, record?: WorldRecord | null): Promise<string | null> {
  const world = record === undefined ? await readWorldRecord() : record;
  if (world === null) return null;
  return worldAddress(world.worldId, { connectionHost: env("CONNECTION_HOST"), publicIp }, catalogWithPresets([], undefined, [world]));
}

/** The name a person knows the bot's world's game by, from its module; "World" when the record is missing. */
export function botWorldGame(record: WorldRecord | null): string {
  if (record === null) return "World";
  return findGameModule(record.gameId)?.displayName ?? record.gameId;
}

/** The world's game builds releases, so its players have a client pack; false without a record. */
export async function botWorldHasClientPack(): Promise<boolean> {
  const record = await readWorldRecord();
  return record !== null && (findGameModule(record.gameId)?.buildsReleases ?? false);
}

export async function addressCommand(ctx: Context, mode: RenderMode = "reply"): Promise<void> {
  // The standing address. A public world has none to print here: its address is issued per session.
  const record = await readWorldRecord();
  const game = botWorldGame(record);
  const connectionAddress = await botWorldAddress(null, record);
  const panelAddress = env("PANEL_ADDRESS");
  await render(
    ctx,
    replies.address({ game, connectionAddress, panelAddress }),
    addressKeyboard(game, connectionAddress, panelAddress),
    mode,
  );
}
