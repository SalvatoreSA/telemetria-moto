# La musica del reel, scritta apposta (nessun diritto di altri): hardstyle rallentato, 97,5 al minuto, fa minore. Cassa distorta che scende di tono, basso in controtempo, voce sintetica che urla
# nelle strofe piene, vuoto quando il replay si ferma. Le battute sono quelle di copione.js.
#   python3 scripts/video/reel/musica.py → <lavoro>/reel/musica.wav   (serve scipy)
import os, sys, json, subprocess, tempfile, numpy as np
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly
from scipy.io import wavfile
QUI=os.path.dirname(os.path.abspath(__file__)); os.chdir(os.environ.get('LAVORO') or os.path.join(tempfile.gettempdir(),'piega-video'))
SR=48000; TT=json.loads(subprocess.check_output(['node','--input-type=module','-e',f"import {{tempi}} from '{QUI}/copione.js'; console.log(JSON.stringify(tempi()))"])); B=60/97.5; BAR=4*B; S=TT['scene']; FINE=max(v[1] for v in S.values()); N=int((FINE+2)*SR); rng=np.random.default_rng(11)
bus={k:np.zeros((N,2)) for k in ('cassa','basso','lead','aria','colpi')}; t_=lambda d: np.arange(int(d*SR))/SR; hz=lambda m: 440*2**((m-69)/12)
def put(b,at,x,g=1.0,pan=0.0):
    i=int(round(at*SR))
    if x.ndim==1: a=(pan+1)*np.pi/4; x=np.stack([x*np.cos(a),x*np.sin(a)],1)*1.414
    if i<0: x=x[-i:]; i=0
    n=min(len(x),N-i)
    if n>0: bus[b][i:i+n]+=x[:n]*g
def filt(x,f,tipo='low',o=2): return sosfilt(butter(o,f,tipo,fs=SR,output='sos'),x,axis=0)
def saw(f,n):                       # f: numero o curva
    p=np.cumsum(np.broadcast_to(f,n)/SR)+rng.random(); k=np.arange(1,24); f0=float(np.max(f)); k=k[k*f0<15000]; return sum(np.sin(2*np.pi*i*p)/i for i in k)*0.6
def coda(n,a=.004,r=.03): e=np.ones(n); i=int(a*SR); j=int(r*SR); e[:i]=np.linspace(0,1,i); e[-j:]*=np.linspace(1,0,j); return e
# ---- cassa: colpo, corpo distorto che cade da do4 a fa1, coda intonata
def cassa(m=29,d=.54,sporco=1.0):
    t=t_(d); base=hz(m); f=base+(520-base)*np.exp(-t/.016)+110*np.exp(-t/.055); p=2*np.pi*np.cumsum(f)/SR; x=np.sin(p)
    for g,lo,hi in ((3.2,70,5200),(5.0*sporco,95,3600),(2.4,60,7000)): x=np.tanh(x*g); x=x+.35*filt(x,[lo,hi],'band'); x/=np.max(np.abs(x))
    toc=filt(rng.standard_normal(len(t)),[1800,9000],'band')*np.exp(-t/.0035); e=np.minimum(1,np.exp(-(t-.30)/.10)); return (x*.92+toc*.45)*e*coda(len(t),.0008,.02)
def basso(m,d):
    n=int(d*SR); t=np.arange(n)/SR; x=saw(hz(m),n)+saw(hz(m)*1.007,n)*.8; x=filt(np.tanh(x*2.2),[45,1500],'band'); return (x*.8+np.sin(2*np.pi*hz(m)*t)*.5)*np.exp(-t/(d*.8))*coda(n)
# ---- la voce che urla: seghe scordate, tono che scivola, due formanti che si muovono, distorsione
def urlo(m0,m1,d,vib=0.25):
    n=int(d*SR); t=np.arange(n)/SR; u=np.clip(t/(d*.55),0,1); m=m0+(m1-m0)*u**1.6+vib*np.sin(2*np.pi*6.2*t)*np.clip(t/.15,0,1); out=[]
    for sc in ((-.12,.03,.14),(-.16,-.02,.10)):
        x=sum(saw(hz(m+q),n) for q in sc); x=np.tanh(x*1.6); y=np.zeros(n); K=1024; w=np.hanning(2*K)
        for i in range(-K,n,K):                        # formanti a finestre: da «a» a «i»
            a=max(0,i); b=min(n,i+2*K); s=x[a:b]*w[a-i:b-i]; k=np.clip(i/n,0,1)
            for f,g in ((800-380*k,1.0),(1250+1150*k,.9),(2900,.35)): z=np.concatenate([s,np.zeros(600)]); z=filt(z,[f*.82,min(f*1.2,9000)],'band',1)*g; c=min(n,a+len(z)); y[a:c]+=z[:c-a]
        out.append(np.tanh(y*1.9))
    return np.stack(out,1)*(coda(n,.006,.05)*np.exp(-t/(d*1.4)))[:,None]
def tappeto(note,d,g0=.2,g1=1.0,f0=400,f1=2600):
    n=int(d*SR); L=np.zeros(n); R=np.zeros(n)
    for m in note: L+=saw(hz(m-.07),n)+saw(hz(m+.09),n)*.5; R+=saw(hz(m+.06),n)+saw(hz(m-.10),n)*.5
    x=np.stack([L,R],1)/len(note); a=filt(x,f0); b=filt(x,f1); u=np.linspace(0,1,n)[:,None]; return (a*(1-u)+b*u)*(g0+(g1-g0)*u)*coda(n,.02,.03)[:,None]
