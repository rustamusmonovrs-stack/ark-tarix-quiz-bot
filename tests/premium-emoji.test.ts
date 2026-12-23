import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { sendMessage } from "../src/lib/telegram.ts";
import { loadPremiumEmoji, resetPremiumEmoji, withPremiumEmoji } from "../src/lib/telegram-premium-emoji.ts";

Object.assign(process.env, {
  TELEGRAM_BOT_TOKEN: "test", ADMIN_TELEGRAM_IDS: "100", SUPABASE_URL: "https://db.example.test",
  SUPABASE_SERVICE_ROLE_KEY: "test", TELEGRAM_WEBHOOK_SECRET: "test-secret", SETUP_SECRET: "setup",
  WEB_APP_URL: "https://app.example.test",
});

// Placeholder IDs, for these tests only.
const IDS = { "🏛": "111", "✅": "222", "🗑": "333" };
const PACK = { name: "NewsEmoji", stickers: [
  { type: "custom_emoji", emoji: "🏛", custom_emoji_id: "111" },
  { type: "custom_emoji", emoji: "✅️", custom_emoji_id: "222" },
  { type: "custom_emoji", emoji: "✅", custom_emoji_id: "999" },
  { type: "custom_emoji", emoji: "🗑", custom_emoji_id: "333" },
  { type: "custom_emoji", emoji: "1️⃣", custom_emoji_id: "444" },
  { type: "regular", emoji: "🎯" },
] };
const isPack = (url: string) => url.endsWith("/getStickerSet");
beforeEach(resetPremiumEmoji);
afterEach(resetPremiumEmoji);

test("the pack is read from Telegram once and only usable custom emoji are kept", async () => {
  let reads = 0;
  const read = async (name: string) => { reads++; assert.equal(name, "NewsEmoji"); return PACK; };
  assert.deepEqual(await loadPremiumEmoji(read), IDS);
  assert.deepEqual(await loadPremiumEmoji(read), IDS);
  assert.equal(reads, 1);
});

test("an unavailable pack means ordinary emoji and no retry on every message", async (t) => {
  t.mock.method(console, "warn", () => {});
  let reads = 0;
  const broken = async () => { reads++; throw new Error("timeout"); };
  assert.deepEqual(await loadPremiumEmoji(broken), {});
  assert.deepEqual(await loadPremiumEmoji(broken), {});
  assert.equal(reads, 1);
  assert.equal(withPremiumEmoji({ text: "✅ Salom" }, {}), null);
});

test("text and buttons are upgraded while callbacks, links and code stay untouched", () => {
  const payload = {
    text: "✅ <b>Tayyor</b> <code>✅</code>", parse_mode: "HTML",
    reply_markup: { inline_keyboard: [[{ text: "🗑 O‘chirish", callback_data: "sub:remove:5" }, { text: "🏛 Platforma", web_app: { url: "https://x.test" } }, { text: "10s", callback_data: "t" }]] },
  };
  const copy = structuredClone(payload);
  const upgraded = withPremiumEmoji(payload, IDS)!;
  assert.equal(upgraded.text, '<tg-emoji emoji-id="222">✅</tg-emoji> <b>Tayyor</b> <code>✅</code>');
  assert.deepEqual(upgraded.reply_markup!.inline_keyboard, [[
    { text: "O‘chirish", callback_data: "sub:remove:5", icon_custom_emoji_id: "333" },
    { text: "Platforma", web_app: { url: "https://x.test" }, icon_custom_emoji_id: "111" },
    { text: "10s", callback_data: "t" },
  ]]);
  assert.deepEqual(payload, copy);
});

test("a message without parse_mode is escaped before it becomes HTML", () => {
  assert.equal(withPremiumEmoji({ text: "✅ a < b & c" }, IDS)!.text, '<tg-emoji emoji-id="222">✅</tg-emoji> a &lt; b &amp; c');
});

