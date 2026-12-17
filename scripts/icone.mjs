// Icone dell'app dal segno di Piega: scala graduata, ago e tacca rossa del massimo
// (identità in docs/DECISIONI.md). Scrive icons/icon.svg, icons/maskable.svg e le PNG
// (192, 512, maskable 512, apple-touch 180) e stampa il segno da incollare in LOGO (js/ui.js).
//   node scripts/icone.mjs
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../icons/', import.meta.url));
const R = Math.PI / 180, f = v => +v.toFixed(2);
const NOW = -38, MAX = -47; // ago e massimo: a sinistra, come una piega vera
// segno su 64×64, perno in basso al centro
function mark() {
  const cx = 32, cy = 44, r = 22, p = (a, rr) => [f(cx + rr * Math.sin(a * R)), f(cy - rr * Math.cos(a * R))];
  let s = '';
  for (let a = -60; a <= 60; a += 10) {
    const big = a % 30 === 0, [x1, y1] = p(a, r), [x2, y2] = p(a, r - (big ? 7 : 4));
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${big ? '#eceef1' : '#8d9099'}" stroke-width="${big ? 2.4 : 1.6}"/>`;
  }
  const [m1, n1] = p(MAX, r + 1.5), [m2, n2] = p(MAX, r + 8.5), [e1, e2] = p(NOW, r - 1);
  s += `<line x1="${m1}" y1="${n1}" x2="${m2}" y2="${n2}" stroke="#ff2a3d" stroke-width="3.6"/>`;
  s += `<line x1="${cx}" y1="${cy}" x2="${e1}" y2="${e2}" stroke="#eceef1" stroke-width="3.8"/><circle cx="${cx}" cy="${cy}" r="3.6" fill="#eceef1"/>`;
  return s;
}
const M = mark();
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#17181c"/>${M}</svg>`;
// maskable: fondo pieno fino al bordo, segno nella zona sicura (80% centrale)
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#17181c"/><g transform="translate(9.6 11) scale(.7)">${M}</g></svg>`;
// apple-touch: iOS arrotonda da solo, quadrato pieno
const full = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#17181c"/><g transform="translate(4.8 5.6) scale(.85)">${M}</g></svg>`;
writeFileSync(dir + 'icon.svg', icon);
writeFileSync(dir + 'maskable.svg', maskable);

const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch();
const page = await b.newPage();
for (const [svg, size, name, bg] of [[icon, 192, 'icon-192.png', 'transparent'], [icon, 512, 'icon-512.png', 'transparent'], [maskable, 512, 'icon-maskable-512.png', '#17181c'], [full, 180, 'apple-touch-icon.png', '#17181c']]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:${bg}}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: dir + name, omitBackground: bg === 'transparent' });
}
await b.close();
console.log(`<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#17181c" stroke="#2a2c32"/>${M}</svg>`);
