/**
 * Telegram Premium custom emoji for outgoing bot messages.
 *
 * Messages are written with ordinary Unicode emoji. `withPremiumEmoji` upgrades a sendMessage
 * payload: known emoji in the text become <tg-emoji>, and a button's leading emoji becomes its
 * `icon_custom_emoji_id`. The untouched payload is always the fallback, so a message is never lost
 * because custom emoji are unavailable (Bot API 9.4 requires the bot's owner to have Premium).
 *
 * This file is identical in ark-tarix-quiz-bot (src/lib) and ark-tarix-web-app (lib).
 */

/** Public custom emoji pack: https://t.me/addemoji/NewsEmoji. One pack keeps the icon style uniform. */
export const PREMIUM_PACK = "NewsEmoji";

/** Emoji (without U+FE0F) to custom_emoji_id. */
export type PremiumEmoji = Readonly<Record<string, string>>;
type PackSticker = { type?: string; emoji?: string; custom_emoji_id?: string };

type Button = { text: string } & Record<string, unknown>;
export type MessagePayload = { text: string; parse_mode?: string; reply_markup?: { inline_keyboard?: Button[][] } } & Record<string, unknown>;

const bare = (emoji: string) => emoji.replace(/\uFE0F/g, "");
const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const RELOAD_AFTER_FAILURE_MS = 10 * 60 * 1000;
let loaded: PremiumEmoji | null = null;
let retryAt = 0;

/**
 * IDs always come from Telegram itself (getStickerSet), so an invented or outdated ID cannot be used.
 * The pack is read once per server instance. On failure messages simply keep ordinary emoji.
 */
export async function loadPremiumEmoji(getStickerSet: (name: string) => Promise<unknown>): Promise<PremiumEmoji> {
  if (loaded) return loaded;
  if (Date.now() < retryAt) return {};
  try {
    const set = await getStickerSet(PREMIUM_PACK) as { stickers?: PackSticker[] } | null | undefined;
    const map: Record<string, string> = {};
    for (const sticker of Array.isArray(set?.stickers) ? set.stickers : []) {
      const emoji = bare(sticker.emoji ?? "");
      if (sticker.type !== "custom_emoji" || !/^\p{Extended_Pictographic}/u.test(emoji)) continue;
      if (/^\d+$/.test(sticker.custom_emoji_id ?? "")) map[emoji] ??= sticker.custom_emoji_id!;
    }
    if (Object.keys(map).length) return loaded = map;
  } catch {
    // Fall through: ordinary emoji are used and the pack is tried again later.
  }
  retryAt = Date.now() + RELOAD_AFTER_FAILURE_MS;
  console.warn("premium_emoji_pack_unavailable");
  return {};
}

/** For tests: forget the pack read by this instance. */
export function resetPremiumEmoji() {
  loaded = null;
  retryAt = 0;
}

/** Returns null when nothing in the payload can be upgraded. */
export function withPremiumEmoji(payload: MessagePayload, emoji: PremiumEmoji): MessagePayload | null {
  const known = Object.keys(emoji).sort((a, b) => b.length - a.length);
  if (!known.length || (payload.parse_mode && payload.parse_mode !== "HTML")) return null;
  // Never split a joined or skin-toned sequence such as a graduate or a waving hand.
  const pattern = `(?<!\\u200D)(?:${known.join("|")})\\uFE0F?(?![\\u200D\\u{1F3FB}-\\u{1F3FF}])`;
  let changed = false;

  const html = payload.parse_mode === "HTML" ? payload.text : escapeHtml(payload.text);
  // Custom emoji cannot be nested in code, so <code> and <pre> blocks pass through unchanged.
  const text = html.replace(new RegExp(`<(code|pre)\\b[\\s\\S]*?</\\1>|<[^>]*>|${pattern}`, "gu"), (match) => {
    const id = emoji[bare(match)];
    if (!id) return match;
    changed = true;
    return `<tg-emoji emoji-id="${id}">${match}</tg-emoji>`;
  });

  const leading = new RegExp(`^(${pattern})\\s+(?=\\S)`, "u");
  const keyboard = payload.reply_markup?.inline_keyboard?.map((row) => row.map((button) => {
    const match = leading.exec(button.text);
    if (!match) return button;
    changed = true;
    return { ...button, text: button.text.slice(match[0].length), icon_custom_emoji_id: emoji[bare(match[1])] };
  }));

  if (!changed) return null;
  return { ...payload, text, parse_mode: "HTML", ...(keyboard ? { reply_markup: { ...payload.reply_markup, inline_keyboard: keyboard } } : {}) };
}

/** Telegram drops custom emoji silently when the bot may not use them; the sent message shows it. */
export function premiumWasStripped(sentPayload: MessagePayload, result: unknown): boolean {
  if (!sentPayload.text.includes("<tg-emoji")) return false;
  const message = result as { message_id?: unknown; entities?: Array<{ type?: string }> } | null | undefined;
  return !!message?.message_id && !message.entities?.some((entity) => entity.type === "custom_emoji");
}
