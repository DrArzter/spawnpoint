import { InlineKeyboard } from "grammy";

export const callbacks = {
  menu: "menu:main",
  status: "menu:status",
  address: "menu:address",
  network: "menu:network",
  pack: "menu:pack",
  requestStart: "menu:start",
  confirmStart: "start:confirm",
  requestAccess: "access:request",
} as const;

// `clientPack`: the world's game builds releases, so its players have a pack to download.
export function mainMenuKeyboard(clientPack: boolean, miniAppUrl?: string): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (miniAppUrl !== undefined) {
    keyboard
      .webApp("Open panel", miniAppUrl)
      .row()
      .url("Open panel in browser", miniAppUrl)
      .row();
  }
  keyboard
    .text("Status", callbacks.status)
    .text("Addresses", callbacks.address)
    .row()
    .text("ZeroTier", callbacks.network);
  if (clientPack) keyboard.text("Client pack", callbacks.pack);
  return keyboard
    .row()
    .text("Start server", callbacks.requestStart);
}

export function visitorMenuKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("Status", callbacks.status)
    .row()
    .text("Request access", callbacks.requestAccess);
}

export function confirmStartKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("Start server", callbacks.confirmStart)
    .row()
    .text("Cancel", callbacks.menu);
}

export function statusKeyboard(connectionAddress?: string): InlineKeyboard {
  const keyboard = new InlineKeyboard().text("Refresh", callbacks.status);
  if (connectionAddress !== undefined) {
    keyboard.copyText("Copy address", connectionAddress);
  }
  return keyboard.row().text("Menu", callbacks.menu);
}

export function addressKeyboard(game: string, connectionAddress: string | null, panelAddress: string): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (connectionAddress !== null) {
    keyboard.copyText(`Copy ${game} address`, connectionAddress);
  }
  return keyboard
    .copyText("Copy Grafana address", panelAddress)
    .row()
    .text("Menu", callbacks.menu);
}

export function networkKeyboard(networkId: string): InlineKeyboard {
  return new InlineKeyboard()
    .copyText("Copy network ID", networkId)
    .row()
    .copyText("Copy Linux command", `sudo zerotier-cli join ${networkId}`)
    .row()
    .text("Menu", callbacks.menu);
}

export function packKeyboard(url?: string): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (url !== undefined) keyboard.url("Download client pack", url).row();
  return keyboard.text("Menu", callbacks.menu);
}
