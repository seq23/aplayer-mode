// THE STORE IMAGES from the app's own screens (capture.mjs): the 10 App Store shots (1320 x 2868, Apple's 6.9" iPhone
// size), the 8 Google Play phone shots (1080 x 1920), the Play 7" and 10" tablet shots (the app's own screen at that
// size with no words or frame added: Google asks large-screen shots to carry only the app) and the Play feature graphic
// (1024 x 500), as storyboard.json lists them, and the file lists in ../../store/app-store.json and google-play.json.
// Brand: design-a-player-mode (stone, ink, moss kicker, brass highlighter; Outfit 600 headings, Nunito Sans body). The
// web preview has no phone status bar, so the phone shows a plain band in the screen's own colour above the screen (no
// invented time or signal): with the camera island on the iPhone, without it on Android. The phone runs off the bottom
// edge so the screen's text is readable at the size a store shows the picture.
// Every image is an RGB PNG with no alpha channel (App Store Connect refuses transparency).
//   node scripts/store-shots/compose.mjs <phone screens> <7" tablet screens> <10" tablet screens>
// Needs playwright, sharp, @expo-google-fonts/outfit and nunito-sans resolvable from apps/mobile, and Chrome installed.
import { chromium } from 'playwright';
import sharp from 'sharp';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const [screens, tab7, tab10] = process.argv.slice(2);
if (!screens || !tab7 || !tab10) { console.error('usage: compose.mjs <phone screens> <tab7 screens> <tab10 screens>'); process.exit(2); }
const board = JSON.parse(fs.readFileSync(here('./storyboard.json'), 'utf8'));
const store = here('../../store/');
// The fonts sit in apps/mobile/node_modules or, after a workspace install, the repo root's node_modules.
const fontFile = (pkg, f) => [`../../node_modules/@expo-google-fonts/${pkg}/${f}`, `../../../../node_modules/@expo-google-fonts/${pkg}/${f}`].map(here).find((x) => fs.existsSync(x)) ?? here(`../../node_modules/@expo-google-fonts/${pkg}/${f}`);
const font = (pkg, f) => 'data:font/ttf;base64,' + fs.readFileSync(fontFile(pkg, f)).toString('base64');
const FONTS = `@font-face{font-family:Outfit;font-weight:600;src:url(${font('outfit', '600SemiBold/Outfit_600SemiBold.ttf')})}
@font-face{font-family:Nunito;font-weight:400;src:url(${font('nunito-sans', '400Regular/NunitoSans_400Regular.ttf')})}
@font-face{font-family:Nunito;font-weight:600;src:url(${font('nunito-sans', '600SemiBold/NunitoSans_600SemiBold.ttf')})}`;
const C = { stone: '#E9E5DE', ink: '#1E1C19', moss: '#3E4B3C', brass: '#A39780', mark: '#D9CDB0' };
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const head = (s) => esc(s).replace(/==(.+?)==/g, '<mark>$1</mark>');
async function screen(name) {
  const f = `${screens}/${name}.png`;
  if (!fs.existsSync(f)) throw Error(`NO_SCREEN ${name}: not in ${screens}`);
  const m = await sharp(f).metadata();
  if (m.width !== 1320 || m.height !== 2868) throw Error(`SCREEN_SIZE ${name}: ${m.width}x${m.height}, want 1320x2868`);
  // The band above the screen takes the screen's own top colour (stone on light screens, ink on the dark call screen).
  const { data } = await sharp(f).extract({ left: 660, top: 2, width: 1, height: 1 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { uri: 'data:image/png;base64,' + fs.readFileSync(f).toString('base64'), top: `rgb(${data[0]},${data[1]},${data[2]})` };
}
// band = the stone band (in screen pixels at 1320 wide) that stands in for the status bar.
const LAYOUT = {
  appstore: { W: 1320, H: 2868, pad: 96, rule: 112, kick: 40, h1: 108, note: 36, capTop: 156, phoneW: 1040, phoneTop: 720, bezel: 18, radius: 140, band: 150, island: true },
  play: { W: 1080, H: 1920, pad: 72, rule: 72, kick: 29, h1: 72, note: 27, capTop: 100, phoneW: 780, phoneTop: 472, bezel: 12, radius: 58, band: 80, island: false },
};
// The least of the phone's height that stays on the picture.
const SHOWN = 0.8;
function page(L, s, { uri, top }) {
  const scale = L.phoneW / 1320, screenH = Math.round((2868 + L.band) * scale), left = Math.round((L.W - L.phoneW - 2 * L.bezel) / 2);
  return `<!doctype html><html><head><style>${FONTS}
  html,body{margin:0;width:${L.W}px;height:${L.H}px;overflow:hidden;background:${C.stone};color:${C.ink}}
  .rule{position:absolute;left:${L.pad}px;top:${L.rule}px;width:${Math.round(L.pad * 0.9)}px;height:${Math.round(L.h1 / 14)}px;background:${C.brass}}
  .cap{position:absolute;left:${L.pad}px;top:${L.capTop}px;width:${L.W - 2 * L.pad}px;display:flex;flex-direction:column;gap:${Math.round(L.kick * 0.6)}px}
  .kicker{font:600 ${L.kick}px/1.1 Nunito;letter-spacing:.1em;color:${C.moss};text-transform:uppercase}
  h1{margin:0;font:600 ${L.h1}px/1.08 Outfit;letter-spacing:-.015em}
  mark{background:linear-gradient(transparent 58%,${C.mark} 58%,${C.mark} 92%,transparent 92%);color:inherit;padding:0 .05em;margin:0 -.05em}
  .note{font:600 ${L.note}px/1.2 Nunito;color:${C.moss};display:flex;align-items:center;gap:.5em}
  .note:before{content:'';width:.42em;height:.42em;border-radius:50%;background:${C.moss}}
  .phone{position:absolute;left:${left}px;top:${L.phoneTop}px;width:${L.phoneW}px;height:${screenH}px;border:${L.bezel}px solid ${C.ink};border-radius:${L.radius}px;overflow:hidden;background:${top};
    box-shadow:0 ${Math.round(L.h1 * 0.4)}px ${Math.round(L.h1 * 1.1)}px rgba(40,35,25,.22),0 0 0 ${Math.max(2, Math.round(L.bezel / 5))}px #3A3833}
  .phone img{display:block;width:${L.phoneW}px;margin-top:${Math.round(L.band * scale)}px}
  .island{position:absolute;left:50%;top:${Math.round(34 * scale)}px;width:${Math.round(378 * scale)}px;height:${Math.round(110 * scale)}px;margin-left:-${Math.round(189 * scale)}px;background:#000;border-radius:999px}
  </style></head><body><div class="rule"></div><div class="cap"><div class="kicker">${esc(s.kicker)}</div><h1>${head(s.head)}</h1>${s.note ? `<div class="note">${esc(s.note)}</div>` : ''}</div>
  <div class="phone"><img src="${uri}">${L.island ? '<div class="island"></div>' : ''}</div></body></html>`;
}
async function shoot(p, html, w, h, file, checks) {
  await p.setViewportSize({ width: w, height: h });
  await p.setContent(html); await p.evaluate(() => document.fonts.ready);
  if (checks) await checks(p);
  await sharp(await p.screenshot({ type: 'png' })).flatten({ background: C.stone }).removeAlpha().png({ compressionLevel: 9 }).toFile(file);
}
const fits = (L, name) => async (p) => {
  const r = await p.evaluate(() => { const c = document.querySelector('.cap').getBoundingClientRect(), ph = document.querySelector('.phone').getBoundingClientRect(), h = document.querySelector('h1');
    return { capBottom: c.bottom, phoneBottom: ph.bottom, wide: h.scrollWidth > h.clientWidth + 1 }; });
  if (r.capBottom > L.phoneTop - 36) throw Error(`CAPTION_TOO_TALL ${name}: words end at ${Math.round(r.capBottom)}, the phone starts at ${L.phoneTop}`);
  if (r.wide) throw Error(`CAPTION_TOO_WIDE ${name}`);
  const shown = (L.H - L.phoneTop) / (r.phoneBottom - L.phoneTop);
  if (shown < SHOWN) throw Error(`PHONE_CUT ${name}: only ${Math.round(shown * 100)}% of the phone is on the picture`);
};

const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ deviceScaleFactor: 1 });
const made = [];
const listing = JSON.parse(fs.readFileSync(`${store}app-store.json`, 'utf8')), play = JSON.parse(fs.readFileSync(`${store}google-play.json`, 'utf8'));
for (const [key, dir, name] of [['appstore', 'app-store/screenshots', (i) => `a-player-mode-${String(i + 1).padStart(2, '0')}.png`], ['play', 'google-play/screenshots', (i, s) => `${String(i + 1).padStart(2, '0')}-${s.slug}.png`]]) {
  const L = LAYOUT[key], out = `${store}${dir}`;
  for (const f of fs.readdirSync(out).filter((f) => f.endsWith('.png'))) fs.rmSync(`${out}/${f}`); // the set is replaced whole
  for (const [i, s] of board[key].entries()) {
    const file = `${out}/${name(i, s)}`;
    await shoot(p, page(L, s, await screen(s.screen)), L.W, L.H, file, fits(L, `${key} ${i + 1}`));
    made.push(file.replace(store, ''));
  }
}
// The listing files name every shot, in order, with what it says (store-listing.test.mjs reads them).
listing.screenshots = board.appstore.map((s, i) => ({ order: i + 1, file: `app-store/screenshots/a-player-mode-${String(i + 1).padStart(2, '0')}.png`, caption: s.head.replace(/==/g, ''), ...(s.note ? { note: s.note } : {}), scene: s.screen }));
play.graphics.phoneScreenshots = board.play.map((s, i) => `google-play/screenshots/${String(i + 1).padStart(2, '0')}-${s.slug}.png`);

