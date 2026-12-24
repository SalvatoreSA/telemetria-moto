# Il cruscotto sullo schermo del telefono ripreso davvero. La luce dello schermo si somma ai riflessi del vetro: il casco di chi guida resta dov'è.
# Serve la posa del telefono fotogramma per fotogramma (vero/pose.npy, vero/mondo.npy). python3 telefono.py h|v [secondi di prova…]
import cv2, json, os, sys, numpy as np
from scipy.interpolate import PchipInterpolator, CubicSpline
from rallenta import intermedio; from copri import copri
L = os.environ['LAVORO']; V = L + '/vero/'; f = sys.argv[1]; prove = [float(x) for x in sys.argv[2:]]; TT = json.load(open(L + '/tempi.json')); cv2.setNumThreads(4)
W0, H0, KS = 2880, 1206, 1.5                                       # lastra di lavoro: tre quarti del 4K; KS: quante volte i 1920 su cui sono prese le misure
z = np.load(V + 'mondo.npy'); F, AR, w = z[0] * 1000, z[1], z[3]; C = np.array([960., 402.]); po = np.load(V + 'pose.npy'); posa = CubicSpline(np.arange(66, 132), po)
a, b = TT['scene']['gancio']; q = lambda v: TT['voci'][v][0] - a; FINE = b - a; T1, T2 = q('v0b') - .05, q('v0c') - .1
corsa = PchipInterpolator([0, 59 / 30, T1, T2 - .22, T2 + .03, FINE], [1, 60, 84, 107.5, 112, 131.2])          # istante del video → fotogramma della ripresa
INS = .055; UV = [INS, INS, AR - INS, 1 - INS]                     # lo schermo dentro il vetro
lin = lambda x: np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4); srgb = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.clip(x, 0, None) ** (1 / 2.4) - .055)
LUT = lin(np.arange(256) / 255).astype(np.float32)
def lastra(i): return cv2.imread(f'{V}q/curvab/{i:04d}.jpg')
def fondo(s):                                                      # i fotogrammi inventati si tengono da parte: servono uguali per i due formati
    i = int(np.floor(s + 1e-6)); u = round((s - i) * 24) / 24
    if u in (0, 1): return lastra(i + int(u))
    n = f'{V}cache/curva-{i:04d}-{round(u * 24):02d}.jpg'
    if not os.path.exists(n): os.makedirs(V + 'cache', exist_ok=True); cv2.imwrite(n, intermedio(lastra(i), lastra(i + 1), u), [cv2.IMWRITE_JPEG_QUALITY, 97])
    return cv2.imread(n)
def su_schermo(x, X, Y):                                           # punto della lastra → coordinate dello schermo (0-1), con la lente raddrizzata
    R, _ = cv2.Rodrigues(np.float64(x[:3])); t = np.float64(x[3:6]); M = np.linalg.inv(np.stack([R[:, 0], R[:, 1], t], 1))
    dx, dy = X / KS - C[0], Y / KS - C[1]; r = np.sqrt(dx * dx + dy * dy) / 960 + 1e-9; k = np.tan(np.minimum(w * r, 1.45)) / (w * r) / F; a, b = dx * k, dy * k
    d = M[2, 0] * a + M[2, 1] * b + M[2, 2]; u = (M[0, 0] * a + M[0, 1] * b + M[0, 2]) / d + AR / 2; v = (M[1, 0] * a + M[1, 1] * b + M[1, 2]) / d + .5; return (u - UV[0]) / (UV[2] - UV[0]), (v - UV[1]) / (UV[3] - UV[1])
MAPPA = {}
def sagoma(sh, sw):                                                # lo schermo ha gli angoli tondi
    if (sh, sw) not in MAPPA: r = .11 * sh; yy, xx = np.mgrid[0:sh, 0:sw]; d = np.hypot(np.maximum(np.abs(xx - sw / 2) - (sw / 2 - r), 0), np.maximum(np.abs(yy - sh / 2) - (sh / 2 - r), 0)); MAPPA[sh, sw] = np.clip(r - d + .5, 0, 1).astype(np.float32)
    return MAPPA[sh, sw]
def avanti(x):                                                     # angoli dello schermo → punti della lastra
    R, _ = cv2.Rodrigues(np.float64(x[:3])); P = np.float64([[UV[0], UV[1]], [UV[2], UV[1]], [UV[2], UV[3]], [UV[0], UV[3]]]) - [AR / 2, .5]; X = np.c_[P, np.zeros(4)] @ R.T + x[3:6]; p = F * X[:, :2] / X[:, 2:]; r = np.hypot(*p.T)[:, None] / 960 + 1e-9; return (C + p * np.arctan(w * r) / (w * r)) * KS
