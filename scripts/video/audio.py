# Missaggio: voce davanti, com'era nel provino scelto (niente equalizzazione né eco: la renderebbero finta), musica che si abbassa mentre si parla. → <lavoro>/audio-grezzo.wav
import json, os, sys, tempfile, numpy as np
os.chdir(os.environ.get('LAVORO') or os.path.join(tempfile.gettempdir(),'piega-video'))
from scipy.io import wavfile
from scipy.signal import butter, sosfilt
SR=48000; T=json.load(open('tempi.json')); _,m=wavfile.read('musica.wav'); m=m.astype(float)/32768; N=len(m); V=np.zeros(N); C=np.zeros(N)
f_=lambda o,f,t: butter(o,f,t,fs=SR,output='sos'); flt=lambda x,*a: sosfilt(f_(*a),x)
def comprimi(x,soglia=-22,k=3.0,att=.004,ril=.12):
    e=np.abs(x); out=np.empty_like(e); a,r=np.exp(-1/(att*SR)),np.exp(-1/(ril*SR)); s=0.0; H=8; ee=e[:len(e)//H*H].reshape(-1,H).max(1); y=np.empty(len(ee)); a,r=a**H,r**H
    for i,v in enumerate(ee): s=(a if v>s else r)*s+(1-(a if v>s else r))*v; y[i]=s
    env=np.repeat(y,H); env=np.pad(env,(0,len(x)-len(env)),mode='edge'); db=20*np.log10(env+1e-6); return x*10**(np.minimum(0,(soglia-db)*(1-1/k))/20)
def rms(x): y=x[np.abs(x)>.02*np.abs(x).max()]; return np.sqrt((y**2).mean())
voci=[v for v in T['voci'] if os.path.exists(f'voce/{v}.wav')]
def leggi(v): sr,x=wavfile.read(f'voce/{v}.wav'); assert sr==SR; return flt(x.astype(float)/(32768 if x.dtype==np.int16 else 1),2,70,'high')
gola={v:comprimi(leggi(v)*1.2,-20,1.8,.008,.2) for v in voci}; forte=rms(np.concatenate([x for v,x in gola.items() if v!='v3c'])) if voci else 1        # un volume solo per tutto: le differenze fra una frase e l'altra sono quelle di chi parla
for v,x in gola.items():        # v3c è quello che dice l'app negli auricolari: la stessa voce, più stretta
    i=int(T['voci'][v][0]*SR); casco=v=='v3c'; x=flt(flt(x,2,260,'high'),2,4200,'low') if casco else x
    x=x/rms(x)*.13 if casco else x/forte*.14; b=C if casco else V; n=min(len(x),N-i); b[i:i+n]+=x[:n]
if voci:
    parla=np.abs(V+C); w=int(.05*SR); e=(np.convolve(parla,np.ones(w)/w,'same')>.004)[::64]; k=np.flatnonzero(e)
    for i,j in zip(k,k[1:]): e[i:j]|=(j-i)*64<1.0*SR        # fra una frase e l'altra la musica resta giù: se risale a ogni respiro si sente la macchina
    gg=np.where(e,10**(-10/20),1.0); a,r=np.exp(-1/(.12*SR/64)),np.exp(-1/(.6*SR/64)); y=np.empty(len(gg)); s=1.0
    for i,v in enumerate(gg): k=a if v<s else r; s=k*s+(1-k)*v; y[i]=s
    y=np.roll(y,-int(.10*SR/64)); g=np.interp(np.arange(N),np.arange(len(y))*64,y)[:,None]
    # oltre a scendere tutta, la musica lascia libera la zona della voce
    med=np.stack([sosfilt(f_(2,[900,4200],'band'),m[:,c]) for c in (0,1)],1); m=m*g-med*(1-g)*.45
    # quanto sta sopra la voce, nella banda delle parole (dB, battuta per battuta): dove è meno di 14 la musica scende ancora, solo lì
    par=lambda x: flt(flt(x,2,300,'high'),2,4000,'low'); vb=par(V+C); livello=lambda x,i,j: np.sqrt((x[i:j]**2).mean())+1e-9; pezzi={v:[int(t*SR) for t in T['voci'][v]] for v in voci}
    def sopra(): mb=par(m.mean(1)*.60); return {v:float(20*np.log10(livello(vb,i,j)/livello(mb,i,j))) for v,(i,j) in pezzi.items()}
    prima=sopra(); giu=np.zeros(N//64+2)
    for v,(i,j) in pezzi.items(): giu[max(0,(i-int(.18*SR))//64):(j+int(.12*SR))//64]=np.maximum(giu[max(0,(i-int(.18*SR))//64):(j+int(.12*SR))//64],max(0,14-prima[v]))
    w=np.hanning(int(.22*SR/64)); giu=np.convolve(giu,w/w.sum(),'same'); m=m*(10**(-np.interp(np.arange(N),np.arange(len(giu))*64,giu)/20))[:,None]; dopo=sopra(); print('voce sulla musica, dB:',{v:f'{prima[v]:.0f}→{dopo[v]:.0f}' if dopo[v]-prima[v]>.6 else round(prima[v]) for v in voci})
    mix=m*.60+np.stack([V+C,V+C],1)
else: mix=m*.8
p=float(np.abs(mix).max()); wavfile.write('audio-grezzo.wav',SR,(mix/max(1,p/.98)*32000).astype(np.int16)); print('voci',len(voci),'picco',round(p,2))        # si abbassa tutto insieme: schiacciare i picchi sporca la voce
