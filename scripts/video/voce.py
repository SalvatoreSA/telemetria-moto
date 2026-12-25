# La voce del video: «giovanni» di Pocket TTS (Kyutai, CC BY 4.0, nata da una registrazione CC0 di Common Voice), scelta dal proprietario ascoltando i provini.
#   python voce.py prese [paragrafo…]   SEMI=1,2,3…  → <lavoro>/voce/prese/<paragrafo>-<seme>.wav   (un paragrafo in un fiato: frase per frase suona da annuncio)
#   python voce.py scegli               → trascrive ogni presa, scarta quelle che sbagliano una parola, tiene la più vicina al provino → scelte.json (si può correggere a mano)
#   python voce.py taglia [battuta…]     → <lavoro>/voce/<battuta>.wav a 48 kHz e durate.json; ogni battuta si riascolta da sola.  In scelte.json "solo": {"v0a": "provino-0"} prende una battuta da un'altra presa
# Serve un ambiente con pocket-tts e faster-whisper. Chi monta non sente: qui si controllano parole, ritmo e altezza, il resto lo giudica il proprietario.
import sys, os, re, json, glob, subprocess, tempfile, difflib, numpy as np
QUI=os.path.dirname(os.path.abspath(__file__)); L=os.environ.get('LAVORO') or os.path.join(tempfile.gettempdir(),'piega-video'); D=os.path.join(L,'voce'); PRESE=os.path.join(D,'prese'); os.makedirs(PRESE,exist_ok=True)
C=json.loads(subprocess.check_output(['node','-e',"import(process.argv[1]).then(m=>console.log(JSON.stringify({V:Object.fromEntries(Object.entries(m.VOCI).map(([k,v])=>[k,v[0]])),P:m.PARAGRAFI})))",os.path.join(QUI,'copione.js')])); V,P=C['V'],C['P']
CIFRE={'3d':'tre dì','14':'quattordici','14°':'quattordici gradi','3':'tre','21':'ventuno','70':'settanta','3.000':'tremila','3000':'tremila','80':'ottanta','300':'trecento','2':'due','1':'un','km':'chilometri','com':'come','àifon':'iphone'}
def parole(t): return [w for x in re.sub(r"[^\w°àèéìòù]+",' ',t.lower().replace('’',"'").replace('3.000','3000')).split() for w in CIFRE.get(x,x).split()]
def whisper():
    from faster_whisper import WhisperModel
    m=os.environ.get('WHISPER') or (sorted(glob.glob(os.path.join(D,'modelli/hub/models--Systran--faster-whisper-medium/snapshots/*')))+['medium'])[0]; return WhisperModel(m,device='cpu',compute_type='int8',cpu_threads=int(os.environ.get('FILI',4)))
def ascolta(W,y,sr):
    import librosa
    s,_=W.transcribe(librosa.resample(y.astype(np.float32),orig_sr=sr,target_sr=16000),language='it',word_timestamps=True,beam_size=5,condition_on_previous_text=False); s=list(s); return ' '.join(x.text.strip() for x in s),[w for x in s for w in x.words]
def errori(att,avuto):
    a,b=parole(att),parole(avuto); return [(' '.join(a[i:j]),' '.join(b[k:l])) for o,i,j,k,l in difflib.SequenceMatcher(None,a,b,autojunk=False).get_opcodes() if o!='equal']
def altezza(y,sr):
    import librosa
    y=librosa.resample(y.astype(np.float32),orig_sr=sr,target_sr=16000); f,_,_=librosa.pyin(y,fmin=60,fmax=320,sr=16000,frame_length=1024); f=f[~np.isnan(f)]; return float(np.median(f)),float(12*np.log2(np.percentile(f,90)/np.percentile(f,10)))
def prese(quali):
    import torch, soundfile as sf
    torch.set_num_threads(int(os.environ.get('FILI',2))); from pocket_tts import TTSModel
    M=TTSModel.load_model(language='italian_24l'); S=M.get_state_for_audio_prompt('giovanni')
    for s in [int(x) for x in os.environ.get('SEMI','1,2,3,4').split(',')]:
        for p in quali or P:
            f=os.path.join(PRESE,f'{p}-{s}.wav')
            if os.path.exists(f): continue
            torch.manual_seed(s); y=M.generate_audio(S,' '.join(V[k] for k in P[p])).squeeze().cpu().numpy(); sf.write(f,y,M.sample_rate); print(p,s,round(len(y)/M.sample_rate,1),flush=True)
