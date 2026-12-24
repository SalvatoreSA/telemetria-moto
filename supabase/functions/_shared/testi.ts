// I testi degli avvisi, nella lingua di chi li riceve (profiles.lang, la tiene aggiornata l'app). L'app ha i suoi in js/lang/: qui ci sono solo
// le frasi che scrive il server. Una lingua che manca vale l'italiano. Gli altri due avvisi li scrive il database (delete_my_account).
export type Lang = "it" | "en" | "de" | "fr" | "es";
type T = [title: string, body: string];
type P = Record<string, string>;

const TESTI: Record<string, Record<Lang, (p: P) => T>> = {
  invite: {
    it: (p) => [`Invito da ${p.who}`, `Ti ha invitato nel gruppo «${p.group}».`],
    en: (p) => [`Invitation from ${p.who}`, `You have been invited to the group “${p.group}”.`],
    de: (p) => [`Einladung von ${p.who}`, `Du bist in die Gruppe „${p.group}“ eingeladen.`],
    fr: (p) => [`Invitation de ${p.who}`, `Tu es invité dans le groupe «\u00a0${p.group}\u00a0».`],
    es: (p) => [`Invitación de ${p.who}`, `Te ha invitado al grupo «${p.group}».`],
  },
  session: {
    it: (p) => [`Uscita: ${p.name}`, `${p.who} ha avviato un'uscita del gruppo «${p.group}».`],
    en: (p) => [`Group ride: ${p.name}`, `${p.who} has started a ride of the group “${p.group}”.`],
    de: (p) => [`Ausfahrt: ${p.name}`, `${p.who} hat eine Ausfahrt der Gruppe „${p.group}“ gestartet.`],
    fr: (p) => [`Balade\u00a0: ${p.name}`, `${p.who} a lancé une balade du groupe «\u00a0${p.group}\u00a0».`],
    es: (p) => [`Salida: ${p.name}`, `${p.who} ha iniciado una salida del grupo «${p.group}».`],
  },
  alert: {
    it: (p) => [`⚠️ Possibile caduta: ${p.who}`, `Il telefono di ${p.who} ha rilevato un urto e non risponde.${p.where ? " Tocca per vedere la posizione." : ""}`],
    en: (p) => [`⚠️ Possible crash: ${p.who}`, `${p.who}'s phone detected an impact and there is no answer.${p.where ? " Tap to see the location." : ""}`],
    de: (p) => [`⚠️ Möglicher Sturz: ${p.who}`, `Das Telefon von ${p.who} hat einen Aufprall erkannt und antwortet nicht.${p.where ? " Tippe, um den Ort zu sehen." : ""}`],
    fr: (p) => [`⚠️ Chute possible\u00a0: ${p.who}`, `Le téléphone de ${p.who} a détecté un choc et ne répond pas.${p.where ? " Touche pour voir la position." : ""}`],
    es: (p) => [`⚠️ Posible caída: ${p.who}`, `El teléfono de ${p.who} ha detectado un golpe y no responde.${p.where ? " Toca para ver la posición." : ""}`],
  },
  alert_ok: {
    it: (p) => [`${p.who} sta bene`, "L'allarme di caduta è stato chiuso."],
    en: (p) => [`${p.who} is fine`, "The crash alert has been closed."],
    de: (p) => [`${p.who} geht es gut`, "Der Sturzalarm wurde geschlossen."],
    fr: (p) => [`${p.who} va bien`, "L'alerte de chute a été fermée."],
    es: (p) => [`${p.who} está bien`, "La alerta de caída se ha cerrado."],
  },
  share: {
    it: (p) => [`${p.who} ti ha condiviso un giro`, p.title],
    en: (p) => [`${p.who} shared a ride with you`, p.title],
    de: (p) => [`${p.who} hat eine Fahrt mit dir geteilt`, p.title],
    fr: (p) => [`${p.who} a partagé une sortie avec toi`, p.title],
    es: (p) => [`${p.who} ha compartido una ruta contigo`, p.title],
  },
  password: {
    it: (p) => ["La tua password è stata cambiata", `${p.who}, creatore del gruppo «${p.group}», ti ha impostato una nuova password. Se non l'hai chiesto tu, cambiala subito e togli il permesso nella pagina del gruppo.`],
    en: (p) => ["Your password was changed", `${p.who}, who created the group “${p.group}”, set a new password for you. If you did not ask for it, change it now and remove the permission on the group page.`],
    de: (p) => ["Dein Passwort wurde geändert", `${p.who} hat die Gruppe „${p.group}“ erstellt und dir ein neues Passwort gegeben. Wenn du das nicht wolltest, ändere es sofort und nimm die Erlaubnis auf der Gruppenseite zurück.`],
    fr: (p) => ["Ton mot de passe a été changé", `${p.who}, à l'origine du groupe «\u00a0${p.group}\u00a0», t'a défini un nouveau mot de passe. Si tu ne l'as pas demandé, change-le tout de suite et retire l'autorisation sur la page du groupe.`],
    es: (p) => ["Tu contraseña se ha cambiado", `${p.who}, que creó el grupo «${p.group}», te ha puesto una contraseña nueva. Si no lo has pedido tú, cámbiala enseguida y quita el permiso en la página del grupo.`],
  },
  recovered: {
    it: () => ["Password cambiata con il codice di recupero", "Se non l'hai fatto tu, cambia la password e genera un nuovo codice nelle impostazioni."],
    en: () => ["Password changed with the recovery code", "If it was not you, change the password and generate a new code in the settings."],
    de: () => ["Passwort mit dem Wiederherstellungscode geändert", "Wenn du das nicht warst, ändere das Passwort und erzeuge in den Einstellungen einen neuen Code."],
    fr: () => ["Mot de passe changé avec le code de récupération", "Si ce n'est pas toi, change le mot de passe et génère un nouveau code dans les réglages."],
    es: () => ["Contraseña cambiada con el código de recuperación", "Si no has sido tú, cambia la contraseña y genera un código nuevo en los ajustes."],
  },
};
// Chi non ha un nome visibile
const QUALCUNO: Record<Lang, string> = { it: "Qualcuno", en: "Someone", de: "Jemand", fr: "Quelqu'un", es: "Alguien" };

export function testo(key: string, lang: string, p: P): T {
  const l = (lang in QUALCUNO ? lang : "it") as Lang, t = TESTI[key];
  return (t[l] ?? t.it)({ ...p, who: p.who || QUALCUNO[l] });
}
