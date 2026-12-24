// Le parole del coach: i numeri li fa js/coach.js, qui diventano frasi. Parla un telemetrista: prima il numero, poi che cosa vuol dire, poi
// che cosa fare. Niente complimenti e niente prediche. Le frasi stanno intere in $t (js/i18n.js): così si traducono intere.
import { $t, LOCALE } from './i18n.js';
import { fmt1, fmt2, fmtInt, curvesText } from './ui.js';
import { SKILLS } from './coach.js';

const percent = new Intl.NumberFormat(LOCALE, { style: 'percent' }), pc = v => percent.format(v);      // «50%» o «50 %», come si usa nella lingua
// Il valore dell'indicatore, con la sua unità
export const val = (key, v) => (v == null ? '–' : key === 'frenata' ? `${fmt2(v)} G` : pc(v));

// Ogni abilità: nome, che cosa conta il numero nella riga (unit), dove si è e dove si vuole arrivare (aim), la frase quando va bene, quella
// quando limita, che cosa si guarda, perché conta, e tre modi di allenarla: si parte dal primo, e se dopo quattro giri non si muove niente si
// passa al successivo.
export const SAY = {
  correzione: {
    name: $t('Velocità d\'ingresso'), unit: $t('curve in cui rallenti di nuovo'), aim: (a, g) => $t`Rallenti di nuovo nel ${a} delle curve. L'obiettivo è ${g}.`,
    good: (k, n) => (k ? $t`Arrivi con la velocità giusta: a moto già piegata rallenti di nuovo solo in ${k} curve su ${n}.` : $t`Arrivi con la velocità giusta: a moto già piegata non rallenti mai di nuovo, su ${n} curve.`),
    bad: (k, n) => (k === 1 ? $t`In una curva su ${n} rallenti di nuovo quando sei già piegato.` : $t`In ${k} curve su ${n} rallenti di nuovo quando sei già piegato.`),
    what: $t('Un secondo rallentamento, da 0,15 G in su, quando la moto è già scesa in piega e il primo era finito.'),
    why: $t('Sei entrato più forte di quanto volevi, o guardavi troppo vicino. A moto piegata la gomma davanti ha meno da dare: la velocità conviene toglierla prima.'),
    ways: [
      [$t('Scegli la velocità da dritto'), $t('Togli 3 o 4 km/h in più prima di piegare, poi non toccare più il freno fino all\'uscita. Quello che perdi entrando lo riprendi aprendo prima.')],
      [$t('Guarda la fine della curva'), $t('Quando lasci il freno gli occhi devono già stare sul punto più lontano che vedi, non sull\'asfalto davanti alla ruota. Se la curva si stringe te ne accorgi in tempo.')],
      [$t('Piega mezzo secondo più tardi'), $t('Entra largo e aspetta. Vedi di più della curva, la chiudi con una piega sola e non resta niente da correggere.')],
    ],
  },
  linea: {
    name: $t('Linea'), unit: $t('curve in cui la correggi'), aim: (a, g) => $t`La correggi nel ${a} delle curve. L'obiettivo è ${g}.`,
    good: (k, n) => (k ? $t`Tieni la piega ferma: la correggi solo in ${k} curve su ${n}.` : $t`Tieni la piega ferma: su ${n} curve non la correggi mai.`),
    bad: (k, n) => (k === 1 ? $t`In una curva su ${n} rialzi la moto di oltre 5° e poi la rimetti giù.` : $t`In ${k} curve su ${n} rialzi la moto di oltre 5° e poi la rimetti giù.`),
    what: $t('Le curve in cui, una volta giù, la moto si rialza di più di 5° e poi torna a piegare.'),
    why: $t('Ogni correzione sposta la moto e il peso: non si assesta mai, e tu lavori il doppio. A volte è la strada, con una curva a due raggi: per questo conta quante volte succede, non una curva sola.'),
    ways: [
      [$t('Una piega sola'), $t('Scegli l\'angolo mentre scendi e tienilo finché non vedi l\'uscita. Se ti trovi troppo stretto non rialzare: un filo di gas e la moto si allarga da sola.')],
      [$t('Comincia a piegare più tardi'), $t('Chi piega presto a metà curva è troppo stretto e deve rialzare. Porta la moto più avanti da dritta, poi giù con decisione.')],
      [$t('Segui il punto di fuga'), $t('È dove i due bordi della strada si toccano. Se si allontana la curva si apre, e puoi cominciare a rialzare. Se resta fermo la curva continua: tieni la piega.')],
    ],
  },
  freno: {
    name: $t('Freno a moto piegata'), unit: $t('frenate ancora forti oltre 18°'), aim: (a, g) => $t`Freni ancora forte oltre 18° nel ${a} delle frenate. L'obiettivo è ${g}.`,
    good: (k, n) => (k ? $t`Quando la moto è molto piegata il freno l'hai quasi sempre lasciato: resta forte in ${k} frenate su ${n}.` : $t`Quando la moto è molto piegata il freno l'hai già lasciato, in tutte e ${n} le frenate.`),
    bad: (k, n) => (k === 1 ? $t`In una frenata su ${n} freni ancora forte oltre i 18° di piega.` : $t`In ${k} frenate su ${n} freni ancora forte oltre i 18° di piega.`),
    what: $t('Le frenate vere, da 0,3 G in su, in cui la forza è ancora quella quando la moto ha già passato i 18° di piega.'),
    why: $t('Freno e piega si dividono la stessa aderenza: quando una sale, l\'altra deve scendere. Portarne un po\' in piega è tecnica, portarne tanto lascia poco margine alla gomma davanti.'),
    ways: [
      [$t('Lascia mentre scendi'), $t('La leva torna su alla stessa velocità con cui la moto va giù: a metà discesa sei a metà freno, in fondo sei a zero.')],
      [$t('Comincia dieci metri prima'), $t('Stessa forza, solo anticipata. Arrivi al punto in cui pieghi con meno velocità da togliere.')],
      [$t('Contala'), $t('Uno, freno pieno. Due, metà. Tre, niente, e al tre la moto è giù.')],
    ],
  },
  gas: {
    name: $t('Gas in percorrenza'), unit: $t('del tempo in piega a gas chiuso'), aim: (a, g) => $t`Gas chiuso per il ${a} della percorrenza. L'obiettivo è ${g}.`,
    good: (k, n, v) => $t`In percorrenza il gas non resta chiuso: ${pc(v)} del tempo.`,
    bad: (k, n, v) => $t`In percorrenza tieni il gas chiuso per il ${pc(v)} del tempo.`,
    what: $t('Quanta parte della percorrenza, da quando la moto è giù a quando si rialza, passi rallentando.'),
    why: $t('A gas chiuso la moto continua a rallentare, si carica davanti e chiude la curva da sola. Un filo di gas la tiene alla stessa velocità, ferma sulle sospensioni e sulla linea che hai scelto.'),
    ways: [
      [$t('Il filo di gas'), $t('Appena la moto smette di scendere apri quel tanto che basta a non rallentare più. Non devi accelerare: devi sentire sparire il freno motore.')],
      [$t('Una marcia in più'), $t('Col motore più basso di giri il gas chiuso frena meno, e il primo filo è più dolce da dare.')],
      [$t('Entra 3 km/h più piano'), $t('Se il gas resta chiuso perché vai già troppo forte, il lavoro da fare è prima della curva. Entra più piano e apri subito.')],
    ],
  },
  uscita: {
    name: $t('Gas in uscita'), unit: $t('curve in cui apri prima di rialzarla'), aim: (a, g) => $t`Apri prima di rialzarla nel ${a} delle curve. L'obiettivo è ${g}.`,
    good: (k, n) => $t`Riapri il gas prima di rialzare la moto: in ${k} curve su ${n}.`,
    bad: (k, n) => (n - k === 1 ? $t`In una curva su ${n} riapri il gas solo quando la moto è già risalita.` : $t`In ${n - k} curve su ${n} riapri il gas solo quando la moto è già risalita.`),
    what: $t('Se il gas si riapre prima o dopo che la moto comincia a rialzarsi. Contano le curve in cui acceleri: dove non lo fai può essere il traffico.'),
    why: $t('Gas e moto che si raddrizza vanno insieme: è il gas che la rialza. Chi aspetta di essere dritto esce più piano e deve tirarla su a forza di braccia.'),
    ways: [
      [$t('Apri prima di rialzare'), $t('Appena vedi l\'uscita comincia ad aprire, piano, con la moto ancora giù. Poi lascia che sia lei a venire su.')],
      [$t('Un movimento solo'), $t('Da quando apri non richiudi più. Se devi richiudere avevi aperto troppo, o troppo presto: la volta dopo un filo in meno.')],
      [$t('Scegli un punto'), $t('Un palo, un cartello, la fine del guardrail: lì apri. La volta dopo un metro prima.')],
    ],
  },
  frenata: {
    name: $t('Frenata'), unit: $t('di picco, dove perdi almeno 12 km/h'), aim: (a, g) => $t`${a} di picco prima delle curve. L'obiettivo è ${g}.`,
    good: (k, n, v) => $t`Prima delle curve rallenti deciso: ${fmt2(v)} G di picco.`,
    bad: (k, n, v) => $t`Prima delle curve rallenti piano e a lungo: ${fmt2(v)} G di picco.`,
    what: $t('La forza del rallentamento prima delle curve in cui perdi almeno 12 km/h. Il telefono misura quanto rallenti, non che leva usi: sotto 0,35 G può essere quasi tutto freno motore.'),
    why: $t('Una frenata più corta e più decisa ti fa restare più a lungo alla velocità di prima, carica la gomma davanti e ti lascia alla curva con la velocità già scelta.'),
    ways: [
      [$t('Prima carica, poi stringi'), $t('Un attimo di leva leggera, la forcella scende, e solo allora la forza vera. La gomma davanti tiene molto di più quando è già carica.')],
      [$t('Più corta, non più veloce'), $t('Arriva alla curva alla velocità di sempre, ma toglila in meno strada: la forza cresce in fretta e se ne va piano. Comincia da cinque metri, dove vedi tutta la curva.')],
      [$t('Tre volte di fila'), $t('Su un tratto dritto e vuoto, da 60 a 30: ogni volta in meno strada. Nel giro leggi la G di ognuna.')],
    ],
  },
  rilascio: {
    name: $t('Rilascio del freno'), unit: $t('frenate lasciate mentre scendi'), aim: (a, g) => $t`Lasci il freno mentre scendi nel ${a} delle frenate. L'obiettivo è ${g}.`,
    good: (k, n) => $t`Porti il freno nella discesa e lo lasci mentre la moto va giù: in ${k} frenate su ${n}.`,
    bad: (k, n) => (n - k === 1 ? $t`In una frenata su ${n} lasci il freno del tutto prima di piegare.` : $t`In ${n - k} frenate su ${n} lasci il freno del tutto prima di piegare.`),
    what: $t('Nelle frenate vere, da 0,3 G in su, se quando smetti di rallentare la moto è ancora dritta (sotto 5°) o sta già scendendo.'),
    why: $t('L\'ultimo filo di freno tiene bassa la forcella: la moto è più corta e gira con meno sforzo. È il trail braking, e su strada ne basta poco.'),
    ways: [
      [$t('Allunga la coda'), $t('Stessa frenata, ma l\'ultimo filo di leva lascialo andare solo a metà discesa. Leggero come quando vuoi solo accendere lo stop.')],
      [$t('Sulle curve che conosci'), $t('E più piano del solito: qui si allena la mano, non la velocità.')],
      [$t('Due dita, e conta fino a due'), $t('Due dita bastano per la forza che serve, e contare tiene lento il rilascio.')],
    ],
  },
};
export const STATE = { good: $t('Punto forte'), bad: $t('Ti limita'), margin: $t('C\'è margine'), mid: $t('Nella norma'), few: $t('Poche curve') };
// il giudizio come si mostra: in un'abilità che è solo strada da guadagnare un limite si chiama margine
export const stateKey = (key, state) => (state === 'bad' && SKILLS[key].margin ? 'margin' : state);

