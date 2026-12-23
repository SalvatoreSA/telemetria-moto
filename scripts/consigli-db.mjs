// I consigli di Supabase su sicurezza e prestazioni del database: node scripts/consigli-db.mjs [--tutti]
// Mostra solo quelli nuovi: qui sotto ci sono quelli già guardati, col perché vanno bene così. Un avviso nuovo si
// sistema con una migrazione, oppure si aggiunge qui col suo perché (mai senza averlo letto).
import { execFileSync } from 'node:child_process';

const REF = 'cipomofjapihjneruiqg';
// funzioni security definer chiamabili da chi è entrato: controllano loro chi chiama (auth.uid(), is_admin(), codice o token)
const SIGNED = 'answer_invite bike_look can_join_voice can_view_photo can_view_ride claim_push_subscription delete_my_account get_follow_position get_shared_ride group_preview has_recovery_code is_admin is_group_member is_group_owner join_group my_invites open_session_group roads_info search_public_rides session_group username_taken admin_alerts admin_diag admin_diag_part admin_overview admin_rides admin_users'.split(' ');
// anche senza account: registrazione, giro condiviso col link (moto e foto comprese), «segui», pagina di una strada
const GUEST = 'username_taken get_shared_ride get_follow_position can_view_photo bike_look roads_info'.split(' ');
const KNOWN = {
  authenticated_security_definer_function_executable: SIGNED,
  anon_security_definer_function_executable: GUEST,
  rls_enabled_no_policy: ['admins', 'recovery_codes', 'ride_tracks_backup'],   // nessuno le legge dall'app: solo funzioni e amministrazione
  auth_leaked_password_protection: ['Auth'],                                   // solo nei piani a pagamento
  unused_index: ['group_sessions', 'ride_photos', 'road_reviews'],             // servono a cancellare in fretta un utente: succede di rado
};

const all = process.argv.includes('--tutti'), got = [];
for (const k of ['security', 'performance']) {
  const r = JSON.parse(execFileSync('curl', ['-s', '-m', '60', '-H', 'Authorization: Bearer proxy-injected', `https://api.supabase.com/v1/projects/${REF}/advisors/${k}`], { encoding: 'utf8', maxBuffer: 1 << 26 }));
  if (!r.lints) { console.log(`${k}: ${r.message || 'risposta non capita'}`); process.exit(1); }
  got.push(...r.lints);
}
const what = l => l.metadata?.name || l.metadata?.entity || '', fresh = got.filter(l => all || !KNOWN[l.name]?.includes(what(l)));
for (const l of fresh) console.log(`${l.level.padEnd(5)} ${l.name} · ${what(l)}\n      ${(l.detail || l.description || '').replace(/\s+/g, ' ').replaceAll('\\`', '`').slice(0, 220)}\n      ${l.remediation || ''}`);
console.log(`${fresh.length} ${all ? 'avvisi in tutto' : `nuovi, ${got.length - fresh.length} già guardati (--tutti per vederli)`}`);
process.exit(fresh.length && !all ? 1 : 0);
