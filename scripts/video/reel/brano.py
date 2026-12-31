#!/usr/bin/env python3
"""La colonna del reel da un brano vero: file del proprietario in <lavoro>/reel/ (mai nel repository) → <lavoro>/reel/musica.wav
  python3 brano.py --bpm 98.25 file.wav:3.874:16[:dB] …     da quale secondo parte e per quanti colpi (128 in tutto = 32 battute)
Più pezzi si attaccano sul colpo. Il brano non si rielabora: si porta solo al tempo dei tagli (97,5 al minuto), come un disco girato appena più piano."""
import argparse, os, tempfile, numpy as np
from scipy.io import wavfile
p = argparse.ArgumentParser(); p.add_argument('--bpm', type=float, required=True); p.add_argument('pezzi', nargs='+'); a = p.parse_args()
D = os.path.join(os.environ.get('LAVORO') or os.path.join(tempfile.gettempdir(), 'piega-video'), 'reel'); SR = 48000; COLPO = 60 / 97.5; N = 128; TOT = N * COLPO
PRIMA, F = .008, .012                                         # si passa al pezzo nuovo 8 ms prima del colpo, in 12 ms: l'attacco resta intero
o = np.zeros((int(TOT * SR), 2)); u = np.arange(len(o)) / SR; c = 0
for i, q in enumerate(a.pezzi):
    f, s, n, *g = q.split(':'); s = float(s); n = int(n); sr, y = wavfile.read(f'{D}/{f}'); y = y / 32768.; y = y if y.ndim == 2 else np.stack([y, y], 1)
    da, al = c * COLPO - PRIMA, (c + n) * COLPO - PRIMA; t = s + (u - c * COLPO) * 97.5 / a.bpm
    if s + n * 60 / a.bpm > len(y) / sr + .01: raise SystemExit(f'{q}: il file finisce prima ({len(y) / sr:.2f} s)')
    w = np.ones(len(u)) if not i else np.clip((u - da) / F, 0, 1)
    if c + n < N: w = np.minimum(w, np.clip((al + F - u) / F, 0, 1))
    k = 10 ** (float(g[0]) / 20) if g else 1
    for j in (0, 1): o[:, j] += np.interp(t * sr, np.arange(len(y)), y[:, j], 0, 0) * np.sin(w * np.pi / 2) * k
    c += n
if c != N: raise SystemExit(f'i colpi sono {c}, ne servono {N}')
o *= (np.minimum(1, u / .01) * np.clip((TOT - u) / .9, 0, 1) ** .7)[:, None]
wavfile.write(D + '/musica.wav', SR, (o / max(1, abs(o).max() / .98) * 32767).astype(np.int16)); print('musica.wav', round(TOT, 2), 's')