OTT = .26                                                          # quanto resta aperto l'otturatore, in fotogrammi della ripresa
def accendi(im, s, scr, forza):
    sh, sw = scr.shape[:2]; m = sagoma(sh, sw); S = np.dstack([LUT[scr] * m[..., None], m]); q0, q1 = (avanti(posa(np.clip(s + k * OTT, 66, 131))) for k in (-.5, .5)); n = int(np.clip(np.abs(q1 - q0).max() / 1.6, 3, 25)); q = np.vstack([q0, q1])
    x0, y0 = np.maximum(np.floor(q.min(0)) - 40, 0).astype(int); x1, y1 = np.minimum(np.ceil(q.max(0)) + 60, [W0, H0]).astype(int); Y, X = np.mgrid[y0:y1, x0:x1].astype(np.float32); luce = np.zeros((y1 - y0, x1 - x0, 4), np.float32)
    for k in range(n):
        u, v = su_schermo(posa(np.clip(s + (k / (n - 1) - .5) * OTT, 66, 131)), X, Y); mx, my = (u * sw - .5).astype(np.float32), (v * sh - .5).astype(np.float32); bad = (u < -.02) | (u > 1.02) | (v < -.02) | (v > 1.02); mx[bad] = -9; luce += cv2.remap(S, mx, my, cv2.INTER_LINEAR, borderValue=(0, 0, 0, 0)) / n
    T = np.zeros((H0, W0, 4), np.float32); T[y0:y1, x0:x1] = cv2.GaussianBlur(luce, (0, 0), .8); luce, dentro = T[..., :3], T[..., 3:]; P = LUT[im]; al = cv2.resize(cv2.GaussianBlur(cv2.resize(luce, (W0 // 4, H0 // 4), interpolation=cv2.INTER_AREA), (0, 0), 7), (W0, H0))
    tinta = np.array([.93, .97, 1.], np.float32)                   # B G R: appena più calda, come il resto
    out = P * (1 - .3 * forza * dentro) + forza * tinta * (.88 * luce + .11 * al + .003 * dentro); return (np.clip(srgb(out), 0, 1) * 255 + .5).astype(np.uint8)
def ease(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)
def taglia(im, s):
    k = W0 / 3840
    if f == 'h': ww = 1608 * 16 / 9; x0 = 470 * (1 - ease((s - 34) / 46)); A = np.float32([[1920 / (ww * k), 0, -x0 * k * 1920 / (ww * k)], [0, 1080 / H0, 0]]); return cv2.warpAffine(im, A, (1920, 1080), flags=cv2.INTER_AREA if False else cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    e = ease((s - 56) / 27); ww = 1120 + (2240 - 1120) * e; cx = 1560 + (1130 - 1560) * e; x0 = max(0, cx - ww / 2); g = 1080 / (ww * k); h = H0 * g; y0 = 190 + (610 - 190) * e; B = cv2.warpAffine(im, np.float32([[g, 0, -x0 * k * g], [0, g, y0]]), (1080, 1920), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)
    # sopra e sotto l'immagine continua sfocata
    sf = cv2.resize(cv2.GaussianBlur(cv2.resize(B, (108, 192), interpolation=cv2.INTER_AREA), (0, 0), 11), (1080, 1920), interpolation=cv2.INTER_CUBIC).astype(np.float32); y = np.arange(1920, dtype=np.float32); m = np.clip((y - y0) / 46, 0, 1) * np.clip((y0 + h - y) / 46, 0, 1); m = (m * m * (3 - 2 * m))[:, None, None]; bu = 1 - .62 * ease(np.maximum((y0 - y) / 300, (y - y0 - h) / 300))[:, None, None]; return np.clip(B * m + sf * bu * (1 - m), 0, 255).astype(np.uint8)
if __name__ == '__main__':
    N = round(FINE * 30); OUT = f'{L}/scene/gancio/{f}'; os.makedirs(OUT, exist_ok=True); I = [round(t * 30) for t in prove] or range(N); P0 = float(corsa(0)); n = 0
    for i in I:
        if i >= int(os.environ.get('FINO', 10 ** 6)): break
        if i % int(os.environ.get('DI', 1)) != int(os.environ.get('RESTO', 0)): continue
        s = float(corsa(min(i / 30, FINE))); im = copri(fondo(s), 'curva', s); n += 1
        if os.environ.get('FONDI'): continue
        if s > 69:                                                 # acceso una volta, tagliato due: h e v usano la stessa lastra
            k = f'{V}cache/acceso-{i + 1:04d}.jpg'
            if not os.path.exists(k): cv2.imwrite(k, accendi(im, s, cv2.imread(f'{L}/schermo/{i + 1:04d}.png'), float(ease((s - 69) / 13))), [cv2.IMWRITE_JPEG_QUALITY, 97])
            im = cv2.imread(k)
        cv2.imwrite(f'{L}/prove/tel-{f}-{i:03d}.jpg' if prove else f'{OUT}/{i + 1:04d}.jpg', taglia(im, s), [cv2.IMWRITE_JPEG_QUALITY, 94])
    if not prove and not os.environ.get('FONDI'): d = json.load(open(L + '/scene/indice.json')) if os.path.exists(L + '/scene/indice.json') else {}; d['gancio'] = dict(n=N, fps=30); json.dump(d, open(L + '/scene/indice.json', 'w'))
    print(f, n, 'fotogrammi su', N)
