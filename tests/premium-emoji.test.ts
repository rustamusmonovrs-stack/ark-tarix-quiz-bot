import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { sendMessage } from "../src/lib/telegram.ts";
import { loadPremiumEmoji, PREMIUM_EMOJI, resetPremiumEmoji, toPremiumMap, withPremiumEmoji } from "../src/lib/telegram-premium-emoji.ts";

Object.assign(process.env, {
  TELEGRAM_BOT_TOKEN: "test", ADMIN_TELEGRAM_IDS: "100", SUPABASE_URL: "https://db.example.test",
  SUPABASE_SERVICE_ROLE_KEY: "test", TELEGRAM_WEBHOOK_SECRET: "test-secret", SETUP_SECRET: "setup",
  WEB_APP_URL: "https://app.example.test",
});

const REGISTRY = toPremiumMap(PREMIUM_EMOJI);
const stickers = (ids = PREMIUM_EMOJI.map(([, id]) => id)) => ids.map((custom_emoji_id) => ({ type: "custom_emoji", custom_emoji_id }));
const isLookup = (url: string) => url.endsWith("/getCustomEmojiStickers");
const id = (emoji: string) => REGISTRY[emoji.replace(/\uFE0F/g, "")];
beforeEach(resetPremiumEmoji);
afterEach(resetPremiumEmoji);

test("the registry holds the owner's 30 icons as exact string IDs", () => {
  assert.equal(PREMIUM_EMOJI.length, 30);
  assert.equal(new Set(PREMIUM_EMOJI.map(([, value]) => value)).size, 30);
  assert.equal(Object.keys(REGISTRY).length, 30);
  for (const [, value] of PREMIUM_EMOJI) assert.match(value, /^\d{19}$/);
  assert.equal(id("🏛️"), "5359778044745622115");
  assert.equal(id("🚀"), "5445284980978621387");
  assert.equal(id("💎"), "5460762788982961806");
});

test("all IDs are checked with Telegram once; an unknown ID keeps its ordinary emoji", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const asked: string[][] = [];
  const lookup = async (ids: string[]) => { asked.push(ids); return stickers(ids.filter((value) => value !== id("🚀"))); };
  const loaded = await loadPremiumEmoji(lookup);
  assert.equal(Object.keys(loaded).length, 29);
  assert.equal(loaded["🚀"], undefined);
  assert.equal(await loadPremiumEmoji(lookup), loaded);
  assert.deepEqual(asked, [PREMIUM_EMOJI.map(([, value]) => value)]);
  assert.equal(warn.mock.calls[0].arguments[1], id("🚀"));
  const menu = withPremiumEmoji({ text: "✅ Tayyor", reply_markup: { inline_keyboard: [[{ text: "🚀 Platforma", url: "x" }]] } }, loaded)!;
  assert.deepEqual(menu.reply_markup!.inline_keyboard, [[{ text: "🚀 Platforma", url: "x" }]]);
});

test("a failed check means ordinary emoji and no new check on every message", async (t) => {
  t.mock.method(console, "warn", () => {});
  let checks = 0;
  const broken = async () => { checks++; throw new Error("timeout"); };
  assert.deepEqual(await loadPremiumEmoji(broken), {});
  assert.deepEqual(await loadPremiumEmoji(broken), {});
  assert.equal(checks, 1);
  assert.equal(withPremiumEmoji({ text: "✅ Salom" }, {}), null);
});

test("text and buttons are upgraded while callbacks, links and code stay untouched", () => {
  const payload = {
    text: "✅ <b>Tayyor</b> <code>✅</code>", parse_mode: "HTML",
    reply_markup: { inline_keyboard: [[{ text: "🗑 O‘chirish", callback_data: "sub:remove:5" }, { text: "🚀 Platforma", web_app: { url: "https://x.test" } }, { text: "10s", callback_data: "t" }]] },
  };
  const copy = structuredClone(payload);
  const upgraded = withPremiumEmoji(payload, REGISTRY)!;
  assert.equal(upgraded.text, `<tg-emoji emoji-id="${id("✅")}">✅</tg-emoji> <b>Tayyor</b> <code>✅</code>`);
  assert.deepEqual(upgraded.reply_markup!.inline_keyboard, [[
    { text: "O‘chirish", callback_data: "sub:remove:5", icon_custom_emoji_id: id("🗑️") },
    { text: "Platforma", web_app: { url: "https://x.test" }, icon_custom_emoji_id: id("🚀") },
    { text: "10s", callback_data: "t" },
  ]]);
  assert.deepEqual(payload, copy);
});

