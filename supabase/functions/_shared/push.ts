// Notifiche in app + push, usate da tutte le funzioni.
import webpush from "npm:web-push@3.6.7";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { testo } from "./testi.ts";

webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT")!, Deno.env.get("VAPID_PUBLIC_KEY")!, Deno.env.get("VAPID_PRIVATE_KEY")!);

// text e p: quale frase di testi.ts e i suoi valori. Ognuno la riceve nella sua lingua.
export type Note = { kind: string; text: string; p: Record<string, string>; url: string };

export async function deliver(admin: SupabaseClient, userIds: string[], n: Note) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return { notified: 0, pushed: 0 };
  // la lingua è un di più: se la lettura non riesce l'avviso parte lo stesso, in italiano
  const [{ data: langs }, { data: subs }] = await Promise.all([
    admin.from("profiles").select("id, lang").in("id", ids),
    admin.from("push_subscriptions").select("*").in("user_id", ids),
  ]);
  const langOf = new Map((langs ?? []).map((r) => [r.id as string, r.lang as string]));
  const note = (id: string) => { const [title, body] = testo(n.text, langOf.get(id) ?? "it", n.p); return { kind: n.kind, title, body, url: n.url }; };
  await admin.from("notifications").insert(ids.map((user_id) => ({ user_id, ...note(user_id) })));
  let pushed = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(note(s.user_id)),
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
