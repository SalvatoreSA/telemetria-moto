#!/usr/bin/env python3
"""La colonna del reel da un brano vero: <lavoro>/reel/brano.wav (un file del proprietario: mai nel repository) → <lavoro>/reel/musica.wav
  brano intero:  python3 brano.py --bpm 97.74 --colpo 38.2      colpo = il secondo del brano che deve cadere sul primo taglio
  pezzo corto:   lo stesso con --giro 2                         ripete due battute, unite sulla stessa battuta
Il brano non si tocca: si porta solo al tempo dei tagli (97,5 battute al minuto), come girando appena più piano un disco."""
import argparse, os, tempfile, numpy as np
from scipy.io import wavfile
p = argparse.ArgumentParser(); p.add_argument('--bpm', type=float, required=True); p.add_argument('--colpo', type=float, required=True); p.add_argument('--giro', type=int, default=0)
a = p.parse_args(); D = os.path.join(os.environ.get('LAVORO') or os.path.join(tempfile.gettempdir(), 'piega-video'), 'reel')
SR, y = wavfile.read(D + '/brano.wav'); y = y.astype(float) / 32768; y = y if y.ndim == 2 else np.stack([y, y], 1)
BAR = 240 / 97.5; TOT = 17 * BAR; v = 97.5 / a.bpm; u = np.arange(int(TOT * SR)) / SR          # u: secondi del video
leggi = lambda t: np.stack([np.interp(t * SR, np.arange(len(y)), y[:, c], 0, 0) for c in (0, 1)], 1)
t = a.colpo + (u - BAR) * v                                                                     # t: secondi del brano
if a.giro:
    L = a.giro * 240 / a.bpm; F = min(.03, len(y) / SR - L - .002); assert F > .004, 'il pezzo è più corto del giro'
    s = len(y) / SR - L - .001; k = (t - s) % L; w = np.clip((k - (L - F)) / F, 0, 1)[:, None]    # negli ultimi 30 ms entra l'inizio del giro dopo
    o = leggi(s + k) * np.cos(w * np.pi / 2) + leggi(s + k - L) * np.sin(w * np.pi / 2)
else: o = leggi(t)
o *= np.minimum(1, u / .01)[:, None] * np.clip((TOT - u) / .9, 0, 1)[:, None] ** .7
wavfile.write(D + '/musica.wav', SR, (np.clip(o * .9, -1, 1) * 32767).astype(np.int16)); print('musica.wav', round(TOT, 2), 's')
