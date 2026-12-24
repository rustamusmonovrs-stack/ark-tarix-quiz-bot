import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../api/telegram/webhook.ts";
import { formatTashkent, notifySubscriptionAdmins } from "../src/history/subscriptions.ts";

test("compact application card, exact buttons and a deletion that needs confirmation", async (t) => {
  Object.assign(process.env, {
    TELEGRAM_BOT_TOKEN: "test", ADMIN_TELEGRAM_IDS: "100", SUPABASE_URL: "https://db.example.test",
    SUPABASE_SERVICE_ROLE_KEY: "test", TELEGRAM_WEBHOOK_SECRET: "test-secret", WEB_APP_URL: "https://app.example.test",
  });
  const user = { telegram_user_id: 200, first_name: "Ali", last_name: "<Vali>", registered_at: "2026-12-01T00:00:00Z", is_active: true };
  const row = { telegram_user_id: 200, status: "pending", expires_at: null, requested_at: "2026-12-31T19:05:00Z" };
  const messages: any[] = [];
  const writes: string[] = [];
  t.mock.method(globalThis, "fetch", async (raw: string, init: RequestInit = {}) => {
    const url = new URL(raw);
    if (url.hostname === "api.telegram.org") {
      if (url.pathname.endsWith("/sendMessage")) messages.push(JSON.parse(String(init.body)));
      return Response.json({ ok: true, result: true });
    }
    const name = url.pathname.split("/").at(-1)!;
    if (init.method === "PATCH") writes.push(name);
    if (name === "history_users") return Response.json([user]);
    if (name === "history_bot_subscriptions") return Response.json([row]);
    return Response.json([]);
  });
  const press = (id: number, data: string) => handler({
    method: "POST", headers: { "x-telegram-bot-api-secret-token": "test-secret" },
    body: { callback_query: { id: "c", from: { id }, message: { chat: { type: "private", id } }, data } },
  }, { status: () => ({ json: () => undefined }) });
  // Labels as written, whether or not the leading emoji is sent as a premium icon.
  const buttons = (message: any) => message.reply_markup.inline_keyboard.flat().map((b: any) => [b.text.replace(/^\P{L}*?(?=[\p{L}\d])/u, ""), b.callback_data]);
  const plain = (text: string) => text.replace(/<\/?tg-emoji[^>]*>/g, "");

  await notifySubscriptionAdmins(200);
  assert.equal(plain(messages[0].text), [
    "🏛️ <b>Ark Education | Tarix</b>", "", "📥 <b>Yangi a’zolik arizasi</b>", "", "👤 Ali &lt;Vali&gt;",
    "🆔 Telegram ID: <code>200</code>", "📅 Ariza sanasi: 01.01.2027", "🕒 Vaqti: 00:05", "🔒 Holat: Tasdiqlash kutilmoqda",
  ].join("\n"));
  assert.deepEqual(buttons(messages[0]), [
    ["1 oylik obunani tasdiqlash", "sub:paid:200:0"],
    ["Markaz o‘quvchisi · Bepul", "sub:center:200:0"],
    ["O‘quvchini o‘chirish", "sub:remove:200"],
    ["Admin menyusi", "sub:menu"],
  ]);

  await press(100, "sub:remove:200");
  assert.deepEqual(writes, []);
  assert.deepEqual(buttons(messages.at(-1)), [["O‘chirishni tasdiqlash", "sub:confirm-remove:200"], ["Bekor qilish", "sub:profile:200"]]);
  await press(100, "sub:profile:200");
  assert.deepEqual(writes, []);
  await press(300, "sub:confirm-remove:200");
  assert.deepEqual(writes, []);
  await press(100, "sub:confirm-remove:200");
  assert.deepEqual(writes, ["history_bot_subscriptions", "history_users"]);
});

test("application time is shown in Tashkent time", () => {
  assert.equal(formatTashkent("2026-12-23T14:05:00Z"), "23.12.2026, 19:05");
  assert.equal(formatTashkent(null), "—");
});

test("brand is written only as Ark Education | Tarix in user-facing sources", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  for (const dir of ["../api/", "../src/"]) {
    const base = new URL(dir, import.meta.url);
    for (const file of (await readdir(base, { recursive: true })).filter((name) => name.endsWith(".ts"))) {
      const source = await readFile(new URL(file, base), "utf8");
      assert.doesNotMatch(source, /ARK Education|Ark Education’|ARK Tarix|ARK TARIX|Platformaga kirish/, file);
    }
  }
});
