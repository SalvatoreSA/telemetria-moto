// Recupero password senza email, con un codice personale.
//   { action: "create" }  (con accesso) genera un nuovo codice e lo restituisce una volta sola:
//                          nel database resta solo l'impronta. Il codice precedente smette di valere.
//   { action: "reset", username, code, password }  (senza accesso) imposta la nuova password.
//                          5 codici sbagliati bloccano il recupero di quell'account per un'ora.
// Va pubblicata senza verifica del token (--no-verify-jwt): "reset" lo usa chi non ha accesso,
// e "create" il token lo controlla da sé.
import { createClient } from "npm:@supabase/supabase-js@2";
import { cors, json } from "../_shared/cors.ts";
import { caller, deliver } from "../_shared/push.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

// 31 simboli senza quelli che si confondono (0/O, 1/I/L): 16 simboli ≈ 79 bit
const ALPHA = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
function newCode() {
  let s = "";
  while (s.length < 16) {
    for (const x of crypto.getRandomValues(new Uint8Array(32))) {
      if (x < 248 && s.length < 16) s += ALPHA[x % 31];  // 248 = 8·31: niente sbilanciamenti
    }
  }
  return s.match(/.{4}/g)!.join("-");
}
const clean = (c: unknown) => String(c ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
async function hash(uid: string, code: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${uid}:${code}`));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json().catch(() => ({}));

    if (b.action === "create") {
      const me = await caller(admin, req);
      if (!me) return json({ error: "not_authenticated" }, 401);
      const code = newCode();
      const { error } = await admin.from("recovery_codes").upsert({
        user_id: me, code_hash: await hash(me, clean(code)), created_at: new Date().toISOString(),
        failed_attempts: 0, locked_until: null,
      });
      if (error) return json({ error: error.message }, 500);
      return json({ code });
    }

    if (b.action === "reset") {
      const username = String(b.username ?? "").trim(), code = clean(b.code), password = b.password;
      if (typeof password !== "string" || password.length < 6) return json({ error: "weak_password" }, 400);
      if (!username || code.length !== 16) return json({ error: "invalid" }, 400);
      const { data: p } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
      if (!p) return json({ error: "invalid" }, 400);
      const { data: verdict, error: ce } = await admin.rpc("recovery_check", { uid: p.id, candidate: await hash(p.id, code) });
      if (ce) return json({ error: ce.message }, 500);
      if (verdict === "locked") return json({ error: "locked" }, 429);
      if (verdict !== "ok") return json({ error: "invalid" }, 400);
      const { error } = await admin.auth.admin.updateUserById(p.id, { password });
      if (error) return json({ error: error.message }, 400);
      // usato una volta, il codice non vale più: l'app ne fa generare subito un altro
      await admin.from("recovery_codes").delete().eq("user_id", p.id);
      await deliver(admin, [p.id], { kind: "account", title: "Password cambiata con il codice di recupero",
        body: "Se non l'hai fatto tu, cambia la password e genera un nuovo codice nelle impostazioni.", url: "#/impostazioni" }).catch(() => {});
      return json({ ok: true });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
