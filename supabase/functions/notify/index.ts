// Crea le notifiche in app e le invia come push.
// Chi chiama deve essere l'autore dell'evento: invito, allarme, uscita o condivisione.
import { createClient } from "npm:@supabase/supabase-js@2";
import { cors, json } from "../_shared/cors.ts";
import { caller as who_, deliver as deliver_, type Note } from "../_shared/push.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const caller = (req: Request) => who_(admin, req);
const deliver = (ids: string[], n: Note) => deliver_(admin, ids, n);

const nameOf = async (id: string) =>
  (await admin.from("profiles").select("display_name").eq("id", id).single()).data?.display_name ?? "Qualcuno";
async function members(gid: string, except: string) {
  const { data } = await admin.from("group_members").select("user_id").eq("group_id", gid);
  return (data ?? []).map((r) => r.user_id).filter((u) => u !== except);
}
// Persone che condividono almeno un gruppo con l'utente: solo loro si possono scegliere per gli avvisi.
async function groupMates(uid: string) {
  const { data: mine } = await admin.from("group_members").select("group_id").eq("user_id", uid);
  const gids = (mine ?? []).map((r) => r.group_id);
  if (!gids.length) return new Set<string>();
  const { data } = await admin.from("group_members").select("user_id").in("group_id", gids);
  return new Set((data ?? []).map((r) => r.user_id as string));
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
      // notify_ids lo scrive il client: senza filtro chiunque potrebbe mandare finti allarmi a chiunque
      const mates = await groupMates(me);
      let to: string[] = (a.notify_ids ?? []).filter((u: string) => mates.has(u));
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
