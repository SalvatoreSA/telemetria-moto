# Che cosa mostra il telefono in ogni fotogramma dell'aggancio: secondi dalla corda della curva (null finché non è inquadrato) → <lavoro>/schermo.json
import json, os, sys; sys.argv = [sys.argv[0], 'h'] + sys.argv[1:]
import telefono as t
CORDA = 24; json.dump([None if (s := float(t.corsa(min(i / 30, t.FINE)))) <= 69 or (t.prove and i not in [round(p * 30) for p in t.prove]) else round((s - CORDA) / 29.97, 4) for i in range(round(t.FINE * 30))], open(t.L + '/schermo.json', 'w'))
print('aggancio', round(t.FINE, 2), 's; telefono a', round(t.T1, 2), 's, numero a', round(t.T2, 2), 's')