// The tablet sets: the same screens in the same order, saved exactly as captured (alpha removed).
for (const [key, dir, from, W, H] of [['sevenInchScreenshots', 'google-play/tablet-7', tab7, 1080, 1920], ['tenInchScreenshots', 'google-play/tablet-10', tab10, 1440, 2560]]) {
  fs.mkdirSync(`${store}${dir}`, { recursive: true });
  for (const f of fs.readdirSync(`${store}${dir}`).filter((f) => f.endsWith('.png'))) fs.rmSync(`${store}${dir}/${f}`);
  play.graphics[key] = [];
  for (const [i, s] of board.play.entries()) {
    const source = `${from}/${s.screen}.png`, file = `${dir}/${String(i + 1).padStart(2, '0')}-${s.slug}.png`;
    if (!fs.existsSync(source)) throw Error(`NO_SCREEN ${s.screen}: not in ${from}`);
    const m = await sharp(source).metadata();
    if (m.width !== W || m.height !== H) throw Error(`SCREEN_SIZE ${source}: ${m.width}x${m.height}, want ${W}x${H}`);
    await sharp(source).flatten({ background: C.stone }).removeAlpha().png({ compressionLevel: 9 }).toFile(`${store}${file}`);
    play.graphics[key].push(file);
    made.push(file);
  }
}
/** Writes a listing file as the repo keeps it: two-space JSON, each screenshot entry on one line. */
const keep = (o) => JSON.stringify(o, null, 2).replace(/\{\n\s+("order"[^}]+?)\n\s+\}/g, (_, body) => `{ ${body.replace(/,\n\s+/g, ', ')} }`) + '\n';
fs.writeFileSync(`${store}app-store.json`, keep(listing));
fs.writeFileSync(`${store}google-play.json`, keep(play));

