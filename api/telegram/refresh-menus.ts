import { getEnv } from "../../src/config/env.ts";
import { buildWebAppMenuButton } from "../../src/history/web-app-menu.ts";
import { dbSelect } from "../../src/lib/supabase.ts";
import { enableWebAppMenuForChat, telegram } from "../../src/lib/telegram.ts";

const PAGE = 150;
const PARALLEL = 10;

/**
 * Renames the permanent menu button in chats that already have a Web App button. Access is never
 * granted or removed (a "commands" menu stays as it is) and no message is sent. Dry run by default.
 */
export default async function handler(req: any, res: any) {
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  const env = getEnv();
  if (!env.SETUP_SECRET || String(req.headers.authorization || "") !== `Bearer ${env.SETUP_SECRET}`) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }
  const query = new URL(req.url || "/", "https://localhost").searchParams;
  const apply = query.get("apply") === "1";
  const after = Number(query.get("after") ?? 0);
  if (!Number.isSafeInteger(after) || after < 0) return res.status(400).json({ ok: false, error: "Invalid after" });

  const target = buildWebAppMenuButton(env.WEB_APP_URL);
  const users = await dbSelect<{ telegram_user_id: number }>("history_users", {
    select: "telegram_user_id", is_active: "eq.true", telegram_user_id: `gt.${after}`,
    order: "telegram_user_id.asc", limit: String(PAGE),
  });
  const counts = { checked: 0, outdated: 0, updated: 0, failed: 0 };
  const refresh = async (chatId: number) => {
    counts.checked++;
    try {
      const current = await telegram<{ type: string; text?: string }>("getChatMenuButton", { chat_id: chatId });
      if (current.type !== "web_app" || current.text === target.text) return;
      counts.outdated++;
      if (!apply) return;
      await enableWebAppMenuForChat(chatId);
      counts.updated++;
    } catch {
      counts.failed++;
    }
  };
  for (let i = 0; i < users.length; i += PARALLEL) {
    await Promise.all(users.slice(i, i + PARALLEL).map((user) => refresh(Number(user.telegram_user_id))));
  }
  const next = users.length === PAGE ? Number(users.at(-1)!.telegram_user_id) : null;
  return res.status(200).json({ ok: true, applied: apply, ...counts, next });
}