PROVINO=['v0a','v2a','v2b','v4a','v0d','v6a']        # le battute che stanno, uguali, nel provino che il proprietario ha scelto
def scegli():
    import soundfile as sf
    W=whisper(); G=os.path.join(PRESE,'giudizi.json'); R=json.load(open(G)) if os.path.exists(G) else {}
    for f in sorted(glob.glob(os.path.join(PRESE,'*-*.wav'))):
        n=os.path.basename(f)[:-4]; p=n.rsplit('-',1)[0]
        if n in R or p not in P: continue
        y,sr=sf.read(f); t,w=ascolta(W,y,sr); e=errori(' '.join(V[k] for k in P[p]),t); h,esc=altezza(y,sr); pause=[round(b.start-a.end,2) for a,b in zip(w,w[1:]) if b.start-a.end>.15]; dur=w[-1].end-w[0].start; sil=sum(c in 'aeiouàèéìòù' for c in ''.join(V[k] for k in P[p]).lower())
        R[n]=dict(testo=t,errori=e,ritmo=round(sil/max(.1,dur-sum(pause)),2),altezza=round(h),escursione=round(esc,1),pause=pause,sicura=round(float(np.mean([q.probability for q in w])),3),peggiore=min((round(q.probability,2),q.word.strip()) for q in w)); json.dump(R,open(G,'w'),ensure_ascii=False,indent=1); print(n,R[n]['errori'] or 'ok',R[n]['ritmo'],R[n]['altezza'],R[n]['escursione'],R[n]['sicura'],R[n]['peggiore'],flush=True)
    # il provino scelto: 6,1 sillabe al secondo, 96 Hz
    voto=lambda r: len(r['errori'])*5+abs(r['ritmo']-6.1)*.8+abs(12*np.log2(r['altezza']/97))*.35+max([0]+[x-.75 for x in r['pause']])*2+(1-r['sicura'])*8+max(0,.5-r['peggiore'][0])*1.5
    S={p:min((n for n in R if n.rsplit('-',1)[0]==p),key=lambda n:voto(R[n]),default=None) for p in P}; F=os.path.join(PRESE,'scelte.json'); solo=json.load(open(F)).get('solo',{}) if os.path.exists(F) else {}; json.dump({**S,'solo':solo},open(F,'w'),indent=1)
    for p,n in S.items(): print(f"{p:9} → {n} voto {voto(R[n]):.2f} {R[n]['errori'] or 'parole esatte'} · {R[n]['testo']}" if n else f'{p} manca')
def taglia(quali):
    import soundfile as sf, librosa
    W=whisper(); S=json.load(open(os.path.join(PRESE,'scelte.json'))); solo=S.pop('solo',{}); F=os.path.join(L,'durate.json'); T=json.load(open(F)) if quali else {}; pausa=T.pop('fra',{}); P['provino']=PROVINO
    for p,n,tieni in [(p,n,[k for k in P[p] if k not in solo]) for p,n in S.items()]+[(t.rsplit('-',1)[0],t,[k for k in solo if solo[k]==t]) for t in sorted(set(solo.values()))]:
        if quali: tieni=[k for k in tieni if k in quali]
        if not tieni: continue
        y,sr=sf.read(os.path.join(PRESE,n+'.wav')); a=y[np.abs(y)>.02*np.abs(y).max()]; y=y*.1/np.sqrt((a**2).mean()); _,w=ascolta(W,y,sr); w=[(x,q) for q in w for x in parole(q.word)]; att=[(x,k) for k in P[p] for x in parole(V[k])]; m=difflib.SequenceMatcher(None,[x for x,_ in att],[x for x,_ in w],autojunk=False).get_matching_blocks(); di={a+i:w[b+i][1] for a,b,k in m for i in range(k)}
        h=int(sr*.01); e=np.sqrt(np.convolve(y**2,np.ones(h*2)/(h*2),'same'))[::h]; soglia=max(10**(-46/20),np.percentile(e,95)*.012); voce=e>soglia
        idx={k:[i for i,(_,q) in enumerate(att) if q==k] for k in P[p]}; tagli=[0.0]
        for a,b in zip(P[p],P[p][1:]):          # il taglio sta a metà del silenzio più lungo fra l'ultima parola di una battuta e la prima della prossima (il più corto può essere la «t» di «parti»)
            u=next(di[i] for i in reversed(idx[a]) if i in di); s=next(di[i] for i in idx[b] if i in di); i0=int((u.start+u.end)*50); i1=max(i0+3,int((s.start+s.end)*50)); zitto=e[i0:i1]<soglia*1.6; giri=[]; k=0
            while k<len(zitto):
                if zitto[k]: k1=k+int(np.argmin(np.r_[zitto[k:],False])); giri.append((k1-k,(k+k1)/2)); k=k1
                else: k+=1
            tagli.append((i0+(max(giri)[1] if giri else int(np.argmin(e[i0:i1]))))/100)
        tagli.append(len(y)/sr); fine=None
        for k,a,b in zip(P[p],tagli,tagli[1:]):
            v=np.where(voce[int(a*100):int(b*100)])[0]; i,j=max(a,a+v[0]/100-.06),min(b,a+v[-1]/100+(.32 if b==tagli[-1] else .16)); z=y[int(i*sr):int(j*sr)].astype(np.float64); r=int(.012*sr); z[:r]*=np.linspace(0,1,r); r=int(.05*sr); z[-r:]*=np.linspace(1,0,r)        # in fondo alla presa più coda: la «k» di «link» è un soffio dopo il silenzio
            if fine is not None and p!='provino': pausa[k]=round(i-fine,3)
            fine=j
            if k not in tieni: continue
            z=librosa.resample(z,orig_sr=sr,target_sr=48000); T[k]=round(len(z)/48000,3); sf.write(os.path.join(D,k+'.wav'),z,48000,subtype='PCM_16'); t,_=ascolta(W,z,48000); print(f"{k:4} {T[k]:5.2f}s pausa prima {pausa.get(k,0):.2f} {errori(V[k],t) or 'ok'} · {t}",flush=True)
    print('voce in tutto',round(sum(T.values()),1),'s'); json.dump({**T,'fra':pausa},open(F,'w'),indent=1)
{'prese':lambda:prese(sys.argv[2:]),'scegli':scegli,'taglia':lambda:taglia(sys.argv[2:])}[sys.argv[1] if len(sys.argv)>1 else 'scegli']()
