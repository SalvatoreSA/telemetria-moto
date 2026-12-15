// Notifiche in app + push, usate da tutte le funzioni.
import webpush from "npm:web-push@3.6.7";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT")!, Deno.env.get("VAPID_PUBLIC_KEY")!, Deno.env.get("VAPID_PRIVATE_KEY")!);

export type Note = { kind: string; title: string; body: string; url: string };

export async function deliver(admin: SupabaseClient, userIds: string[], n: Note) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return { notified: 0, pushed: 0 };
  await admin.from("notifications").insert(ids.map((user_id) => ({ user_id, ...n })));
  const { data: subs } = await admin.from("push_subscriptions").select("*").in("user_id", ids);
  const payload = JSON.stringify(n);
  let pushed = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
        { TTL: n.kind === "alert" ? 3600 : 86400, urgency: n.kind === "alert" ? "high" : "normal" });
      pushed++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("id", s.id);
    }
  }));
  return { notified: ids.length, pushed };
}

// Chi chiama: l'utente del token, se valido.
export async function caller(admin: SupabaseClient, req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await admin.auth.getUser(token);
  return data.user?.id ?? null;
}
