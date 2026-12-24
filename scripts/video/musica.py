# La musica del video, scritta apposta (nessun diritto di altri): 100 al minuto, re minore. Segue le scene di tempi.json, così se cambia la voce si rifà da sola.
#   python3 scripts/video/musica.py → <lavoro>/musica.wav   (serve scipy)
import json, os, sys, tempfile, numpy as np
os.chdir(os.environ.get('LAVORO') or os.path.join(tempfile.gettempdir(),'piega-video'))
from scipy.signal import butter, sosfilt, sosfiltfilt, fftconvolve
from scipy.io import wavfile
SR=48000; TT=json.load(open('tempi.json')); BPM=100; B=60/BPM; END=TT['fine']+2.2; N=int(END*SR); rng=np.random.default_rng(7)
S=TT['scene']; V=TT['voci']; bus={k:np.zeros((N,2)) for k in ('kick','drum','bass','arp','pad','fx')}
t_=lambda d: np.arange(int(d*SR))/SR
def put(b,at,x,g=1.0,pan=0.0):
    i=int(at*SR);
    if i>=N or i<0: return
    if x.ndim==1: a=(pan+1)*np.pi/4; x=np.stack([x*np.cos(a)*1.414,x*np.sin(a)*1.414],1)
    n=min(len(x),N-i); bus[b][i:i+n]+=x[:n]*g
def lp(x,f,o=2): return sosfilt(butter(o,min(f,SR*.45),fs=SR,output='sos'),x,axis=0)
def hp(x,f,o=2): return sosfilt(butter(o,f,'high',fs=SR,output='sos'),x,axis=0)
def bp(x,a,b,o=2): return sosfilt(butter(o,[a,b],'band',fs=SR,output='sos'),x,axis=0)
hz=lambda m: 440*2**((m-69)/12)
def saw(f,n,ph=0.0):       # dente di sega senza spigoli digitali
    p=(ph+f*np.arange(n)/SR)%1; dt=f/SR; y=2*p-1; a=p<dt; b=p>1-dt; y[a]-=(2*(p[a]/dt)-(p[a]/dt)**2-1); y[b]-=(((p[b]-1)/dt)**2+2*((p[b]-1)/dt)+1); return y
def sweep(x,f0,f1,q=1.0):  # filtro che si muove, a blocchi
    out=np.zeros_like(x); K=512; z=np.zeros(2); n=len(x)
    for i in range(0,n,K):
        f=f0*(f1/f0)**(i/n); w=2*np.pi*f/SR; al=np.sin(w)/(2*q); c=np.cos(w); a0=1+al; b=np.array([(1-c)/2,1-c,(1-c)/2])/a0; a=np.array([1,-2*c/a0,(1-al)/a0])
        from scipy.signal import lfilter; out[i:i+K],z=lfilter(b,a,x[i:i+K],zi=z)
    return out
def env(n,a,d,s=0.0,r=0.01):
    t=np.arange(n)/SR; e=np.minimum(t/a,1)*(s+(1-s)*np.exp(-np.maximum(t-a,0)/d)); k=int(r*SR); e[-k:]*=np.linspace(1,0,k); return e
# ---- strumenti
def kick(): t=t_(.42); f=46+95*np.exp(-t/.028)+30*np.exp(-t/.09); x=np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-t/.16); x+=hp(rng.standard_normal(len(t)),2500)*np.exp(-t/.004)*.35; return np.tanh(x*1.7)*.85
def hat(d=.035): t=t_(d*5); return hp(rng.standard_normal(len(t)),7800,4)*np.exp(-t/d)
def clap():
    t=t_(.3); x=np.zeros(len(t)); n=bp(rng.standard_normal(len(t)),900,5200)
    for o in (0,.011,.023): k=int(o*SR); x[k:]+=n[:len(t)-k]*np.exp(-t[:len(t)-k]/(.012 if o<.02 else .085))
    return x
