# Targhe e cartelli che direbbero chi o dove: si sfumano prima di ritagliare. Per ogni pezzo: (fotogramma, x, y) in punti del 4K, più mezza larghezza, mezza altezza e sfocatura
import cv2, numpy as np
COPERTI = {
    'specchio': (46, 20, 13, [(1, 848, 697), (12, 1013, 700), (23, 1160, 655), (34, 1267, 622), (45, 1293, 637), (53, 1374, 631), (57, 1388, 633)]),
    'curva': (66, 84, 9, [(1, 1922, 600), (8, 1910, 536), (14, 1903, 510), (20, 1956, 471), (24, 1992, 422), (27, 2150, 345), (30, 2383, 252)]),
}
def copri(im, pz, x):
    if pz not in COPERTI: return im
    rx, ry, sf, q = COPERTI[pz]; q = np.array(q, float)
    if x > q[-1, 0] + 1: return im
    k = im.shape[1] / 3840; g = .55 + .45 * min(1, x / 20) if pz == 'curva' else 1; rx, ry, sf = rx * k * g, ry * k * g, sf * k; cx, cy = (np.interp(x, q[:, 0], q[:, c]) * k for c in (1, 2)); x0, y0, x1, y1 = max(0, int(cx - rx * 1.6)), max(0, int(cy - ry * 1.6)), int(cx + rx * 1.6), int(cy + ry * 1.6)
    z = im[y0:y1, x0:x1].astype(np.float32); Y, X = np.mgrid[y0:y0 + z.shape[0], x0:x0 + z.shape[1]]; m = np.clip(1.5 - np.hypot((X - cx) / rx, (Y - cy) / ry), 0, .5)[..., None] * 2; im = im.copy(); im[y0:y1, x0:x1] = z * (1 - m) + cv2.GaussianBlur(z, (0, 0), sf) * m; return im
