import { getEnv } from "../config/env.ts";
import { premiumEmoji, sendMessage, telegram, TelegramApiError } from "../lib/telegram.ts";
import { PREMIUM_PACK, premiumWasStripped, withPremiumEmoji, type MessagePayload } from "../lib/telegram-premium-emoji.ts";

/** Every emoji used by the bot and by the web app's notifications. */
export const USED_EMOJI = [..."🏛✅❌⚠⛔✏👤👥👑🛡🛠⚙🏠➕➖📚📘📖📊🏆🥇🥈🥉🏁🎯💡🔎🔔📅⏳⏰⏱🔒💳🎓🗑📥📋📝💬🚀⚡ℹ❓🆔👁💾🔀🔁⬅➡"];

/** `/emoji`: super admins only. Shows whether Telegram really renders this bot's custom emoji. */
export async function handleEmojiCheck(message: any): Promise<boolean> {
  if (message?.chat?.type !== "private" || String(message?.text ?? "").trim() !== "/emoji") return false;
  if (!getEnv().ADMIN_TELEGRAM_IDS.has(String(message?.from?.id))) return false;
  const chatId = Number(message.chat.id);

  const pack = await premiumEmoji();
  const missing = USED_EMOJI.filter((emoji) => !pack[emoji]);
  const covered = USED_EMOJI.filter((emoji) => pack[emoji]);
  if (!covered.length) {
    await sendMessage(chatId, `⚠️ ${PREMIUM_PACK} paketini Telegram’dan o‘qib bo‘lmadi. Bot oddiy emoji ishlatmoqda.`);
    return true;
  }

  // Sent directly, not through sendMessage, so that a fallback cannot hide the result.
  const sample = withPremiumEmoji({
    chat_id: chatId,
    parse_mode: "HTML",
    text: `<b>Ark Education | Tarix</b>\n\nPremium emoji namunasi:\n${covered.join(" ")}`,
    reply_markup: { inline_keyboard: [[{ text: `${covered[0]} Admin menyusi`, callback_data: "sub:menu" }]] },
  } satisfies MessagePayload, pack)!;
  let verdict: string;
  try {
    const sent = await telegram("sendMessage", sample);
    verdict = premiumWasStripped(sample, sent)
      ? "⚠️ Telegram premium emoji’ni olib tashladi. Bot egasining akkauntida Telegram Premium faol bo‘lishi kerak."
      : "✅ Telegram premium emoji’ni qabul qildi.";
  } catch (error) {
    if (!(error instanceof TelegramApiError)) throw error;
    verdict = `⚠️ Telegram rad etdi: ${error.description}`;
  }
  await telegram("sendMessage", {
    chat_id: chatId,
    text: [
      verdict,
      `Paket: ${PREMIUM_PACK} · ${covered.length}/${USED_EMOJI.length}`,
      ...(missing.length ? [`Paketda yo‘q, oddiy qoladi: ${missing.join(" ")}`] : []),
    ].join("\n"),
  });
  return true;
}
