// Il creatore di un gruppo imposta una nuova password per un membro che l'ha dimenticata.
import { createClient } from "npm:@supabase/supabase-js@2";
import { cors, json } from "../_shared/cors.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const me = token ? (await admin.auth.getUser(token)).data.user?.id : null;
    if (!me) return json({ error: "not_authenticated" }, 401);
    const { user_id, password } = await req.json();
    if (typeof password !== "string" || password.length < 6) return json({ error: "weak_password" }, 400);
    if (user_id === me) return json({ error: "use_settings" }, 400);
    const { data: owned } = await admin.from("groups").select("id").eq("owner_id", me);
    const gids = (owned ?? []).map((g) => g.id);
    if (!gids.length) return json({ error: "forbidden" }, 403);
    const { data: m } = await admin.from("group_members").select("user_id").eq("user_id", user_id).in("group_id", gids).limit(1);
    if (!m?.length) return json({ error: "forbidden" }, 403);
    const { error } = await admin.auth.admin.updateUserById(user_id, { password });
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