test("fallback: other errors are not re-sent, a 400 is sent once more plainly and pauses premium", async (t) => {
  const calls: any[] = [];
  let reply: (body: any) => any = () => ({ ok: true, result: { message_id: 1, entities: [{ type: "custom_emoji" }] } });
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (isPack(url)) return Response.json({ ok: true, result: PACK });
    const body = JSON.parse(String(init.body));
    calls.push(body);
    return Response.json(reply(body));
  });

  await sendMessage(1, "✅ Salom");
  assert.equal(calls.length, 1);
  assert.match(calls[0].text, /tg-emoji/);

  for (const code of [403, 429]) {
    calls.length = 0;
    reply = () => ({ ok: false, error_code: code, description: "no" });
    await assert.rejects(sendMessage(1, "✅ Salom"));
    assert.equal(calls.length, 1);
  }

  calls.length = 0;
  reply = (body) => body.text.includes("tg-emoji")
    ? { ok: false, error_code: 400, description: "Bad Request: DOCUMENT_INVALID" }
    : { ok: true, result: { message_id: 2 } };
  await sendMessage(1, "✅ Salom");
  assert.deepEqual(calls.map((call) => call.text.includes("tg-emoji")), [true, false]);
  assert.equal(calls[1].text, "✅ Salom");

  calls.length = 0;
  await sendMessage(1, "✅ Salom");
  assert.deepEqual(calls.map((call) => call.text), ["✅ Salom"]);
});

function response() {
  const out: { status?: number; body?: any } = {};
  return { out, res: { status: (status: number) => ({ json: (body: any) => { Object.assign(out, { status, body }); } }) } };
}

test("/emoji reports the result to a super admin only", async (t) => {
  const { handleEmojiCheck } = await import("../src/history/emoji-check.ts");
  const sent: any[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (isPack(url)) return Response.json({ ok: true, result: PACK });
    sent.push(JSON.parse(String(init.body)));
    return Response.json({ ok: true, result: { message_id: 1 } });
  });
  const message = (id: number) => ({ chat: { type: "private", id }, from: { id }, text: "/emoji" });
  assert.equal(await handleEmojiCheck(message(200)), false);
  assert.equal(sent.length, 0);
  assert.equal(await handleEmojiCheck(message(100)), true);
  assert.deepEqual(sent.map((item) => item.chat_id), [100, 100]);
  assert.match(sent[1].text, /olib tashladi/);
  assert.match(sent[1].text, /NewsEmoji · 3\//);
  assert.match(sent[1].text, /oddiy qoladi: .*🎯/u);
});

test("menu refresh is protected, dry by default and touches only outdated Web App buttons", async (t) => {
  const { default: handler } = await import("../api/telegram/refresh-menus.ts");
  const menus: Record<number, any> = {
    1: { type: "web_app", text: "🚀 Platformaga kirish" }, 2: { type: "commands" }, 3: { type: "web_app", text: "Platforma" },
  };
  const methods: string[] = [];
  t.mock.method(globalThis, "fetch", async (raw: string, init: RequestInit = {}) => {
    const url = new URL(raw);
    if (url.hostname === "db.example.test") return Response.json([1, 2, 3].map((telegram_user_id) => ({ telegram_user_id })));
    const method = url.pathname.split("/").at(-1)!;
    const body = JSON.parse(String(init.body));
    methods.push(method);
    if (method === "setChatMenuButton") { menus[body.chat_id] = body.menu_button; return Response.json({ ok: true, result: true }); }
    return Response.json({ ok: true, result: menus[body.chat_id] });
  });
  const call = async (url: string, authorization: string, method = "POST") => {
    const { out, res } = response();
    await handler({ method, url, headers: { authorization } }, res);
    return out;
  };
  assert.equal((await call("/x", "Bearer wrong")).status, 401);
  assert.equal((await call("/x", "Bearer setup", "GET")).status, 405);
  assert.equal(methods.length, 0);

  assert.deepEqual((await call("/x", "Bearer setup")).body, { ok: true, applied: false, checked: 3, outdated: 1, updated: 0, failed: 0, next: null });
  assert.equal(menus[1].text, "🚀 Platformaga kirish");
  assert.equal((await call("/x?apply=1", "Bearer setup")).body.updated, 1);
  assert.deepEqual(menus[1], { type: "web_app", text: "Platforma", web_app: { url: "https://app.example.test" } });
  assert.deepEqual(menus[2], { type: "commands" });
  assert.ok(!methods.includes("sendMessage"));
});

test("every emoji the bot writes is covered by the /emoji report", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  const { USED_EMOJI } = await import("../src/history/emoji-check.ts");
  for (const dir of ["../api/", "../src/"]) {
    const base = new URL(dir, import.meta.url);
    for (const file of (await readdir(base, { recursive: true })).filter((name) => name.endsWith(".ts"))) {
      const source = await readFile(new URL(file, base), "utf8");
      for (const [emoji] of source.matchAll(/\p{Extended_Pictographic}/gu)) assert.ok(USED_EMOJI.includes(emoji), `${file}: ${emoji}`);
    }
  }
});