test("a message without parse_mode is escaped before it becomes HTML", () => {
  assert.equal(withPremiumEmoji({ text: "✅ a < b & c" }, REGISTRY)!.text, `<tg-emoji emoji-id="${id("✅")}">✅</tg-emoji> a &lt; b &amp; c`);
});

test("fallback: other errors are not re-sent, a 400 is sent once more plainly and pauses premium", async (t) => {
  const calls: any[] = [];
  let reply: (body: any) => any = () => ({ ok: true, result: { message_id: 1, entities: [{ type: "custom_emoji" }] } });
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (isLookup(url)) return Response.json({ ok: true, result: stickers() });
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

test("a message whose premium emoji were stripped is delivered once, never repeated", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { sendMessage: send } = await import("../src/lib/telegram.ts?stripped" as string) as typeof import("../src/lib/telegram.ts");
  let sent = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (isLookup(url)) return Response.json({ ok: true, result: stickers() });
    sent++;
    return Response.json({ ok: true, result: { message_id: 1, entities: [] } });
  });
  await send(1, "✅ Salom");
  assert.equal(sent, 1);
});

test("/emoji reports valid and failing IDs to a super admin only", async (t) => {
  const { handleEmojiCheck } = await import("../src/history/emoji-check.ts");
  let sent: any[] = [];
  let known = stickers();
  let entities: any[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (isLookup(url)) return Response.json({ ok: true, result: known });
    const body = JSON.parse(String(init.body));
    sent.push(body);
    return Response.json({ ok: true, result: { message_id: 1, entities, reply_markup: body.reply_markup } });
  });
  const message = (userId: number) => ({ chat: { type: "private", id: userId }, from: { id: userId }, text: "/emoji" });
  assert.equal(await handleEmojiCheck(message(200)), false);
  assert.equal(sent.length, 0);

  entities = known.map((sticker) => ({ ...sticker }));
  assert.equal(await handleEmojiCheck(message(100)), true);
  assert.deepEqual(sent.map((item) => item.chat_id), [100, 100]);
  assert.equal(new Set(sent[0].text.match(/emoji-id="\d+"/g)).size, 30);
  assert.deepEqual(sent[0].reply_markup.inline_keyboard, [[{ text: "Admin menyusi", callback_data: "sub:menu", icon_custom_emoji_id: id("⚙️") }]]);
  assert.match(sent[1].text, /Haqiqiy ID: 30\/30\nIshlamayotgan ID: 0\nXabarda ko‘ringan: 30\/30\nTugma ikonkasi: qabul qilindi/);

  sent = []; known = stickers().slice(1); entities = [];
  await handleEmojiCheck(message(100));
  assert.match(sent[1].text, /olib tashladi/);
  assert.match(sent[1].text, /Haqiqiy ID: 29\/30\nIshlamayotgan ID: 1\n🏛️ 5359778044745622115 · Ark Education \| Tarix/u);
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

test("the bot writes only registered emoji, apart from the three quiz medals", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  for (const dir of ["../api/", "../src/"]) {
    const base = new URL(dir, import.meta.url);
    for (const file of (await readdir(base, { recursive: true })).filter((name) => name.endsWith(".ts"))) {
      const source = await readFile(new URL(file, base), "utf8");
      for (const [emoji] of source.matchAll(/\p{Extended_Pictographic}/gu)) assert.ok(id(emoji) || "🥇🥈🥉".includes(emoji), `${file}: ${emoji}`);
      // Labelled buttons: a registered emoji first, and never a second one.
      for (const [, label] of source.matchAll(/text: ["`]([^"`]+)["`], (?:callback_data|web_app|url):/g)) {
        const found = label.match(/\p{Extended_Pictographic}/gu) ?? [];
        if (label === "Keyingi" || /^\$?\{?n\}?/.test(label)) continue;
        assert.equal(found.length, 1, `${file}: ${label}`);
        assert.ok(label.startsWith(found[0]), `${file}: ${label}`);
      }
    }
  }
});