// La frase di un'abilità in questo giro. Per le quote k su n; per le altre il valore
export function partText(p) {
  const s = SAY[p.key], n = Math.round(p.n), k = Math.round((p.v || 0) * n), up = SKILLS[p.key].up; if (!n) return $t('Nessuna curva in cui guardarlo, in questo giro.');
  const well = p.here === 'good' || (p.here !== 'bad' && (up ? p.v >= SKILLS[p.key].good : p.v <= SKILLS[p.key].good));
  return (well ? s.good : s.bad)(k, n, p.v);
}

// La prima riga: un punto forte e un limite, o quanto poco si può dire
export function headline(R) {
  if (!R.parts.length || R.n < 8) return R.n ? $t`Solo ${R.n} curve impegnate: i numeri ci sono, per un giudizio ne servono di più.` : $t('In questo giro non ci sono curve abbastanza impegnate da giudicare.');
  const top = f => R.parts.filter(f).sort((a, b) => SKILLS[b.key].w - SKILLS[a.key].w)[0], bad = top(p => p.here === 'bad'), good = top(p => p.here === 'good' && p.n >= 8);
  const out = [good && partText(good), bad && partText(bad)].filter(Boolean);
  if (bad && bad.was != null && bad.key !== 'frenata' && Math.abs(bad.v - bad.was) > 0.15) out.push($t`Di solito ${val(bad.key, bad.was)}.`);
  return out.length ? out.join(' ') : $t`Niente che spicchi, nel bene o nel male, su ${curvesText(R.n)}.`;
}

