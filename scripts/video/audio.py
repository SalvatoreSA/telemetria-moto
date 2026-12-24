# Missaggio: voce (se c'è) davanti, musica che si abbassa mentre si parla, voce nel casco come da un interfono. → <lavoro>/audio-grezzo.wav
import json, os, sys, tempfile, numpy as np
os.chdir(os.environ.get('LAVORO') or os.path.join(tempfile.gettempdir(),'piega-video'))
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, fftconvolve
SR=48000; T=json.load(open('tempi.json')); _,m=wavfile.read('musica.wav'); m=m.astype(float)/32768; N=len(m); V=np.zeros(N); C=np.zeros(N)
f_=lambda o,f,t: butter(o,f,t,fs=SR,output='sos'); flt=lambda x,*a: sosfilt(f_(*a),x)
def campana(x,f0,g,q=1.0):      # equalizzatore a campana
    w=2*np.pi*f0/SR; A=10**(g/40); al=np.sin(w)/(2*q); c=np.cos(w); b=np.array([1+al*A,-2*c,1-al*A]); a=np.array([1+al/A,-2*c,1-al/A]); return sosfilt(np.array([[*(b/a[0]),1,a[1]/a[0],a[2]/a[0]]]),x)
def comprimi(x,soglia=-22,k=3.0,att=.004,ril=.12):
    e=np.abs(x); out=np.empty_like(e); a,r=np.exp(-1/(att*SR)),np.exp(-1/(ril*SR)); s=0.0; H=8; ee=e[:len(e)//H*H].reshape(-1,H).max(1); y=np.empty(len(ee)); a,r=a**H,r**H
    for i,v in enumerate(ee): s=(a if v>s else r)*s+(1-(a if v>s else r))*v; y[i]=s
    env=np.repeat(y,H); env=np.pad(env,(0,len(x)-len(env)),mode='edge'); db=20*np.log10(env+1e-6); return x*10**(np.minimum(0,(soglia-db)*(1-1/k))/20)
def rms(x): y=x[np.abs(x)>.02*np.abs(x).max()]; return np.sqrt((y**2).mean())
voci=[v for v in T['voci'] if os.path.exists(f'voce/{v}.wav')]
for v in voci:
    sr,x=wavfile.read(f'voce/{v}.wav'); x=x.astype(float)/(32768 if x.dtype==np.int16 else 1); assert sr==SR; i=int(T['voci'][v][0]*SR); casco=v=='v3c'
    if casco: x=flt(flt(x,4,270,'high'),4,4000,'low'); x=np.tanh(x/rms(x)*.35)*.5; x=campana(x,1800,3)
    else: x=flt(x,2,75,'high'); x=campana(x,230,-2.0); x=campana(x,3600,2.6,.8); x=campana(x,9500,1.8,.7)
    x=comprimi(x/rms(x)*.12); x=x/rms(x)*(.138 if casco else .14); b=C if casco else V; n=min(len(x),N-i); b[i:i+n]+=x[:n]
if voci:
    parla=np.abs(V+C); w=int(.05*SR); e=np.convolve(parla,np.ones(w)/w,'same')>.004; g=np.where(e,10**(-8.5/20),1.0); a,r=np.exp(-1/(.09*SR/64)),np.exp(-1/(.42*SR/64)); gg=g[::64]; y=np.empty(len(gg)); s=1.0
    for i,v in enumerate(gg): k=a if v<s else r; s=k*s+(1-k)*v; y[i]=s
    y=np.roll(y,-int(.10*SR/64)); g=np.interp(np.arange(N),np.arange(len(y))*64,y)[:,None]
    # oltre a scendere tutta, la musica lascia libera la zona della voce
    med=np.stack([sosfilt(f_(2,[900,4200],'band'),m[:,c]) for c in (0,1)],1); m=m*g-med*(1-g)*.45
    rng=np.random.default_rng(3); L=int(.35*SR); ir=rng.standard_normal((L,2))*np.exp(-np.arange(L)/SR/.075)[:,None]; ir/=np.sqrt((ir**2).sum(0)); aria=np.stack([fftconvolve(flt(V,2,300,'high'),ir[:,c])[:N] for c in (0,1)],1)*.055
    # quanto sta sopra la voce, nella banda delle parole (dB, battuta per battuta): dove è meno di 10 la musica scende ancora, solo lì
    par=lambda x: flt(flt(x,2,300,'high'),2,4000,'low'); vb=par(V+C); livello=lambda x,i,j: np.sqrt((x[i:j]**2).mean())+1e-9; pezzi={v:[int(t*SR) for t in T['voci'][v]] for v in voci}
    def sopra(): mb=par(m.mean(1)*.60); return {v:float(20*np.log10(livello(vb,i,j)/livello(mb,i,j))) for v,(i,j) in pezzi.items()}
    prima=sopra(); giu=np.zeros(N//64+2)
    for v,(i,j) in pezzi.items(): giu[max(0,(i-int(.18*SR))//64):(j+int(.12*SR))//64]=np.maximum(giu[max(0,(i-int(.18*SR))//64):(j+int(.12*SR))//64],max(0,10-prima[v]))
    w=np.hanning(int(.22*SR/64)); giu=np.convolve(giu,w/w.sum(),'same'); m=m*(10**(-np.interp(np.arange(N),np.arange(len(giu))*64,giu)/20))[:,None]; dopo=sopra(); print('voce sulla musica, dB:',{v:f'{prima[v]:.0f}→{dopo[v]:.0f}' if dopo[v]-prima[v]>.6 else round(prima[v]) for v in voci})
    mix=m*.60+np.stack([V,V],1)+aria+np.stack([C,C],1)*np.array([.82,1.0])
else: mix=m*.8
wavfile.write('audio-grezzo.wav',SR,(np.tanh(mix*.98)*32000).astype(np.int16)); print('voci',len(voci),'picco',round(float(np.abs(mix).max()),2))
