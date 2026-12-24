# Ark Education | Tarix — Telegram bot

Telegram history quiz bot for `@ark_tarix_quiz_bot`.

## What it does

- Admin sends quiz text privately to the bot.
- Bot validates and previews A/B/C/D questions.
- Admin selects a registered Telegram group and timer (10/15/20/30/45/60 sec).
- Bot sends native Telegram quiz polls one by one.
- Polls close automatically; the next question starts automatically.
- Student answers, score, speed bonus, leaderboard and analytics are saved in Supabase.
- Other existing database tables are untouched; this app uses only `history_*` tables.

## Quiz input

```text
Quiz: Amir Temur

1. Amir Temur qachon tug‘ilgan?
A) 1336
B) 1338
C) 1340
D) 1342
Javob: A
```

You can send `/newquiz`, or simply send text beginning with `Quiz:`.

## Group setup

1. Add the bot to the Telegram group.
2. Make sure the bot can send polls/messages.
3. An admin sends `/registergroup` inside the group.
4. The group then appears in the bot's private admin menu.

## Environment variables

```text
TELEGRAM_BOT_TOKEN=
ADMIN_TELEGRAM_IDS=
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
TELEGRAM_WEBHOOK_SECRET=
SETUP_SECRET=
```

Never commit real values. `ADMIN_TELEGRAM_IDS` is a comma-separated list of numeric Telegram user IDs. Before admin is configured, `/id` in a private chat returns your numeric ID.

## Webhook setup

After deployment, call:

```text
POST https://YOUR_DOMAIN/api/telegram/setup
Authorization: Bearer <SETUP_SECRET>
```

This registers `/api/telegram/webhook` with Telegram and subscribes to messages, callback queries, polls and poll answers.

## Premium custom emoji

The owner chose 30 custom emoji. They live in one registry, `PREMIUM_EMOJI` in
`src/lib/telegram-premium-emoji.ts` (emoji, string ID, meaning). Messages are written with those ordinary
emoji; `sendMessage` turns them into `<tg-emoji>` in text and `icon_custom_emoji_id` on inline buttons.

- Once per server instance `getCustomEmojiStickers` confirms the IDs. An ID Telegram does not know keeps its
  ordinary emoji. If the check fails, all messages use ordinary emoji and the check repeats after 10 minutes.
- Only a 400 answer, which proves nothing was delivered, is re-sent with ordinary emoji. Timeouts, 403, 429 and
  messages delivered without their icons are never sent twice.
- Telegram allows custom emoji in ordinary chats only while the **owner of the bot has Telegram Premium**.
- A new emoji in a message must first be added to the registry; a test enforces this. The only exceptions are
  the medals 🥇🥈🥉 in group quiz results.

A super admin can send `/emoji` to the bot. It sends a sample to that admin only and reports how many IDs are
valid, which are not, and how many icons Telegram really kept.

## Refreshing the menu button of existing users

Telegram stores the menu button per chat, so a renamed button reaches an existing user only when it
is set again. The endpoint changes only chats that already have a Web App button and sends no message:

```text
POST https://YOUR_DOMAIN/api/telegram/refresh-menus            (dry run)
POST https://YOUR_DOMAIN/api/telegram/refresh-menus?apply=1
Authorization: Bearer <SETUP_SECRET>
```

If the response contains `next`, repeat with `&after=<next>`.

## Local verification

```bash
npm test
```

The project intentionally has no runtime npm dependencies; it uses Node `fetch`, Vercel Functions, Telegram Bot API and Supabase PostgREST.

## Database

Migration: `supabase/migrations/20260915_history_quiz_bot.sql`

Tables:

- `history_quizzes`
- `history_questions`
- `history_groups`
- `history_sessions`
- `history_players`
- `history_answers`
- `history_results`
- `history_bot_state`
