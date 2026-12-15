// Crea le notifiche in app e le invia come push.
// Chi chiama deve essere l'autore dell'evento: invito, allarme, uscita o condivisione.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { cors, json } from "../_shared/cors.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT")!, Deno.env.get("VAPID_PUBLIC_KEY")!, Deno.env.get("VAPID_PRIVATE_KEY")!);

type Note = { kind: string; title: string; body: string; url: string };

async function caller(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await admin.auth.getUser(token);
  return data.user?.id ?? null;
}
const nameOf = async (id: string) =>
  (await admin.from("profiles").select("display_name").eq("id", id).single()).data?.display_name ?? "Qualcuno";
async function members(gid: string, except: string) {
  const { data } = await admin.from("group_members").select("user_id").eq("group_id", gid);
  return (data ?? []).map((r) => r.user_id).filter((u) => u !== except);
}

async function deliver(userIds: string[], n: Note) {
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const me = await caller(req);
    if (!me) return json({ error: "not_authenticated" }, 401);
    const b = await req.json();
    const who = await nameOf(me);

    if (b.kind === "invite") {
      const { data: inv } = await admin.from("group_invites").select("*, groups(name)").eq("id", b.id).single();
      if (!inv || inv.inviter_id !== me) return json({ error: "forbidden" }, 403);
      return json(await deliver([inv.invitee_id], { kind: "invite", title: `Invito da ${who}`,
        body: `Ti ha invitato nel gruppo «${inv.groups?.name}».`, url: "#/notifiche" }));
    }
    if (b.kind === "session") {
      const { data: s } = await admin.from("group_sessions").select("*, groups(name)").eq("id", b.id).single();
      if (!s || s.started_by !== me) return json({ error: "forbidden" }, 403);
      return json(await deliver(await members(s.group_id, me), { kind: "session", title: `Uscita: ${s.name}`,
        body: `${who} ha avviato un'uscita del gruppo «${s.groups?.name}».`, url: `#/uscita/${s.id}` }));
    }
    if (b.kind === "alert" || b.kind === "alert_ok") {
      const { data: a } = await admin.from("alerts").select("*").eq("id", b.id).single();
      if (!a || a.user_id !== me) return json({ error: "forbidden" }, 403);
      let to: string[] = [...(a.notify_ids ?? [])];
      if (a.session_id) {
        const { data: s } = await admin.from("group_sessions").select("group_id").eq("id", a.session_id).single();
        if (s) to = to.concat(await members(s.group_id, me));
      }
      const where = a.lat != null ? `https://www.google.com/maps?q=${a.lat},${a.lon}` : "";
      const n = b.kind === "alert"
        ? { kind: "alert", title: `⚠️ Possibile caduta: ${who}`, body: `Il telefono di ${who} ha rilevato un urto e non risponde.${where ? " Tocca per vedere la posizione." : ""}`, url: `#/allarme/${a.id}` }
        : { kind: "alert", title: `${who} sta bene`, body: "L'allarme di caduta è stato chiuso.", url: `#/allarme/${a.id}` };
      return json(await deliver(to.filter((u) => u !== me), n));
    }
    if (b.kind === "share") {
      const { data: r } = await admin.from("rides").select("id, owner_id, title").eq("id", b.id).single();
      if (!r || r.owner_id !== me) return json({ error: "forbidden" }, 403);
      const { data: sh } = await admin.from("ride_shares").select("user_id").eq("ride_id", r.id).in("user_id", b.users ?? []);
      return json(await deliver((sh ?? []).map((x) => x.user_id), { kind: "share", title: `${who} ti ha condiviso un giro`,
        body: r.title, url: `#/giro/${r.id}` }));
    }
    return json({ error: "unknown_kind" }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