def piatto(d=1.6): t=t_(d); return filt(rng.standard_normal((len(t),2)),4200,'high')*np.exp(-t/.42)[:,None]
def cappello(d=.04): t=t_(d*4); return filt(rng.standard_normal(len(t)),8500,'high')*np.exp(-t/d)
def battito(): t=t_(.28); return np.tanh(filt(rng.standard_normal(len(t)),[700,6500],'band')*np.exp(-t/.075)*2.2+np.sin(2*np.pi*190*t)*np.exp(-t/.05)*.6)
def salita(d): t=t_(d); x=rng.standard_normal((len(t),2)); u=(t/d)[:,None]; return (filt(x,[500,2500],'band')*(1-u)+filt(x,[2500,9000],'band')*u)*u**2.2
def tonfo(): t=t_(2.4); return np.tanh(np.sin(2*np.pi*np.cumsum(32+60*np.exp(-t/.13))/SR)*2.0)*np.exp(-t/.75)
# ---- giro di quattro battute: fa, re bemolle, mi bemolle, do
RAD=[29,25,27,24]; ACC=[[53,56,60,63],[49,53,56,60],[51,55,58,62],[48,52,55,58]]; MEL=[[(0,72,68,.9),(1.5,70,68,.45),(2,68,65,.9),(3,67,63,.8)],[(0,72,68,.9),(1.5,73,72,.45),(2,70,65,1.4)],[(0,75,70,.9),(1.5,74,72,.45),(2,70,67,.9),(3,68,65,.8)],[(0,72,67,1.3),(1.5,70,67,.45),(2.5,67,60,1.3)]]
inizio=[]; b=0
for k,(a,z) in S.items(): n=int(round((z-a)/BAR)); inizio+=[(k,i,n) for i in range(n)]
FORZA=dict(gancio=2,misura=1,errore=2,auricolari=1,fantasma=3,replay=0,sporgi=3,gruppo=2,caduta=.5,fine=3); C={m:cassa(m) for m in RAD}; C2={m:cassa(m,.20,1.3) for m in RAD}; cap=cappello()
for i,(sc,j,n) in enumerate(inizio):
    t0=i*BAR; q=i%4; r=RAD[q]; f=FORZA[sc]
    if f>=1:
        for k in range(4): put('cassa',t0+k*B,C[r],.95)
        if f>=2: [put('cassa',t0+k*B,C2[r],.8) for k in ((1.75,3.5,3.75) if f==2 else (.75,1.75,2.75,3.25,3.5,3.75))]
        for k in range(4): put('basso',t0+(k+.5)*B,basso(r+12,.45*B),.55)
        for k in range(8): put('colpi',t0+(k*.5+.25)*B,cap,.10*(1 if k%2 else .7),.4 if k%2 else -.4)
        for k in (1,3): put('colpi',t0+k*B,battito(),.26)
    elif f==.5: put('cassa',t0,C[r],.8); put('cassa',t0+2*B,C[r],.55); put('aria',t0,tappeto(ACC[q],BAR,.6,.6,350,700),.10)
    else: put('aria',t0,tappeto(ACC[q],BAR,.35+.2*j,.6+.35*j,350+300*j,1200+2600*j),.17); [put('lead',t0+k*B,urlo(a,z,d*B,.4),.05) for k,a,z,d in MEL[q]]
    if f>=2: [put('lead',t0+k*B,urlo(a,z,d*B),.30 if f==3 else .22) for k,a,z,d in MEL[q]]
    if f==1: put('aria',t0,tappeto(ACC[q],BAR,.5,.8,500,1500),.10); put('lead',t0+3*B,urlo(MEL[q][-1][1]-12,MEL[q][-1][2]-12,.8*B),.16)
    if j==0: put('colpi',t0,piatto(),.20 if f else .10); put('colpi',t0,tonfo(),.30 if f<3 else .22)
    if sc=='replay' and j==n-1: put('colpi',t0+BAR-2*B,salita(2*B),.35); [put('cassa',t0+(3+k/4)*B,C2[24],.35+.13*k) for k in range(4)]
put('cassa',FINE-.02,cassa(29,1.4),.0)
def sala(x,d=1.6,g=.2): t=t_(d); h=rng.standard_normal((len(t),2))*np.exp(-t/(d*.28))[:,None]; h=filt(filt(h,6000),250,'high'); h/=np.sqrt((h**2).sum(0)); return x+g*np.stack([fftconvolve(x[:,c],h[:,c])[:len(x)] for c in (0,1)],1)
giu=np.ones(N)                      # tutto il resto si abbassa a ogni cassa
for i,(sc,j,n) in enumerate(inizio):
    if FORZA[sc]>=.5:
        for k in range(4 if FORZA[sc]>=1 else 1): a=int((i*BAR+k*B)*SR); m=int(.34*SR); giu[a:a+m]=np.minimum(giu[a:a+m],.25+.75*np.linspace(0,1,m)[:len(giu[a:a+m])]**1.4)
g=giu[:,None]; cs=bus['cassa']; cs=cs+.9*filt(cs,1500,'high')-.25*filt(cs,75); x=cs*.70+bus['basso']*g*.7+1.9*sala(bus['lead'],1.8,.30)*(.45+.55*g)+sala(bus['aria'],2.4,.35)*g+1.5*sala(bus['colpi'],1.2,.12)
x=filt(x,28,'high'); x=np.tanh(x*1.35)/np.tanh(1.35); a=int(.004*SR); x[:a]*=np.linspace(0,1,a)[:,None]; z=int((FINE-.9)*SR); k=int(FINE*SR)-z; x[z:z+k]*=(np.cos(np.linspace(0,np.pi/2,k)))[:,None]; x[z+k:]=0
os.makedirs('reel',exist_ok=True); wavfile.write('reel/musica.wav',SR,(x/np.max(np.abs(x))*.94*32767).astype(np.int16)); print('reel/musica.wav',round(FINE,2),'s')
