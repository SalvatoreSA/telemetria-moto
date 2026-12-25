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
def basso(m,d,c0=1500,c1=180): n=int(d*SR); f=hz(m); x=saw(f,n)*.55+saw(f*1.006,n,.3)*.45; x=sweep(x,c0,c1,1.1); x+=np.sin(2*np.pi*f*np.arange(n)/SR)*.75; return np.tanh(x*env(n,.004,d*.7,.35,.02)*1.25)
def pizz(m,d=.42,c=3400): n=int(d*SR); f=hz(m); x=saw(f,n)*.5+saw(f*1.004,n,.4)*.5+saw(f*2.0,n,.2)*.18; return sweep(x,c,320,1.4)*env(n,.002,.11,0,.03)
def tappeto(notes,d,c0,c1,a=.6):
    n=int(d*SR); L=np.zeros(n); R=np.zeros(n)
    for m in notes:
        for k,dt in enumerate((-.09,-.04,0,.05,.1)): y=saw(hz(m+dt),n,rng.random()); (L if k%2 else R)[:]+=y*.6; (R if k%2 else L)[:]+=y*.35
    x=np.stack([sweep(L,c0,c1,.8),sweep(R,c0*1.04,c1*1.04,.8)],1)/len(notes); t=np.arange(n)/SR; e=np.minimum(t/a,1)*np.minimum((d-t)/min(.8,d*.4),1).clip(0,1); return x*e[:,None]
# ---- armonia: quattro battute da quattro tempi
ACC=[(38,[62,65,69,72]),(34,[58,62,65,69]),(41,[60,65,69,72]),(36,[60,64,67,74])]; at_=lambda b: ACC[int(b//4)%4]
s=lambda n: S[n][0]; e=lambda n: S[n][1]; q=lambda x: round(x/(B/2))*(B/2)
# ---- le parti: tutte sulla stessa griglia dall'inizio alla fine (il tempo non riparte a ogni scena); a e b dicono solo da quando a quando si sentono
K_=kick(); C_=clap()
def griglia(a,b,passo,da=0.0): k=int(np.ceil((a-da)/passo-1e-6)); return [(n,da+n*passo) for n in range(max(0,k),int(np.ceil((b-da)/passo-1e-6)))]
def giro_cassa(a,b,passo=B,g=.95): [put('kick',x,K_,g) for _,x in griglia(a,b,passo)]
def cappelli(a,b,g=.16): [put('drum',x,hat(.05 if k%4==2 else .026),g*(1.0 if k%2 else .55),(-.35 if k%2 else .3)) for k,x in griglia(a,b,B/4)]
def rullanti(a,b,g=.34): [put('drum',x,C_,g) for _,x in griglia(a,b,2*B,B)]
def bassi(a,b,fig=(0,.75,1.5,2.5,3),g=.5,c0=1500):
    for n in range(int(a/(4*B)),int(b/(4*B))+1):
        m,_=at_(n*4)
        for f in fig:
            x=(n*4+f)*B
            if a-1e-6<=x<b-1e-6: put('bass',x,basso(m if f!=2.5 else m+12,.32,c0),g)
def arpeggio(a,b,g=.2,c=3200,passo=B/4,su=0,dis=(0,2,1,3,2,0,3,1)):
    for k,x in griglia(a,b,passo): _,n=at_(x/B); put('arp',x,pizz(n[dis[k%8]]+su,.4,c*(1+.25*np.sin(k*.4))),g*(1 if k%4==0 else .72),.55*np.sin(k*1.1))
def tappeti(a,b,g=.3,c0=500,c1=1500,su=0):
    for n in range(int(a/(4*B)),int(np.ceil(b/(4*B)))):
        x,z=max(a,n*4*B),min(b,(n+1)*4*B)
        if z-x>.2: m,t=at_(n*4); put('pad',x,tappeto([m+12]+[y+su for y in t],z-x+.7,c0,c1,.5 if n==0 else .25),g)
# ---- il pezzo: cresce piano, si svuota sullo specchio, torna, e si chiude. Niente colpi, salite o soffi da trailer
s=lambda n: S[n][0]; e=lambda n: S[n][1]; sp=V['v3c'][0]-.15; fi=e('fine')
tappeti(0,s('fine')+2*B,.30,420,1300); tappeti(s('alto'),e('corpo'),.10,900,2400,12)
arpeggio(4*B,s('cruscotto'),.10,1700,B/2,-12); arpeggio(s('cruscotto'),sp,.13,2300,B/2); arpeggio(sp,e('fantasma'),.12,1700,B/2,-12); arpeggio(s('alto'),e('corpo'),.15,3000); arpeggio(s('voto'),e('coach'),.11,2200,B/2); arpeggio(s('strade'),e('strade'),.16,3400); arpeggio(s('gruppo'),e('gruppo'),.11,2100,B/2); arpeggio(s('fine'),fi-2.4,.14,3000)
giro_cassa(s('cruscotto'),sp,B,.8); giro_cassa(s('alto'),e('corpo'),B,.82); giro_cassa(s('voto'),e('coach'),2*B,.7); giro_cassa(s('strade'),e('strade'),B,.85); giro_cassa(s('gruppo'),e('gruppo'),2*B,.7); giro_cassa(s('fine'),fi-2.4,B,.8)
bassi(s('cruscotto'),sp,(0,1.5,3),.44,900); bassi(sp,e('fantasma'),(0,),.34,500); bassi(s('alto'),e('corpo'),(0,.75,1.5,2.5,3),.44,1100); bassi(s('voto'),e('coach'),(0,1.5,3),.40,800); bassi(s('strade'),e('strade'),(0,.75,1.5,2.5,3),.46,1200); bassi(s('gruppo'),e('gruppo'),(0,1.5,3),.40,800); bassi(s('fine'),fi-2.4,(0,1.5,3),.44,1000)
cappelli(s('cruscotto')+4*B,sp,.08); cappelli(s('misura'),e('corpo'),.11); cappelli(s('coach'),e('coach'),.06); cappelli(s('strade'),e('strade'),.13); cappelli(s('fine'),fi-2.4,.10)
rullanti(s('misura'),e('corpo'),.22); rullanti(s('strade'),e('strade'),.26)
h=q(fi-2.4); put('pad',h,tappeto([38,50,57,62,65,69],END-h,1900,350,.03),.46); put('kick',h,K_,.8); put('bass',h,basso(38,1.2,700),.4)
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
