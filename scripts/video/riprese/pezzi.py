# Le riprese vere pronte per il palco: pezzo, velocità, inquadratura → <lavoro>/scene/<nome>/<h|v>/0001.jpg e indice.json.  python3 pezzi.py [nome…]   (PROVE=1: tre fotogrammi per uno)
import cv2, json, os, sys, numpy as np
from rallenta import intermedio; from copri import copri
L = os.environ['LAVORO']; V = L + '/vero/'; TT = json.load(open(L + '/tempi.json')); PROVE = os.environ.get('PROVE'); FPS0 = 30000 / 1001
S = lambda n: TT['scene'][n]; q = lambda sc, v, k=0: TT['voci'][v][k] - S(sc)[0]                                # istanti nella scena
ease = lambda x: (lambda x: x * x * (3 - 2 * x))(min(1, max(0, x)))
AP = {k: v['sec'] for k, v in json.load(open(L + '/scene/aperture.json')).items()}                                # quanto dura la ripresa che apre una scena
# nome: [(pezzo, primo fotogramma, ultimo, durata in s, { h: (xc0, yc0, largo0, xc1, yc1, largo1), v: … })]  in punti del 4K (3840×1608); xc, yc = centro; h è 16:9, v è 9:16
def scene():
    a, b, c = 0, q('cruscotto', 'v2b') - .2, max(q('cruscotto', 'v2c') - .1, S('cruscotto')[1] - S('cruscotto')[0] - 2.5); fine = S('cruscotto')[1] - S('cruscotto')[0]; sp = q('fantasma', 'v3c') - .15; g2, g3 = q('gruppo', 'v8b') - .1, q('gruppo', 'v8c') - .1; gf = S('gruppo')[1] - S('gruppo')[0]
    return {
        'strada': [('lago', 1, None, b - a, dict(h=(2230, 804, 2859, 2290, 804, 2859), v=(1830, 804, 904, 1900, 804, 904))), ('albero', 8, None, c - b, dict(h=(2130, 804, 2859, 2230, 804, 2859), v=(1880, 804, 904, 2010, 804, 904))), ('riva', 1, None, fine - c, dict(h=(2290, 804, 2859, 2380, 804, 2859), v=(1800, 804, 904, 1880, 804, 904)))],
        'specchio': [('specchio', 1, 56, S('fantasma')[1] - S('fantasma')[0] - sp, dict(h=(2060, 804, 2859, 2270, 830, 2560), v=(1600, 804, 904, 1790, 840, 830)))],
        'benzina': [('benzina', 22, None, AP['alto'], dict(h=(2300, 804, 2859, 2180, 804, 2859), v=(1500, 804, 904, 1420, 804, 904)))],
        'fronde': [('fronde', 1, None, AP['strade'], dict(h=(1900, 804, 2859, 1900, 804, 2859), v=(1980, 804, 904, 1900, 804, 904)))],
        'compagno': [('compagno', 1, None, min(2.8, g2 - .8), dict(h=(2330, 804, 2859, 2330, 804, 2859), v=(2110, 804, 904, 2080, 804, 904))), ('pini', 1, None, g2 - min(2.8, g2 - .8), dict(h=(2280, 804, 2859, 2240, 804, 2859), v=(1960, 804, 904, 1940, 804, 904)))],
        'notte': [('notte', 1, None, gf - g3, dict(h=(1990, 690, 2430, 2060, 690, 2430), v=(1600, 690, 776, 1640, 690, 776)))],
        'sole': [('sole', max(1, 99 - round(AP['fine'] * 30)), None, AP['fine'], dict(h=(1930, 804, 2859, 1930, 804, 2859), v=(1600, 804, 904, 1560, 804, 904)))],
    }
class Pezzo:                                                       # legge il 4K in fila, un fotogramma dopo l'altro; quelli in mezzo li inventa la rete
    def __init__(s, n): s.n = n; s.c = cv2.VideoCapture(f'{V}pezzi/{n}.mp4'); s.N = int(s.c.get(cv2.CAP_PROP_FRAME_COUNT)); s.M = {}; s.k = 0
    def intero(s, i):
        i = min(max(i, 1), s.N)
        while s.k < i: ok, f = s.c.read(); s.k += 1; s.M[s.k] = f; s.M.pop(s.k - 4, None)
        return s.M[i]
    def a(s, x, scarto=.12):
        i = int(np.floor(x + 1e-6)); u = x - i
        if u < scarto: return s.intero(i)
        if u > 1 - scarto: return s.intero(i + 1)
        n = f'{V}cache/{s.n}-{i:04d}-{round(u * 24):02d}.jpg'
        if not os.path.exists(n): os.makedirs(V + 'cache', exist_ok=True); r = lambda f: cv2.resize(f, (2880, 1206), interpolation=cv2.INTER_AREA); cv2.imwrite(n, intermedio(r(s.intero(i)), r(s.intero(i + 1)), u), [cv2.IMWRITE_JPEG_QUALITY, 97])
        return cv2.imread(n)
def taglia(im, f, r):
    W, H = (1920, 1080) if f == 'h' else (1080, 1920); xc, yc, w = r; k = im.shape[1] / 3840; h = w * H / W; x0 = min(max(xc - w / 2, 0), 3840 - w); y0 = min(max(yc - h / 2, 0), 1608 - h); g = W / (w * k)
    if g < .72: im = cv2.GaussianBlur(im, (0, 0), .45 / g)
    return cv2.warpAffine(im, np.float32([[g, 0, -x0 * k * g], [0, g, -y0 * k * g]]), (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
if __name__ == '__main__':
    ind = f'{L}/scene/indice.json'; T = scene()
    for nome in sys.argv[1:] or T:
        n = 0; tot = sum(round(p[3] * 30) for p in T[nome]); [os.makedirs(f'{L}/scene/{nome}/{f}', exist_ok=True) for f in 'hv']; inv = 0
        for pz, a, b, dur, R in T[nome]:
            P = Pezzo(pz); b = b or P.N; m = round(dur * 30); v = min(FPS0 / 30, (b - a) / max(1, m - 1))                     # a velocità vera, o più piano se il pezzo è corto
            for j in range(m):
                n += 1
                if PROVE and j not in (0, m // 2, m - 1) or j < m * float(os.environ.get('DA', 0)): continue
                x = a + j * v; im = P.a(x if v < .97 else round(x)); inv += im.shape[1] < 3840; im = copri(im, pz, x); u = j / max(1, m - 1)
                for f in 'hv': r = R[f]; cv2.imwrite(f'{L}/scene/{nome}/{f}/{n:04d}.jpg', taglia(im, f, [r[c] + (r[c + 3] - r[c]) * ease(u) for c in range(3)]), [cv2.IMWRITE_JPEG_QUALITY, 94])
            print(f'{nome}: {pz} {a}-{b}, {dur:.2f} s a {v * 30 / FPS0:.2f}x', flush=True)
        if not PROVE: d = json.load(open(ind)) if os.path.exists(ind) else {}; d[nome] = dict(n=n, fps=30); json.dump(d, open(ind, 'w'))
        print(nome, n, 'fotogrammi,', inv, 'inventati', flush=True)
