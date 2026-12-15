// Il creatore di un gruppo imposta una nuova password per un membro che l'ha dimenticata,
// solo se il membro gliel'ha permesso nella pagina del gruppo. Il membro riceve una notifica.
import { createClient } from "npm:@supabase/supabase-js@2";
import { cors, json } from "../_shared/cors.ts";
import { caller, deliver } from "../_shared/push.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const me = await caller(admin, req);
    if (!me) return json({ error: "not_authenticated" }, 401);
    const { user_id, password } = await req.json();
    if (typeof password !== "string" || password.length < 6) return json({ error: "weak_password" }, 400);
    if (typeof user_id !== "string" || user_id === me) return json({ error: "use_settings" }, 400);
    const { data: owned } = await admin.from("groups").select("id, name").eq("owner_id", me);
    const gids = (owned ?? []).map((g) => g.id);
    if (!gids.length) return json({ error: "forbidden" }, 403);
    const { data: m } = await admin.from("group_members").select("group_id")
      .eq("user_id", user_id).eq("allow_reset", true).in("group_id", gids).limit(1);
    if (!m?.length) return json({ error: "forbidden" }, 403);
    const { error } = await admin.auth.admin.updateUserById(user_id, { password });
    if (error) return json({ error: error.message }, 400);
    const who = (await admin.from("profiles").select("display_name").eq("id", me).single()).data?.display_name ?? "Il creatore del gruppo";
    const group = owned!.find((g) => g.id === m[0].group_id)?.name ?? "";
    await deliver(admin, [user_id], { kind: "account", title: "La tua password è stata cambiata",
      body: `${who}, creatore del gruppo «${group}», ti ha impostato una nuova password. Se non l'hai chiesto tu, cambiala subito e togli il permesso nella pagina del gruppo.`,
      url: "#/impostazioni" }).catch(() => {});
    return json({ ok: true });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