// L'esercizio: dove si è e dove si vuole arrivare; v è il valore più recente
export const aimText = (now, v) => {
  const a = val(now.key, v), g = val(now.key, now.goal), there = a === g || (SKILLS[now.key].up ? v > now.goal : v < now.goal);      // un giro solo può essere un caso: ne servono due
  return SAY[now.key].aim(a, g) + (there ? ' ' + $t('Ci sei: il prossimo giro lo deve confermare.') : '');
};
// Com'è andato nell'ultimo giro. x: { key, base, goal, v, how }
export function outcome(x) {
  const a = val(x.key, x.base);
  return { done: $t`${SAY[x.key].name}: obiettivo raggiunto, da ${a} a ${val(x.key, x.v)}.`, better: $t`Sta migliorando: eri partito da ${a}.`, same: $t`Per ora non cambia: eri partito da ${a}.`,
    worse: $t`Peggio di quando hai cominciato: eri partito da ${a}.`, few: $t('In questo giro troppo poche curve per vedere se cambia.') }[x.how];
}
export const way = x => SAY[x.key].ways[x.way % SAY[x.key].ways.length];

// Differenze fra destra e sinistra: { key, l, r, d }
export function sideText({ key, l, r, d }) {
  const R = d > 0;
  switch (key) {
    case 'voto': return R ? $t`A destra guidi più pulito: voto ${fmt1(r)}, a sinistra ${fmt1(l)}.` : $t`A sinistra guidi più pulito: voto ${fmt1(l)}, a destra ${fmt1(r)}.`;
    case 'gas': return R ? $t`A destra tieni il gas chiuso più a lungo: ${pc(r)} del tempo contro ${pc(l)}.` : $t`A sinistra tieni il gas chiuso più a lungo: ${pc(l)} del tempo contro ${pc(r)}.`;
    case 'linea': return R ? $t`A destra correggi la linea più spesso: nel ${pc(r)} delle curve contro il ${pc(l)}.` : $t`A sinistra correggi la linea più spesso: nel ${pc(l)} delle curve contro il ${pc(r)}.`;
    case 'uscita': return R ? $t`A sinistra riapri il gas più tardi: prima di rialzarla nel ${pc(l)} delle curve, a destra nel ${pc(r)}.` : $t`A destra riapri il gas più tardi: prima di rialzarla nel ${pc(r)} delle curve, a sinistra nel ${pc(l)}.`;
    case 'discesa': return R ? $t`A sinistra la moto scende più piano: ${fmtInt(l)}° al secondo contro ${fmtInt(r)}°.` : $t`A destra la moto scende più piano: ${fmtInt(r)}° al secondo contro ${fmtInt(l)}°.`;
    case 'piega': return R ? $t`A sinistra pieghi meno: ${fmtInt(l)}° tenuti contro ${fmtInt(r)}°. Può essere la strada: le curve a sinistra sono di solito più larghe.` : $t`A destra pieghi meno: ${fmtInt(r)}° tenuti contro ${fmtInt(l)}°.`;
  }
  return '';
}
export const rhythmText = q => (q.k === 'cold' ? $t`Nei primi dieci minuti guidi meno pulito: voto ${fmt1(q.a)}, poi ${fmt1(q.b)}.` : $t`Nell'ultimo quarto del giro il voto scende da ${fmt1(q.a)} a ${fmt1(q.b)}: stanchezza, o strada diversa.`);
export const KIND = { slow: [$t('Lente'), $t('sotto i 35 km/h')], mid: [$t('Medie'), $t('fra 35 e 60 km/h')], fast: [$t('Veloci'), $t('oltre i 60 km/h')] };

// Che cosa è cambiato fra i giri di prima e gli ultimi: { key, from, to, good }
export function changeText({ key, from, to }) {
  if (key === 'voto') return $t`Voto di guida: da ${fmt1(from)} a ${fmt1(to)}.`;
  if (key === 'discesa') return $t`Discesa in piega: da ${fmtInt(from)}° a ${fmtInt(to)}° al secondo.`;
  if (key === 'esse') return $t`Cambi di piega: da ${fmtInt(from)}° a ${fmtInt(to)}° al secondo.`;
  return $t`${SAY[key].name}: da ${val(key, from)} a ${val(key, to)}.`;
}