def tick(f=2600,d=.012): t=t_(.08); return (np.sin(2*np.pi*f*t)*.6+hp(rng.standard_normal(len(t)),5000)*.5)*np.exp(-t/d)
def basso(m,d,c0=1500,c1=180): n=int(d*SR); f=hz(m); x=saw(f,n)*.55+saw(f*1.006,n,.3)*.45; x=sweep(x,c0,c1,1.1); x+=np.sin(2*np.pi*f*np.arange(n)/SR)*.75; return np.tanh(x*env(n,.004,d*.7,.35,.02)*1.25)
def pizz(m,d=.42,c=3400): n=int(d*SR); f=hz(m); x=saw(f,n)*.5+saw(f*1.004,n,.4)*.5+saw(f*2.0,n,.2)*.18; return sweep(x,c,320,1.4)*env(n,.002,.11,0,.03)
def campana(m,d=1.6): t=t_(d); f=hz(m); return (np.sin(2*np.pi*f*t+1.6*np.exp(-t/.25)*np.sin(2*np.pi*f*3.01*t)))*np.exp(-t/.5)
def tappeto(notes,d,c0,c1,a=.6):
    n=int(d*SR); L=np.zeros(n); R=np.zeros(n)
    for m in notes:
        for k,dt in enumerate((-.09,-.04,0,.05,.1)): y=saw(hz(m+dt),n,rng.random()); (L if k%2 else R)[:]+=y*.6; (R if k%2 else L)[:]+=y*.35
    x=np.stack([sweep(L,c0,c1,.8),sweep(R,c0*1.04,c1*1.04,.8)],1)/len(notes); t=np.arange(n)/SR; e=np.minimum(t/a,1)*np.minimum((d-t)/min(.8,d*.4),1).clip(0,1); return x*e[:,None]
def salita(d,f0=300,f1=7000): n=int(d*SR); x=rng.standard_normal(n); x=sweep(x,f0,f1,2.2)-sweep(x,f0*.5,f1*.5,1.0)*.6; u=np.arange(n)/n; return x*u**2.6
def botto(): t=t_(2.4); f=38+42*np.exp(-t/.12); x=np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-t/.7); return np.tanh(x*1.5)+lp(rng.standard_normal(len(t)),1500)*np.exp(-t/.35)*.32
def soffio(d=.5): n=int(d*SR); u=np.arange(n)/n; return bp(rng.standard_normal(n),500,5200)*np.sin(np.pi*u)**2.2
# ---- la strada vera: vento e un filo di motore, fatti a mano (l'audio delle riprese ha musica di altri)
def liscio(n,passo,a,b):                                       # valore che vaga piano fra a e b
    k=int(n/SR/passo)+3; y=rng.uniform(a,b,k); return np.interp(np.arange(n)/SR/passo,np.arange(k),y)
def vento(d,forza=1.0,ea=.18,eb=.18):
    n=int(d*SR); w=np.stack([bp(rng.standard_normal(n),180,1300,1)+.35*bp(rng.standard_normal(n),1500,5200,1) for _ in (0,1)],1)*liscio(n,.22,.55,1.0)[:,None]; r=lp(rng.standard_normal(n),95,2)*2.4; t=np.arange(n)/SR; e=np.minimum(t/ea,1)*np.minimum((d-t)/eb,1).clip(0,1); return (w*.55+r[:,None]*.5)*e[:,None]*forza
def motore(d,giri,ea=.12,eb=.2):                               # giri: [(istante, giri al minuto)…]; quattro cilindri: due scoppi a giro
    n=int(d*SR); t=np.arange(n)/SR; f=np.interp(t,[g[0] for g in giri],[g[1] for g in giri])/60*(1+.006*liscio(n,.04,-1,1)); ph=2*np.pi*np.cumsum(f)/SR; x=sum(g*np.sin(k*ph+p) for k,g,p in ((.5,.10,.3),(1,.32,1.1),(2,1.0,0),(3,.22,2.0),(4,.55,.7),(6,.28,1.9),(8,.16,.2))); x=np.tanh(x*.9)*(.82+.18*np.sin(ph))+.25*bp(rng.standard_normal(n),300,1500,1)*(1+np.sin(2*ph))*.5; return lp(x,1500)*np.minimum(t/ea,1)*np.minimum((d-t)/eb,1).clip(0,1)