// Feature graphic: the icon and name, the line, and the real Today screen on a phone at the right.
const fg = board.feature, icon = 'data:image/png;base64,' + (await sharp(here('../../assets/icon.png')).resize(112, 112).png().toBuffer()).toString('base64');
await shoot(p, `<!doctype html><html><head><style>${FONTS}
  html,body{margin:0;width:1024px;height:500px;overflow:hidden;background:${C.stone};color:${C.ink}}
  .l{position:absolute;left:64px;top:0;bottom:0;width:580px;display:flex;flex-direction:column;justify-content:center;gap:22px}
  .brand{display:flex;align-items:center;gap:16px;font:600 34px Outfit}.brand img{width:64px;height:64px;border-radius:15px}
  h1{font:600 58px/1.05 Outfit;margin:0;letter-spacing:-.015em}
  mark{background:linear-gradient(transparent 58%,${C.mark} 58%,${C.mark} 92%,transparent 92%);color:inherit;padding:0 .05em;margin:0 -.05em}
  p{font:400 23px/1.35 Nunito;margin:0;color:#4A463F}
  .phone{position:absolute;left:700px;top:46px;width:270px;height:600px;border:9px solid ${C.ink};border-radius:42px;overflow:hidden;background:${C.stone};box-shadow:0 18px 50px rgba(40,35,25,.24)}
  .phone img{display:block;width:270px;margin-top:30px}
  </style></head><body><div class="l"><div class="brand"><img src="${icon}">A Player Mode</div><h1>${head(fg.head)}</h1><p>${esc(fg.sub)}</p></div>
  <div class="phone"><img src="${(await screen(fg.screen)).uri}"></div></body></html>`, 1024, 500, `${store}google-play/feature-graphic.png`);
made.push('google-play/feature-graphic.png');
await b.close();
console.log(`OUTPUT ${made.length} images:\n${made.join('\n')}`);
