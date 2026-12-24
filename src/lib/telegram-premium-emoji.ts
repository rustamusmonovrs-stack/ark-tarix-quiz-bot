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

/**
 * The icon registry, chosen by the project owner: [emoji, custom_emoji_id, meaning].
 * IDs are strings because they exceed Number.MAX_SAFE_INTEGER. Do not replace them without the owner.
 */
export const PREMIUM_EMOJI: ReadonlyArray<readonly [emoji: string, id: string, meaning: string]> = [
  ["🏛️", "5359778044745622115", "Ark Education | Tarix"],
  ["🚀", "5445284980978621387", "Platforma"],
  ["👋", "5472055112702629499", "Salomlashish"],
  ["👤", "5258011929993026890", "O‘quvchi profili"],
  ["🆔", "5974526806995242353", "Telegram ID"],
  ["📥", "5433811242135331842", "Yangi arizalar"],
  ["💳", "5445353829304387411", "Obunalar"],
  ["🎓", "5375163339154399459", "Markaz o‘quvchilari"],
  ["⏳", "5451732530048802485", "Tugayotgan obunalar"],
  ["🔍", "5188217332748527444", "Qidirish"],
  ["🗑️", "5271851165024271824", "O‘chirish"],
  ["⚙️", "5258096772776991776", "Admin menyusi"],
  ["✅", "5190943275476886830", "Tasdiqlash"],
  ["❌", "5242215714588229102", "Bekor qilish"],
  ["⬅️", "5258236805890710909", "Orqaga"],
  ["📅", "4949999733339849963", "Sana"],
  ["🕒", "5778605968208170641", "Vaqt"],
  ["🔒", "5258476306152038031", "A’zolik holati"],
  ["📚", "5373098009640836781", "Kitoblar"],
  ["📝", "5343978277402855635", "Test ishlash"],
  ["🎯", "5350460637182993292", "Maqsad"],
  ["🏆", "4949508736973538226", "Reyting"],
  ["📊", "5458905456145612048", "Natijalar"],
  ["🔔", "5334786854115879200", "Bildirishnomalar"],
  ["📢", "5771695636411847302", "Yangi test e’loni"],
  ["🔥", "4949839436570428466", "Faollik"],
  ["⚡", "5242373670600477647", "Motivatsiya"],
  ["⚠️", "5213181173026533794", "Ogohlantirish"],
  ["👥", "5258513401784573443", "O‘quvchilar"],
  ["💎", "5460762788982961806", "Premium obuna"],
];

/** Emoji (without U+FE0F) to custom_emoji_id. */
export type PremiumEmoji = Readonly<Record<string, string>>;

type Button = { text: string } & Record<string, unknown>;
export type MessagePayload = { text: string; parse_mode?: string; reply_markup?: { inline_keyboard?: Button[][] } } & Record<string, unknown>;

const bare = (emoji: string) => emoji.replace(/\uFE0F/g, "");
const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Bot API getCustomEmojiStickers for these ids. */
export type StickerLookup = (customEmojiIds: string[]) => Promise<unknown>;

/** Asks Telegram about every registered ID. Telegram leaves unknown IDs out of its answer. */
export async function checkPremiumEmoji(lookup: StickerLookup) {
  const stickers = await lookup(PREMIUM_EMOJI.map(([, id]) => id));
  if (!Array.isArray(stickers)) throw new Error("getCustomEmojiStickers returned no list");
  const known = new Set(stickers.map((sticker: { custom_emoji_id?: unknown }) => sticker?.custom_emoji_id));
  return {
    valid: PREMIUM_EMOJI.filter(([, id]) => known.has(id)),
    invalid: PREMIUM_EMOJI.filter(([, id]) => !known.has(id)),
  };
}

export const toPremiumMap = (entries: typeof PREMIUM_EMOJI): PremiumEmoji => Object.fromEntries(entries.map(([emoji, id]) => [bare(emoji), id]));

const RELOAD_AFTER_FAILURE_MS = 10 * 60 * 1000;
let loaded: PremiumEmoji | null = null;
let retryAt = 0;

/**
 * The registry as confirmed by Telegram, checked once per server instance. An ID that Telegram does not
 * know keeps its ordinary emoji; if the check itself fails, every message does until the next attempt.
 */
export async function loadPremiumEmoji(lookup: StickerLookup): Promise<PremiumEmoji> {
  if (loaded) return loaded;
  if (Date.now() < retryAt) return {};
  try {
    const { valid, invalid } = await checkPremiumEmoji(lookup);
    if (invalid.length) console.warn("premium_emoji_invalid", invalid.map(([, id]) => id).join(","));
    if (valid.length) return loaded = toPremiumMap(valid);
  } catch {
    // Fall through: ordinary emoji are used and the check is repeated later.
  }
  retryAt = Date.now() + RELOAD_AFTER_FAILURE_MS;
  console.warn("premium_emoji_check_failed");
  return {};
}

/** For tests: forget the check made by this instance. */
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