# ---- armonia: quattro battute da quattro tempi
ACC=[(38,[62,65,69,72]),(34,[58,62,65,69]),(41,[60,65,69,72]),(36,[60,64,67,74])]; at_=lambda b: ACC[int(b//4)%4]
s=lambda n: S[n][0]; e=lambda n: S[n][1]; q=lambda x: round(x/(B/2))*(B/2)
def giro_cassa(a,b,passo=B,g=.95):
    x=a
    while x<b-1e-6: put('kick',x,K_,g); x+=passo
K_=kick(); C_=clap()
def cappelli(a,b,g=.16):
    x=a; k=0
    while x<b-1e-6: put('drum',x,hat(.05 if k%4==2 else .026),g*(1.0 if k%2 else .55),(-.35 if k%2 else .3)); x+=B/4; k+=1
def rullanti(a,b,g=.34):
    x=a+B
    while x<b-1e-6: put('drum',x,C_,g); x+=2*B
def bassi(a,b,fig=(0,.75,1.5,2.5,3),g=.5,c0=1500):
    x=a
    while x<b-1e-6:
        m,_=at_((x-a)/B)
        for f in fig:
            if x+f*B<b-1e-6: put('bass',x+f*B,basso(m if f!=2.5 else m+12,.32,c0),g)
        x+=4*B
def arpeggio(a,b,g=.2,c=3200,passo=B/4,su=0,dis=(0,2,1,3,2,0,3,1)):
    x=a; k=0
    while x<b-1e-6: _,n=at_((x-a)/B); put('arp',x,pizz(n[dis[k%8]]+su,.4,c*(1+.25*np.sin(k*.4))),g*(1 if k%4==0 else .72),.55*np.sin(k*1.1)); x+=passo; k+=1
def tappeti(a,b,g=.3,c0=500,c1=1500,su=0):
    x=a
    while x<b-1e-6: d=min(4*B,b-x); m,n=at_((x-a)/B); put('pad',x,tappeto([m+12]+[y+su for y in n],d+.7,c0,c1,.5 if x==a else .25),g); x+=4*B
# ---- le scene
AP={k:v.get('sec',0) for k,v in (json.load(open('scene/aperture.json')) if os.path.exists('scene/aperture.json') else {}).items()}; VERE=os.path.exists('scene/indice.json')
a,b=S['gancio']; tf,nu=V['v0b'][0]-.05,V['v0c'][0]+.06; put('pad',0,tappeto([38,50,57],b+.3,140,900,1.2),.26); [put('fx',i*B,tick(1900 if i%2 else 2600),.35,(-.2,.2)[i%2]) for i in range(int(tf/B)+1)]; put('fx',tf-.32,soffio(.6),.42); put('fx',nu-1.5,salita(1.5),.3); put('fx',nu,botto(),.8); put('fx',nu+.02,campana(74,1.8),.2); put('fx',b-.7,salita(.7,500,6000),.2)
# rallentatore: motore e vento scendono di tono con le immagini
if VERE: put('fx',0,vento(b,.34,.05,.3)); put('fx',0,motore(b,[(0,4300),(1.1,4700),(2.0,6900),(tf-.15,7600),(tf+.35,3700),(nu-.2,3500),(b,3300)],.05,.4),.085)
a,b=S['misura']; put('fx',a,botto(),.6); tappeti(a,b,.34,420,1500); bassi(a,b,(0,1.5,3),.42,900); arpeggio(a+2*B,b,.12,2200); giro_cassa(a,b,2*B,.8); put('fx',b-.6,soffio(.7),.3)
a,b=s('casco'),e('cruscotto'); giro_cassa(a,b); bassi(a,b); cappelli(s('casco')+4*B,b,.13); rullanti(s('cruscotto'),b,.26); arpeggio(a,b,.17); tappeti(a,b,.2,500,1100); put('fx',e('casco')-.9,salita(.9,500,6000),.22); put('fx',e('casco'),botto(),.45)
for v in ('v2a','v2b','v2c'): put('fx',V[v][0]-.05,campana(74 if v=='v2a' else 77 if v=='v2b' else 81,1.2),.13)
a,b=S['fantasma']; put('fx',a,botto(),.4); tappeti(a,b,.32,360,1300); arpeggio(a,V['v3c'][0]-.4,.16,2100,B/2,-12); bassi(a,b,(0,2.5),.4,700); giro_cassa(a,b,2*B,.62); cappelli(a+4*B,V['v3c'][0]-.4,.08); put('fx',V['v3c'][0]-.42,tick(1200,.05),.6); put('fx',V['v3c'][0]-.32,tick(1700,.05),.6); put('fx',b-1.5,salita(1.5),.26)
a,b=S['alto']; put('fx',a,botto(),.8); tappeti(a,b,.46,700,3200,0); arpeggio(a,b,.15,4200,B/4,12); bassi(a,b,(0,),.45,600); put('fx',b-1.2,salita(1.2),.24)
a,b=s('tre'),e('corpo'); giro_cassa(a,b); rullanti(a,b,.33); cappelli(a,b,.17); bassi(a,b); arpeggio(a,b,.2,3800); tappeti(a,b,.22,600,1600); put('fx',a,botto(),.6)
for i in range(4): put('drum',s('moto')+i*B,tick(900+i*260,.03),.85); put('fx',s('moto')+i*B-.12,soffio(.24),.3,(-.5,.5)[i%2])
a,b=S['voto']; put('fx',a,botto(),.4); giro_cassa(a,b,B,.7); bassi(a,b,(0,1.5,3),.42,1000); tappeti(a,b,.26,450,1300); put('fx',a+.75,campana(69,1.4),.2)
a,b=S['coach']; giro_cassa(a,b,B,.7); cappelli(a,b,.09); bassi(a,b,(0,1.5,3),.42,1100); tappeti(a,b,.28,450,1500); Q=V['v6c'][0]-a
for i in range(5): put('fx',a+.9+i*((Q+1.5-.9)/4)+.12,campana([81,79,77,76,74][i]-(0 if i<4 else 12),1.2 if i<4 else 2.2),.2 if i<4 else .34,-.4+.2*i)
put('fx',a+.9+(Q+1.5-.9)+.42,campana(78,2.2),.2); put('fx',a+.9+(Q+1.5-.9)+.42,campana(81,2.2),.16)
a,b=s('strade'),e('anello'); put('fx',a,botto(),.6); giro_cassa(a,b); rullanti(a,b,.3); cappelli(a,b,.16); bassi(a,b); tappeti(a,b,.3,700,2200); arpeggio(a,b,.2,4200,B/4,12)
for i in range(70): u=i/70; put('fx',a+.1+1.9*u,tick(1800+1500*rng.random(),.006),.12*np.sin(np.pi*u)**.6,rng.uniform(-.8,.8))
a,b=S['gruppo']; put('fx',a,botto(),.55); tappeti(a,b,.34,330,900); bassi(a,b,(0,1.5,3),.44,800); giro_cassa(a,b,B,.72); cappelli(a+4*B,b,.08); w=V['v8b'][0]
for k in range(3): put('fx',w+.3+k*.36,campana(76,.5),.24); put('fx',w+.48+k*.36,campana(70,.5),.24)
put('fx',b-1.2,salita(1.2),.24)
a,b=S['altre']; put('fx',a,botto(),.5); giro_cassa(a,b); rullanti(a,b,.32); cappelli(a,b,.17); bassi(a,b); arpeggio(a,b,.19,3600); tappeti(a,b,.24,600,1700)
for i in range(5): put('fx',a+.5+i*.42,tick(1500+i*200,.03),.5)
put('fx',b-1.8,salita(1.8),.3)
a,b=S['fine']; put('fx',a,botto(),1.0); f=q(V['v10b'][0])-a; tappeti(a,a+f,.5,900,3600); arpeggio(a,a+f,.17,4200,B/4,12); giro_cassa(a,a+f,B,.8); bassi(a,a+f,(0,1.5,3),.45); cappelli(a,a+f,.13)
h=q(V['v10b'][1])+.0; put('pad',a+f,tappeto([50,57,62,65,69],h-a-f+.2,900,500,.1),.36); put('fx',h,botto(),1.0); put('pad',h,tappeto([38,50,57,62,66,69],END-h,2600,400,.02),.5); put('kick',h,K_,1.0); put('fx',h,campana(86,2.0),.16)
if VERE:
    a,b=S['cruscotto']; put('fx',a,vento(b-a,.26)); put('fx',a,motore(b-a,[(0,5200),(V['v2b'][0]-a-.2,6100),(V['v2b'][0]-a-.15,4600),(V['v2c'][0]-a-.2,5300),(V['v2c'][0]-a-.15,5900),(b-a,5400)]),.05)
    a,b=V['v3c'][0]-.15,S['fantasma'][1]; put('fx',a,vento(b-a,.22,.6)); put('fx',a-.34,soffio(.4),.3)                      # il soffio finisce prima che la voce attacchi
    a,b=S['gruppo'][0],V['v8b'][0]-.1; put('fx',a,vento(b-a,.24)); put('fx',a,motore(b-a,[(0,3200),(b-a,6200)]),.05); a,b=V['v8c'][0]-.1,S['gruppo'][1]; put('fx',a,vento(b-a,.22)); put('fx',a,soffio(.45),.26)
    for k,d in AP.items(): put('fx',S[k][0],vento(d+.15,.3,.03,.2)); put('fx',S[k][0]+d-.18,soffio(.36),.34)
# ---- spazio: riverbero, eco sull'arpeggio, tutto che respira con la cassa
ir=rng.standard_normal((int(2.4*SR),2))*np.exp(-np.arange(int(2.4*SR))/SR/.62)[:,None]; ir=hp(lp(ir,5200),260); ir/=np.sqrt((ir**2).sum(0)); rev=lambda x,g: np.stack([fftconvolve(x[:,c],ir[:,c])[:N] for c in (0,1)],1)*g
d=int(.75*B*SR); eco=np.zeros((N,2)); src=lp(bus['arp'],2600)
for k in range(1,5): z=np.roll(src,k*d,0); z[:k*d]=0; eco+=(z if k%2 else z[:,::-1])*.42**k
duck=np.ones(N); hits=np.abs(bus['kick']).max(1); i=0; k=int(.26*SR); shape=1-.55*np.exp(-np.arange(k)/SR/.085)
on=np.flatnonzero((hits[1:]>.2)&(hits[:-1]<=.2)); last=-SR
for j in on:
    if j-last>.2*SR: m=min(k,N-j); duck[j:j+m]=np.minimum(duck[j:j+m],shape[:m]); last=j
duck=duck[:,None]
def largo(x,k): m=x.mean(1,keepdims=True); return m+(x-m)*k      # più o meno largo
kk=bus['kick']; kk=kk+hp(np.tanh(kk*2.2),180)*.16; bb=bus['bass']; bb=bb+bp(np.tanh(bb*2.5),350,2200)*.30      # armoniche: cassa e basso si sentono anche da un telefono
mix=kk*.50+bus['drum']*1.15+rev(bus['drum'],.10)+bb*duck*.44+largo(bus['arp']+eco,1.5)*duck*2.0+largo(rev(bus['arp'],.28),1.4)+largo(bus['pad']*1.5+rev(bus['pad'],.36),1.7)*duck+largo(bus['fx'],1.2)*.78+rev(bus['fx'],.22)
mix=hp(mix,28); mix/=np.percentile(np.abs(mix),99.95); mix=np.tanh(mix*1.15)/np.tanh(1.15); mix*=.9/np.abs(mix).max(); fo=int(1.2*SR); mix[-fo:]*=np.linspace(1,0,fo)[:,None]**1.5
wavfile.write('musica.wav',SR,(mix*32767).astype(np.int16)); print('musica',round(END,1),'s','picco',round(float(np.abs(mix).max()),2),'rms',round(float(20*np.log10(np.sqrt((mix**2).mean()))),1),'dB')
