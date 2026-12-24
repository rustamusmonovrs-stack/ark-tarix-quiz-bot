import { getEnv } from "../config/env.ts";
import { getCustomEmojiStickers, telegram, TelegramApiError } from "../lib/telegram.ts";
import { checkPremiumEmoji, PREMIUM_EMOJI, toPremiumMap, withPremiumEmoji, type MessagePayload } from "../lib/telegram-premium-emoji.ts";

type SentMessage = {
  entities?: Array<{ type?: string; custom_emoji_id?: string }>;
  reply_markup?: { inline_keyboard?: Array<Array<{ icon_custom_emoji_id?: string }>> };
};

/** `/emoji`: super admins only. Checks the registry with Telegram and shows what this bot really renders. */
export async function handleEmojiCheck(message: any): Promise<boolean> {
  if (message?.chat?.type !== "private" || String(message?.text ?? "").trim() !== "/emoji") return false;
  if (!getEnv().ADMIN_TELEGRAM_IDS.has(String(message?.from?.id))) return false;
  const chatId = Number(message.chat.id);
  // Always sent directly, not through sendMessage, so that a fallback cannot hide the result.
  const report = (lines: string[]) => telegram("sendMessage", { chat_id: chatId, text: lines.join("\n") });

  let check: Awaited<ReturnType<typeof checkPremiumEmoji>>;
  try {
    check = await checkPremiumEmoji(getCustomEmojiStickers);
  } catch (error) {
    await report([
      "⚠️ Telegram ID’larni tekshirib bermadi. Bot vaqtincha oddiy emoji ishlatadi.",
      ...(error instanceof TelegramApiError ? [error.description] : []),
    ]);
    return true;
  }
  const { valid, invalid } = check;
  const summary = [
    `Haqiqiy ID: ${valid.length}/${PREMIUM_EMOJI.length}`,
    `Ishlamayotgan ID: ${invalid.length}`,
    ...invalid.map(([emoji, id, meaning]) => `${emoji} ${id} · ${meaning}`),
  ];
  const sample = withPremiumEmoji({
    chat_id: chatId,
    parse_mode: "HTML",
    text: ["🏛️ <b>Ark Education | Tarix</b>", "", ...PREMIUM_EMOJI.map(([emoji, , meaning]) => `${emoji} ${meaning}`)].join("\n"),
    reply_markup: { inline_keyboard: [[{ text: "⚙️ Admin menyusi", callback_data: "sub:menu" }]] },
  } satisfies MessagePayload, toPremiumMap(valid));
  if (!sample) {
    await report(["⚠️ Bitta ham ID tasdiqlanmadi. Bot oddiy emoji ishlatadi.", ...summary]);
    return true;
  }

  try {
    const sent = await telegram<SentMessage>("sendMessage", sample);
    const rendered = new Set(sent.entities?.filter((entity) => entity.type === "custom_emoji").map((entity) => entity.custom_emoji_id));
    const shown = valid.filter(([, id]) => rendered.has(id)).length;
    const icon = sent.reply_markup?.inline_keyboard?.[0]?.[0]?.icon_custom_emoji_id;
    await report([
      shown === valid.length ? "✅ Telegram barcha premium emoji’ni qabul qildi."
        : shown ? "⚠️ Telegram premium emoji’ning bir qismini olib tashladi."
        : "⚠️ Telegram premium emoji’ni olib tashladi. Bot egasining akkauntida Telegram Premium faol bo‘lishi kerak.",
      ...summary,
      `Xabarda ko‘ringan: ${shown}/${valid.length}`,
      `Tugma ikonkasi: ${icon ? "qabul qilindi" : "Telegram javobida ko‘rinmadi"}`,
    ]);
  } catch (error) {
    if (!(error instanceof TelegramApiError)) throw error;
    await report([`⚠️ Telegram rad etdi: ${error.description}`, ...summary]);
  }
  return true;
}
