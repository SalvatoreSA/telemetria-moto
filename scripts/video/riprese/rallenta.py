# Fotogrammi fra due fotogrammi. RIFE 4.25 lite (ONNX, MIT) dice dove va ogni punto guardando a metà misura; i punti si spostano poi sulla lastra intera: veloce, e nitido come l'originale.
# <lavoro>/modelli/rife-flusso.onnx è il modello pubblicato, con le uscite spostate sui due flussi e sulla maschera.
import os, cv2, numpy as np, onnxruntime as ort
_s = None
def rete():
    global _s
    if _s is None: o = ort.SessionOptions(); o.intra_op_num_threads = int(os.environ.get('FILI', 4)); _s = ort.InferenceSession(os.path.join(os.environ['LAVORO'], 'modelli/rife-flusso.onnx'), o, providers=['CPUExecutionProvider'])
    return _s
def intermedio(a, b, u, largo=1440):
    H, W = a.shape[:2]; k = min(1, largo / W); w, h = round(W * k), round(H * k); PH, PW = -(-h // 64) * 64, -(-w // 64) * 64
    p = lambda x: np.pad(cv2.resize(x, (w, h), interpolation=cv2.INTER_AREA), ((0, PH - h), (0, PW - w), (0, 0)), mode='edge')[:, :, ::-1].transpose(2, 0, 1)[None].astype(np.float32) / 255
    f0, f1, m = rete().run(None, {'img0': p(a), 'img1': p(b), 'timestep': np.full((1, 1, 1, 1), u, np.float32)}); Y, X = np.mgrid[0:H, 0:W].astype(np.float32); su = lambda z: cv2.resize(z[:h, :w], (W, H), interpolation=cv2.INTER_LINEAR)
    sposta = lambda im, f: cv2.remap(im, X + su(f[0, 0]) * (W / w), Y + su(f[0, 1]) * (H / h), cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype(np.float32); m = su(m[0, 0])[..., None]; return np.clip(sposta(a, f0) * m + sposta(b, f1) * (1 - m) + .5, 0, 255).astype(np.uint8)
