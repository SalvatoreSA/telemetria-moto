// La scena 3D dell'app girata come un film: stessa strada, stessa moto, stesso pilota e stessa piega (scena.js), ma di sera, sotto la pioggia, con fari, asfalto bagnato,
// nebbia e mosso di pellicola. Cambiano solo materiali e luci: la geometria è quella del replay, niente è spostato per farlo sembrare più piegato.
import * as T from '../../vendor/three.module.min.js';
import { Scena } from '../scena.js'; import { poseAt, locate } from '../../js/path3d.js'; import { vestiAttori, LUCI } from './attori.js';
import { ritmo as RT } from './copione.js'; import { RGBELoader } from '/scene/modelli/RGBELoader.js';

const RAD = Math.PI / 180, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), col = c => new T.Color(c);
const SCALA = 0.75;                                                                                    // si gira un po' più piccolo: le esposizioni, spostate di mezzo punto fra loro, ridanno il dettaglio
const NEBBIA = '#27333a';
const RUMORE = `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= 0.5; } return s; }`;

const FULL = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export class Film extends Scena {
  // o: { W, H, samples, look, altri, fantasmi: [colore o null], cielo }
  constructor(o) {
    super(o); const { scene, gl, world, cam } = this, W = this.W, H = this.H; cam.far = 14000; gl.shadowMap.type = T.PCFSoftShadowMap;
    // luci: cielo freddo, luna di taglio da dietro, faro, stop, lampo
    for (const l of scene.children.filter(q => q.isLight)) scene.remove(l); this.cieloLuce = new T.HemisphereLight('#8fa6b8', '#101416', 0.8); scene.add(this.cieloLuce);
    const luna = this.luna = new T.DirectionalLight('#c6d8e6', 2.3); luna.castShadow = true; luna.shadow.mapSize.set(1536, 1536); luna.shadow.bias = -0.0005; luna.shadow.normalBias = 0.025; Object.assign(luna.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 60 }); scene.add(luna, luna.target);
    this.viso = new T.PointLight('#ffd9ae', 0, 9, 1.6); scene.add(this.viso);
    this.sun = { position: new T.Vector3(), target: { position: new T.Vector3() } };                       // la scena madre muove il suo sole: qui non c'è più
    gl.shadowMap.autoUpdate = false; scene.fog = new T.FogExp2(NEBBIA, 0.0016); scene.background = null; this.fariDi = [this.me, ...this.altri.map(a => a.bike)].map((b, k) => this.faro(b, k, LUCI[k ? o.altri[k - 1].moto || 'naked' : o.moto || 'cbr']));
    this.altri.forEach(a => { a.bike.fade = () => {}; });
    this.scale.root.visible = false; this.axis.root.visible = false;
    this.opz = o; this.pioggia(); this.schizzi(); this.pellicola(W, H); this.gemme = new Map();
  }
  // quello che si carica: attori, cielo e superfici fotografate (Poly Haven, CC0)
  async prepara() {
    const o = this.opz, f = o.fantasmi || [], tl = new T.TextureLoader(), foto = async (n, colore) => { const t = await tl.loadAsync('/scene/modelli/' + n + '.jpg'); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 2; if (colore) t.colorSpace = T.SRGBColorSpace; return t; };
    const terna = async n => { const [d, nn, r] = await Promise.all([foto(n + '_diff', true), foto(n + '_nor'), foto(n + '_rough')]); return { d, n: nn, r }; }; [this.asfalto, this.prato, this.roccia, this.sassi, this.hdr] = await Promise.all([terna('asphalt_02'), terna('rocky_terrain_02'), terna('rock_face_03'), terna('stone_wall'), new RGBELoader().loadAsync('/scene/modelli/kloppenheim_07_puresky.hdr')]);
    this.cielo(); this.terra(); this.attori = [await vestiAttori(this.me, { tipo: o.moto || 'cbr', tempo: () => this.ora || 0, colore: o.look.color, tuta: o.look.tuta || o.look.color })]; for (const [k, a] of this.altri.entries()) this.attori.push(await vestiAttori(a.bike, { tipo: o.altri[k].moto || 'naked', capelli: k ? '#6b3a1c' : '#c79a5a', tempo: () => (this.ora || 0) + 3.7 * (k + 1), colore: o.altri[k].look.color, tuta: o.altri[k].look.tuta || o.altri[k].look.color, fantasma: f[k] })); return this;
  }
  faro(b, k, P) {
    const [, fy, fz] = P.fari[0], [, sy, sz] = P.stop;
    const s = new T.SpotLight('#ffe2ba', k ? 30 : 80, 90, 0.46, 0.75, 1.5); s.position.set(0, fy + 0.03, fz - 0.03); s.userData.i = s.intensity; s.target.position.set(0, -0.2, -13); b.sprung.add(s, s.target);
    const alone = (color, z, y, r, forza) => { const m = new T.Sprite(new T.SpriteMaterial({ map: this.macchia ||= macchia(), color: col(color).multiplyScalar(forza), blending: T.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); m.scale.setScalar(r); m.position.set(0, y, z); b.sprung.add(m); return m; };
    const punto = new T.Group(); punto.position.set(0, fy, fz); b.sprung.add(punto); for (const [x] of P.fari) { const c = new T.Mesh(new T.CircleGeometry(P.r, 20), new T.MeshBasicMaterial({ color: col('#fff0d8').multiplyScalar(9), side: T.DoubleSide })); c.position.x = x; c.rotation.x = -0.25; c.scale.set(1, 0.62, 1); punto.add(c); }
    const stop = new T.PointLight('#ff1c1c', 0.55, 5, 1.8); stop.position.set(0, sy, sz + 0.16); b.sprung.add(stop);
    const coda = new T.Mesh(new T.BoxGeometry(0.15, 0.028, 0.02), new T.MeshBasicMaterial({ color: col('#ff2020').multiplyScalar(5) })); coda.position.set(0, sy, sz); b.sprung.add(coda);
    return { s, a: alone('#ffd6a0', fz - 0.04, fy, 1.3, 1.1), r: alone('#ff2a20', sz + 0.05, sy, 0.55, 0.8), stop, punto, coda };
  }
  cielo() {
    const h = this.hdr; h.wrapS = T.RepeatWrapping; h.minFilter = h.magFilter = T.LinearFilter; this.uCielo = { uH: { value: h }, uLampo: { value: 0 }, uG: { value: 1 }, uR: { value: this.opz.cielo ?? 0.1 }, uN: { value: col(NEBBIA) } };
    const m = new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: this.uCielo, vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vD; uniform sampler2D uH; uniform float uLampo, uG, uR; uniform vec3 uN;
        void main() { vec3 d = normalize(vD); vec2 u = vec2(atan(d.z, d.x) * 0.15915494 + 0.5 + uR, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5); u.x = fract(u.x); vec3 c = textureLod(uH, u, 0.0).rgb; float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(l), c, 0.45) * vec3(0.86, 0.98, 1.08) * uG; c = min(c, vec3(1.2)); c = c * c * 1.35 + c * 0.16; c += uLampo * (0.25 + 2.0 * c); c = mix(uN, c, smoothstep(-0.01, 0.20, d.y)); gl_FragColor = vec4(c, 1.0); }` });
    let q = 0, n = 0; const A = h.image.data, f16 = x => T.DataUtils.fromHalfFloat(x), W = h.image.width, k = A.length / W / h.image.height; for (let i = 0; i < A.length / 2; i += k * 97) { q += (h.type === T.HalfFloatType ? f16(A[i + 1]) : A[i + 1]); n++; } this.uCielo.uG.value = 0.26 / (q / n);       // la foto è di notte: si porta a un'esposizione nota
    this.volta = new T.Mesh(new T.SphereGeometry(9000, 48, 24), m); this.volta.frustumCulled = false; this.volta.renderOrder = -10; this.scene.add(this.volta);
    // per i riflessi: lo stesso cielo, con le strisce di luce che disegnano il bordo di serbatoio e casco
    const s = new T.Scene(); s.add(new T.Mesh(new T.SphereGeometry(50, 32, 16), m)); const L = (x, y, z, w, h, k) => { const q = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(0.85 * k, 0.94 * k, k), side: T.DoubleSide })); q.position.set(x, y, z); q.lookAt(0, 0, 0); s.add(q); }; L(-20, 14, -6, 26, 3, 9); L(22, 10, 4, 20, 2.4, 7); L(0, 26, 10, 14, 5, 4);
    const p = new T.PMREMGenerator(this.gl), nudo = new T.Scene(); nudo.add(new T.Mesh(new T.SphereGeometry(50, 32, 16), m)); this.cieloSolo = p.fromScene(nudo, 0.01, 0.1, 100).texture; this.scene.environment = p.fromScene(s, 0.01, 0.1, 100).texture; this.scene.environmentIntensity = 0.9;
  }
  terra() {
    const { world } = this, w = this.uBagnato = { uAt: { value: new T.Vector2() }, uM: { value: 2 } };
    // testa: funzioni; colore: tinta e ruvidezza (scrive diffuseColor e ruv); nor: vettore da sommare alla normale del mondo
    const mondo = (mat, foto, testa, colore, nor, chiave, tetto = 0.05) => { mat.onBeforeCompile = s => { Object.assign(s.uniforms, w); let dich = ''; for (const [k, t] of Object.entries(foto)) for (const c of ['d', 'n', 'r']) { s.uniforms[k + c] = { value: t[c] }; dich += `uniform sampler2D ${k + c};\n`; }
      if (chiave === 'riga') s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');       // le strisce non hanno normali loro
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW, vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz; vN = ' + (chiave === 'riga' ? 'vec3(0.0, 1.0, 0.0)' : 'normalize(mat3(modelMatrix) * normal)') + ';');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW, vN; uniform vec2 uAt; uniform float uM; ${dich} ${RUMORE}\nfloat ruv; ${testa}`).replace('#include <color_fragment>', `#include <color_fragment>\nruv = roughness; float lontano = length(vW.xz - uAt); ${colore}`).replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(' + tetto.toFixed(3) + '));').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = ruv;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n{ vec3 q = vec3(0.0); ${nor} normal = normalize(normal + (viewMatrix * vec4(q, 0.0)).xyz); }`); }; mat.customProgramCacheKey = () => 'film-' + chiave; return mat; };
    const poly = k => ({ polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -2 * k }), std = o => new T.MeshStandardMaterial({ envMap: this.cieloSolo, ...o }), { asfalto: A_, prato: G_, roccia: R_, sassi: S_ } = this;
    // asfalto bagnato: la grana è quella della foto, le pozze la coprono e fanno da specchio
    const strada = mondo(std({ color: '#ffffff', roughness: 0.5, side: T.DoubleSide, envMapIntensity: 1.25 }), { a: A_ }, 'float pz; float pozza(vec2 p) { return smoothstep(0.47, 0.66, vn(p * 0.35) * 0.62 + vn(p * 1.3 + 3.0) * 0.30 + vn(p * 4.0) * 0.08); }',
      'pz = pozza(vW.xz); vec3 as = texture2D(ad, vW.xz * 0.36, uM).rgb; float mac = texture2D(ad, vW.xz * 0.043 + 0.3, uM).g; diffuseColor.rgb = as * mix(0.30, 0.62, smoothstep(0.1, 0.5, mac)) * mix(1.0, 0.5, pz); ruv = mix(0.36 + 0.34 * texture2D(ar, vW.xz * 0.36, uM).g, 0.10, pz);',
      'vec3 tn = texture2D(an, vW.xz * 0.36, uM).xyz * 2.0 - 1.0; q = vec3(tn.x, 0.0, -tn.y) * mix(0.75, 0.05, pz);', 'strada', 0.10);
    const riga = mondo(std({ color: '#ffffff', roughness: 0.6, side: T.DoubleSide, ...poly(2) }), { a: A_ }, '', 'vec3 as = texture2D(ad, vW.xz * 0.36, uM).rgb; float cons = smoothstep(0.16, 0.42, texture2D(ad, vW.xz * 0.9, uM).g + vn(vW.xz * 2.0) * 0.18); diffuseColor.rgb = mix(as * 0.5, vec3(0.36, 0.38, 0.39), cons);', 'vec3 tn = texture2D(an, vW.xz * 0.36, uM).xyz * 2.0 - 1.0; q = vec3(tn.x, 0.0, -tn.y) * 0.4;', 'riga');
    // monte: pascolo e sassi in piano, parete dove è ripido, neve in alto
    const tri = 'vec4 parete(sampler2D t, vec3 p, vec3 n) { vec3 b = pow(abs(n), vec3(4.0)); b /= b.x + b.y + b.z; return texture2D(t, p.zy, uM) * b.x + texture2D(t, p.xz, uM) * b.y + texture2D(t, p.xy, uM) * b.z; } float kr;';
    const monte = mondo(std({ color: '#ffffff', roughness: 0.92, envMapIntensity: 0.6 }), { g: G_, r: R_ }, tri, 'float rip = 1.0 - clamp(vN.y, 0.0, 1.0), nn = texture2D(gd, vW.xz * 0.0031, uM * 1.8).g; vec3 pr = texture2D(gd, vW.xz * 0.17, uM * 1.8).rgb * (0.55 + 1.3 * texture2D(gd, vW.xz * 0.021, uM * 1.8).g); vec3 ro = parete(rd, vW * 0.11, vN).rgb * (0.5 + 1.3 * parete(rd, vW * 0.013, vN).g); kr = smoothstep(0.07, 0.22, rip + (nn - 0.3) * 0.35); vec3 t = mix(pr * vec3(0.50, 0.56, 0.44), ro * vec3(0.62, 0.68, 0.72), kr); float neve = smoothstep(140.0, 420.0, vW.y + 380.0 * (nn - 0.3)) * (1.0 - smoothstep(0.30, 0.60, rip)); diffuseColor.rgb = mix(t * 1.25, vec3(0.36, 0.41, 0.46), neve); ruv = 0.95;',
      'vec3 a = texture2D(gn, vW.xz * 0.17, uM * 1.8).xyz * 2.0 - 1.0, b = parete(rn, vW * 0.11, vN).xyz * 2.0 - 1.0, c = texture2D(rn, vW.xz * 0.006, uM * 1.8).xyz * 2.0 - 1.0; q = mix(vec3(a.x, 0.0, -a.y) * 0.9, vec3(b.x, b.y, b.x - b.y) * 0.9, kr) + vec3(c.x, 0.0, -c.y) * 0.7 * smoothstep(120.0, 700.0, length(vW.xz - uAt)); if (uM > 0.0) q *= 0.3;', 'monte');
    const muro = mondo(std({ color: '#ffffff', roughness: 0.75, side: T.DoubleSide }), { s: S_ }, '', 'vec2 pm = vec2(abs(vN.x) > abs(vN.z) ? vW.z : vW.x, vW.y) * 0.32; diffuseColor.rgb = texture2D(sd, pm, uM).rgb * 0.42; ruv = 0.35 + 0.5 * texture2D(sr, pm, uM).g;', 'vec3 tn = texture2D(sn, vec2(abs(vN.x) > abs(vN.z) ? vW.z : vW.x, vW.y) * 0.32, uM).xyz * 2.0 - 1.0; q = (abs(vN.x) > abs(vN.z) ? vec3(0.0, tn.y, tn.x) : vec3(tn.x, tn.y, 0.0)) * 0.9;', 'muro');
    const ciglio = mondo(std({ color: '#ffffff', roughness: 0.85, side: T.DoubleSide }), { g: G_ }, '', 'diffuseColor.rgb = texture2D(gd, vW.xz * 0.4, uM).rgb * 0.45;', 'vec3 tn = texture2D(gn, vW.xz * 0.4, uM).xyz * 2.0 - 1.0; q = vec3(tn.x, 0.0, -tn.y);', 'ciglio');
    const via = new T.MeshBasicMaterial({ visible: false }); Object.assign(world.M, { road: strada, other: std({ color: '#1b1e21', roughness: 0.45, side: T.DoubleSide, ...poly(1) }), side: ciglio, line: riga, edge: via, tick: via, vc: via, fan: via, veil: via, text: Object.assign(via.clone(), { map: { dispose() {} } }), wall: muro });
    for (const m of [world.lnear, world.lmid, world.lfar]) m.material = monte; world.landMat = monte; const r = world.road.bind(world); world.road = p => { r(p); this.arredo(p); };
  }
  // guardrail e paletti coi catarifrangenti, dove una strada di montagna li ha: sul lato a valle e all'esterno delle curve
  arredo(p) {
    const cl = p.cl, { A } = this; if (!cl) return; const lama = new T.MeshStandardMaterial({ color: '#8d979f', roughness: 0.32, metalness: 0.85, side: T.DoubleSide }), palo = [], occhi = [], g = p.group;
    for (const s of [-1, 1]) {
      const pos = [], ix = [], prof = [[0, 0.44], [0.055, 0.50], [0, 0.565], [0.055, 0.63], [0, 0.69]]; let prev = -1, ult = -1e9, ulo = -1e9;
      for (const q of cl) {
        const o = q.w + 0.75, x = q.x + q.rx * s * o, z = q.z + q.rz * s * o, X = q.x + q.rx * s * (q.w + 9), Z = q.z + q.rz * s * (q.w + 9), giu = q.y - (world_(this.world, X, Z) ?? q.y), si = !q.br && !(q.lim[s < 0 ? 0 : 1] < o + 0.5) && giu > 1.1 && !A.lv[q.i];
        if (q.d - ulo > 12 && !A.lv[q.i]) { ulo = q.d; occhi.push([q.x + q.rx * s * (q.w + 0.45), q.y - 0.1, q.z + q.rz * s * (q.w + 0.45), q.h, s]); }
        if (!si) { prev = -1; continue; } const k = pos.length / 3; for (const [e, h] of prof) pos.push(x - q.rx * s * e, q.y + h - 0.05, z - q.rz * s * e); if (prev >= 0) for (let j = 0; j < 4; j++) ix.push(prev + j, k + j, prev + j + 1, prev + j + 1, k + j, k + j + 1); prev = k; if (q.d - ult > 4) { ult = q.d; palo.push([x + q.rx * s * 0.07, q.y + 0.18, z + q.rz * s * 0.07, q.h]); }
      }
      if (ix.length) { const b = new T.BufferGeometry(); b.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); b.setIndex(ix); b.computeVertexNormals(); const m = new T.Mesh(b, lama); m.castShadow = m.receiveShadow = true; g.add(m); (this.guardie ||= []).push(m); }
    }
    const m4 = new T.Matrix4(), q4 = new T.Quaternion(), Y = new T.Vector3(0, 1, 0), uno = new T.Vector3(1, 1, 1), I = (geo, mat, L, f = 0) => { if (!L.length) return; const i = new T.InstancedMesh(geo, mat, L.length); L.forEach((e, k) => { q4.setFromAxisAngle(Y, -e[3]); i.setMatrixAt(k, m4.compose(new T.Vector3(e[0], e[1] + f, e[2]), q4, uno)); }); i.castShadow = !f; i.frustumCulled = false; g.add(i); i.userData.L = L; i.userData.f = f; if (f) (this.paletti ||= []).push(i); else (this.guardie ||= []).push(i); };
    I(new T.BoxGeometry(0.07, 1.05, 0.1), lama, palo); I(new T.BoxGeometry(0.1, 1.0, 0.045), new T.MeshStandardMaterial({ color: '#cfd6db', roughness: 0.6 }), occhi, 0.45);
    for (const s of [-1, 1]) I(new T.BoxGeometry(0.055, 0.13, 0.055), new T.MeshBasicMaterial({ color: col(s < 0 ? '#ffd9a0' : '#ff3a1c').multiplyScalar(1.7) }), occhi.filter(e => e[4] === s), 0.8);
  }
  senzaPaletti() { for (const i of [...this.paletti || [], ...this.guardie || []]) i.visible = false; }
  // un paletto a due palmi dall'obiettivo è solo una macchia bianca: quelli troppo vicini non si disegnano
  sgombra(c) { const m = new T.Matrix4(), v = new T.Vector3(), q = new T.Quaternion(), Y = new T.Vector3(0, 1, 0); for (const i of this.paletti || []) { i.updateWorldMatrix(true, false); let n = 0; for (const [k, e] of i.userData.L.entries()) { v.set(e[0], e[1] + i.userData.f, e[2]).applyMatrix4(i.matrixWorld); const via = v.distanceTo(c.position) < 7; if (via) n++; if (via || i.userData.via) i.setMatrixAt(k, m.compose(v.set(e[0], e[1] + i.userData.f, e[2]), q.setFromAxisAngle(Y, -e[3]), via ? new T.Vector3(1e-4, 1e-4, 1e-4) : new T.Vector3(1, 1, 1))); } if (n || i.userData.via) i.instanceMatrix.needsUpdate = true; i.userData.via = n; } }
  // pioggia: fili corti attorno alla telecamera, fermi nel mondo mentre passa (la loro strada nel mosso la fa la pellicola)
  pioggia() {
    const N = 2600, p = new Float32Array(N * 6), a = new Float32Array(N * 2); let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < N; i++) { const x = r() * 24, y = r() * 14, z = r() * 24; p.set([x, y, z, x, y, z], i * 6); a.set([0, 1], i * 2); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('aK', new T.BufferAttribute(a, 1)); this.uPiove = { uC: { value: new T.Vector3() }, uT: { value: 0 }, uF: { value: 1 } };
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: this.uPiove, vertexShader: `attribute float aK; uniform vec3 uC; uniform float uT; varying float vA; void main() { vec3 L = vec3(24.0, 14.0, 24.0), p = position + vec3(1.2, -9.0, 0.6) * uT; p = mod(p - uC + L * 0.5, L) - L * 0.5 + uC; p += vec3(0.035, -0.26, 0.018) * aK; vec4 v = modelViewMatrix * vec4(p, 1.0); vA = (1.0 - aK * 0.7) * smoothstep(0.8, 3.0, -v.z) * (1.0 - smoothstep(7.0, 12.0, -v.z)); gl_Position = projectionMatrix * v; }`, fragmentShader: 'varying float vA; uniform float uF; void main() { gl_FragColor = vec4(vec3(0.55, 0.68, 0.78) * vA * 0.30 * uF, 1.0); }' });
    const l = new T.LineSegments(g, m); l.frustumCulled = false; this.scene.add(l); this.gocce = l;
  }
  // acqua alzata dalle ruote: ogni goccia nasce a un metro preciso di strada, così ogni fotogramma si disegna da solo
  schizzi() {
    const N = 1500, M = N + 700, g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(M * 3), 3)); g.setAttribute('aS', new T.BufferAttribute(new Float32Array(M * 2), 2)); this.sz = g; this.nSz = N;
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uH: { value: this.H * SCALA } }, vertexShader: 'attribute vec2 aS; uniform float uH; varying float vA; void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); vA = aS.x * smoothstep(2.2, 5.0, -v.z); gl_PointSize = clamp(aS.y * uH / max(0.3, -v.z), 1.0, 120.0); gl_Position = projectionMatrix * v; }', fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.62, 0.74, 0.84) * vA * (1.0 - smoothstep(0.1, 1.0, d)), 1.0); }' });
    const p = new T.Points(g, m); p.frustumCulled = false; this.scene.add(p); this.acqua = p;
  }
  spruzza(t, forza = 1) {
    const { A, sz, nSz } = this, P = sz.attributes.position, S = sz.attributes.aS, H = (k, j) => { const v = Math.sin(k * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); }, life = 620, dt = life / nSz, k0 = Math.floor(t / dt); let n = 0; const c = new T.Vector3();
    for (let q = 0; q < nSz; q++) {
      const k = k0 - q, tn = k * dt, e = (t - tn) / 1000; if (tn < 0) continue; const p = poseAt(A, locate(A.t, tn)), v = p.s / 3.6, cs = Math.cos(p.hd), sn = Math.sin(p.hd), post = H(k, 1) < 0.72, off = post ? -0.72 : 0.72, lato = (H(k, 2) - 0.5) * 2, bruma = H(k, 3) < 0.35, su = (bruma ? 0.8 : 1.9) * H(k, 4) * Math.min(1.2, v / 14), av = v * (bruma ? 0.45 : 0.62) * (0.6 + 0.4 * H(k, 5)), ls = lato * (0.5 + 1.5 * H(k, 6)) - Math.sign(p.lean) * 0.4;
      const f = off + av * e * (1 - e * 0.5), r = (p.lane || 0) + lato * 0.06 + ls * e, y = Math.max(0.02, 0.05 + su * e - (bruma ? 0.8 : 4.9) * e * e); c.set(p.x + sn * f + cs * r, p.y + y, p.z - cs * f + sn * r); P.setXYZ(n, c.x, c.y, c.z);
      const u = e * 1000 / life; S.setXY(n, (bruma ? 0.022 : 0.32 * H(k, 7)) * (1 - u) ** 1.5 * forza * Math.min(1, v / 9), bruma ? 0.12 + u * 0.75 : 0.010 + 0.014 * H(k, 8)); n++;
    }
    // il colpo: una corona d'acqua che esplode dalle due ruote e ricade prima del colpo dopo
    const da = RT.da, p0 = poseAt(A, locate(A.t, t)), cs = Math.cos(p0.hd), sn = Math.sin(p0.hd), fz = RT.f * forza; if (da < 0.5 && !RT.buio) for (let q = 0; q < 700; q++) {
      const j = q + RT.k * 811, dietro = q % 3 > 0, ang = H(j, 1) * Math.PI * 2, bruma = q % 5 === 0, vr = (bruma ? 3.2 : 4.2) * H(j, 2), vy = (bruma ? 0.7 : 3.4) * H(j, 3) ** 2.2 * (1.15 - 0.6 * H(j, 2)), fr = 1 - Math.exp(-da * 5), f = (dietro ? -0.72 : 0.72) + Math.cos(ang) * vr * fr * 0.28 - (dietro ? 2.2 : 0.5) * fr * H(j, 4) ** 1.5, r = (p0.lane || 0) + Math.sin(ang) * vr * fr * 0.36, y = Math.max(0.02, 0.05 + vy * da - 4.9 * da * da * (bruma ? 0.2 : 1)), u = da / 0.5;
      P.setXYZ(n, p0.x + sn * f + cs * r, p0.y + y, p0.z - cs * f + sn * r); S.setXY(n, (bruma ? 0.035 : 1.5 * H(j, 5) ** 2) * (1 - u) ** 1.3 * fz, bruma ? 0.20 + 0.8 * u : 0.014 + 0.030 * H(j, 6) ** 2); n++;
    }
    sz.setDrawRange(0, n); P.needsUpdate = S.needsUpdate = true;
  }
  // pellicola: più esposizioni nello stesso fotogramma (mosso), alone delle luci, contrasto, grana
  pellicola(W, H) {
    const rt = (w, h, o = {}) => new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: false, ...o }), q = this.quad = new T.Mesh(new T.PlaneGeometry(2, 2)); q.frustumCulled = false; this.sq = new T.Scene(); this.sq.add(q); this.oc = new T.Camera(); this.rt = rt(Math.round(W * SCALA), Math.round(H * SCALA), { depthBuffer: true }); this.acc = rt(W, H, { type: T.FloatType });
    const mat = (f, u, o = {}) => new T.ShaderMaterial({ vertexShader: FULL, fragmentShader: 'varying vec2 vUv;\n' + f, uniforms: u, depthTest: false, depthWrite: false, ...o });
    this.pSomma = mat('uniform sampler2D a; uniform float k; void main() { gl_FragColor = vec4(min(texture2D(a, vUv).rgb, vec3(24.0)) * k, 1.0); }', { a: { value: null }, k: { value: 1 } }, { blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, transparent: true });
    this.liv = Array.from({ length: 6 }, (_, i) => [rt(W >> (i + 1), H >> (i + 1)), rt(W >> (i + 1), H >> (i + 1))]);
    this.pGiu = mat('uniform sampler2D a; uniform vec2 d; uniform float s; void main() { vec3 c = texture2D(a, vUv).rgb * 4.0; c += texture2D(a, vUv + d * vec2(1.0, 1.0)).rgb + texture2D(a, vUv + d * vec2(-1.0, 1.0)).rgb + texture2D(a, vUv + d * vec2(1.0, -1.0)).rgb + texture2D(a, vUv - d).rgb; c /= 8.0; if (s > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(s, s * 2.6, l); } gl_FragColor = vec4(c, 1.0); }', { a: { value: null }, d: { value: new T.Vector2() }, s: { value: 0 } });
    this.pSu = mat('uniform sampler2D a, b; uniform vec2 d; void main() { vec3 c = vec3(0.0); for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) c += texture2D(a, vUv + d * vec2(i, j)).rgb * (i == 0 ? 2.0 : 1.0) * (j == 0 ? 2.0 : 1.0); gl_FragColor = vec4(texture2D(b, vUv).rgb + c / 16.0, 1.0); }', { a: { value: null }, b: { value: null }, d: { value: new T.Vector2() } });
    this.pFine = mat(`uniform sampler2D a, b; uniform float uT, uE, uF, uV; ${RUMORE}
      vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
      void main() { vec2 c = vUv - 0.5; float r2 = dot(c, c); vec3 k = vec3(texture2D(a, vUv - c * r2 * 0.006).r, texture2D(a, vUv).g, texture2D(a, vUv + c * r2 * 0.006).b); k += texture2D(b, vUv).rgb * 0.13; k *= uE * (1.0 - uV * smoothstep(0.12, 0.62, r2)); k += uF;
        k = aces(k); float l = dot(k, vec3(0.2126, 0.7152, 0.0722)), rosso = smoothstep(0.02, 0.22, k.r - max(k.g, k.b)); k = mix(vec3(l), k, mix(0.74, 1.14, rosso)); k = mix(k, k * vec3(0.90, 1.0, 1.07), (1.0 - rosso) * (1.0 - l)); k = pow(k, vec3(1.0 / 2.2)); k = mix(k, k * k * (3.0 - 2.0 * k), 0.38); k += (h21(vUv * 913.7 + fract(uT) * 71.0) - 0.5) * 0.030; gl_FragColor = vec4(k, 1.0); }`, { a: { value: null }, b: { value: null }, uT: { value: 0 }, uE: { value: 1 }, uF: { value: 0 }, uV: { value: 0.55 } });
    this.gl.toneMapping = T.NoToneMapping; this.vero = this.gl.render.bind(this.gl); this.gl.autoClear = true;
  }
  // macchina libera: da e a sono in metri sulla moto dritta (x destra, y su, z dietro); per i primi piani
  mira(c, da, a, fov) { const h = this.me.rider.head; this.me.root.updateMatrixWorld(true); const q = new T.Vector3(); h.getWorldPosition(q); const y = this.me.root.rotation.y, giro = v => new T.Vector3(...v).applyAxisAngle(new T.Vector3(0, 1, 0), y); c.position.copy(q).add(giro(da)); c.up.set(0, 1, 0); c.lookAt(q.clone().add(giro(a))); c.fov = fov; c.near = 0.1; }
  passo(mat, to) { this.quad.material = mat; this.gl.setRenderTarget(to); this.vero(this.sq, this.oc); }
  // t: istante del giro (ms); scatto(t, u) → [inquadratura, opzioni]; u: 0-1 dentro il mosso. o: { ms: quanto giro passa in un fotogramma, n: esposizioni, lampo, esp, buio, piove, orologio (s) }
  gira(t, scatto, o = {}) {
    const { gl } = this, n = o.n || 4, dur = (o.ms ?? 33) * 0.55 * Math.min(1.8, RT.v); o = { ...o, lampo: (o.lampo || 0) + RT.e * 0.34, esp: (o.esp ?? 1.9) * (0.9 - 0.72 * RT.buio) }; gl.setRenderTarget(this.acc); gl.setClearColor('#000', 1); gl.clear(); this.pSomma.uniforms.k.value = 1 / n; this.pSomma.uniforms.a.value = this.rt.texture; let R;
    for (let k = 0; k < n; k++) { this.ora = o.clock || 0; this.prima = k === (n >> 1); const u = n > 1 ? k / (n - 1) - 0.5 : 0; this.punta = [((k * 0.7549 + 0.1) % 1) - 0.5, ((k * 0.5698 + 0.3) % 1) - 0.5]; gl.shadowMap.needsUpdate = !k; const [s, q] = scatto(u); R = this.espone(t + u * dur, s, q, { ...o, clock: (o.clock || 0) + u * 0.018 }); gl.autoClear = false; this.passo(this.pSomma, this.acc); gl.autoClear = true; }
    let src = this.acc.texture; this.liv.forEach(([a], i) => { this.pGiu.uniforms.a.value = src; this.pGiu.uniforms.d.value.set(1 / a.width, 1 / a.height); this.pGiu.uniforms.s.value = i ? 0 : 0.75; this.passo(this.pGiu, a); src = a.texture; });
    for (let i = this.liv.length - 2; i >= 0; i--) { const [a, b] = this.liv[i]; this.pSu.uniforms.a.value = src; this.pSu.uniforms.b.value = a.texture; this.pSu.uniforms.d.value.set(1 / (a.width >> 1), 1 / (a.height >> 1)); this.passo(this.pSu, b); src = b.texture; }
    const f = this.pFine.uniforms; f.a.value = this.acc.texture; f.b.value = src; f.uT.value = o.clock || 0; f.uE.value = (o.esp ?? 1.9) * (1 + (o.lampo || 0) * 0.6); f.uF.value = (o.lampo || 0) * 0.02; f.uV.value = o.vig ?? 0.6; this.passo(this.pFine, null); return R;
  }
  espone(t, shot, q, o) {
    const { gl, cam } = this; let R; this.attori[0].P.sguardo = o.sguardo || 0; for (const a of this.attori) a.P.cenno = cenno(o.cenno ?? 1); gl.render = (sc, c) => {                                              // la scena madre muove tutto e poi disegna: qui si aggiungono le luci e si va sulla pellicola
      for (const a of this.attori) a.lega(); this.attori[0].P.nascondi(!!q?.casco); const m = this.me.root.position, a = o.luna ?? 2.3, h = this.me.root.rotation.y; this.luna.position.set(m.x + Math.sin(a - h) * 24, m.y + 15, m.z + Math.cos(a - h) * 24); this.luna.target.position.copy(m); this.luna.intensity = 2.3 * (o.taglio ?? 1) + (o.lampo || 0) * 10; this.cieloLuce.intensity = 0.75 * (o.cieloK ?? 1) + (o.lampo || 0) * 0.7;
      this.sgombra(c); this.volta.position.copy(c.position); c.far = 14000; if (o.macchina) o.macchina(c, this); c.fov *= (1 - 0.075 * RT.e) * (o.stringi && RT.k % 4 > 1 ? o.stringi : 1); c.rotateZ(Math.sin(RT.da * 46) * 0.011 * RT.e * (RT.k % 2 ? 1 : -1)); c.updateProjectionMatrix(); this.uCielo.uLampo.value = (o.lampo || 0) * 0.5; this.uBagnato.uAt.value.set(m.x, m.z); this.uBagnato.uM.value = (o.ms ?? 33) > 10 ? 2 : 0; this.uPiove.uC.value.copy(c.position); this.uPiove.uT.value = o.clock * (o.lento ?? 1); this.uPiove.uF.value = (o.piove ?? 1) * n_(o); this.scene.fog.density = o.nebbia ?? 0.0016;
      const v = new T.Vector3(); this.fariDi.forEach((f, k) => { f.punto.getWorldPosition(v); const d = new T.Vector3(0, 0, -1).transformDirection(this.me.root.matrixWorld), w = v.clone().sub(c.position).negate().normalize(), da = clamp(d.dot(w)); f.a.material.opacity = da ** 2 * (o.alone ?? 1) * (0.75 + 0.6 * RT.e) * (1 - RT.buio * 0.6); f.s.intensity = f.s.userData.i * (0.8 + 1.1 * RT.e); f.r.material.opacity = clamp(-d.dot(w)) ** 2; f.stop.intensity = 0.03 + 0.5 * clamp(-d.dot(w)); f.a.scale.setScalar((1.0 + 1.6 * da ** 6) * (1 + 0.45 * RT.e)); });
      const L = o.viso || [0, 1.1, -1.6, 0]; v.set(L[0], L[1], L[2]); this.me.root.localToWorld(v); this.viso.position.copy(v); this.viso.intensity = L[3]; this.gocce.visible = (o.piove ?? 1) > 0 && this.prima;       // i fili di pioggia si posano una volta sola per fotogramma: ripetuti a ogni esposizione sembrano rigati
      this.spruzza(t, o.acqua ?? 1); const J = this.punta || [0, 0]; c.projectionMatrix.elements[8] += J[0] * 2 / this.rt.width; c.projectionMatrix.elements[9] += J[1] * 2 / this.rt.height; c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); gl.setRenderTarget(this.rt); this.vero(sc, c);
    };
    try { R = super.disegna(t, shot, { scala: 0, ventaglio: false, cartelli: false, ...q }); } finally { gl.render = this.vero; } this.scale.root.visible = this.axis.root.visible = false; return R;
  }
}
// il casco segna il tempo: giù sul colpo, su piano
const cenno = k => k * 0.17 * RT.f * Math.min(1, RT.da / 0.05) * Math.exp(-RT.da / 0.16) * (1 - RT.buio);
const n_ = o => (o.n || 4) * 0.8;
const world_ = (w, x, z) => { const h = w.dem(x, z); return isNaN(h) || w.base == null ? null : h - w.base; };
function macchia() { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64); for (let i = 0; i <= 12; i++) { const u = i / 12; r.addColorStop(u, `rgba(255,255,255,${((1 - u) ** 3).toFixed(3)})`); } g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); }
