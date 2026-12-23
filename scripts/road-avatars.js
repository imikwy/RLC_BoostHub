"use strict";

/**
 * Draws the profile pictures of Road to Pro's community (core/assets/road-to-pro/av-NN.jpg). Every picture is made
 * here from shapes and colours: nothing is taken from anywhere, so they are BoostHub's own.
 *
 *   node scripts/road-avatars.js [port]   -> open the address it prints once; the page draws, the files are written
 */

const fs = require("fs");
const http = require("http");
const path = require("path");
const { seeded } = require("../core/plugins/road-to-pro/logic");

const OUT = path.join(__dirname, "..", "core", "assets", "road-to-pro");
const PER = 15;

// [sky top, sky bottom, shape, deep, light]
const PAL = [
  ["#1b2a6b", "#ff7a59", "#e4405f", "#141833", "#ffe08a"], ["#0b132b", "#3a506b", "#5bc0be", "#0b1020", "#e8fff9"], ["#2b1055", "#7597de", "#b57bff", "#170a33", "#f4e9ff"],
  ["#134e4a", "#a7f3d0", "#10b981", "#06302c", "#ecfdf5"], ["#7c2d12", "#fdba74", "#ea580c", "#3b1206", "#fff3e0"], ["#0f172a", "#334155", "#f59e0b", "#070b16", "#fde68a"],
  ["#4c0519", "#fda4af", "#e11d48", "#2a020e", "#ffe4e8"], ["#082f49", "#7dd3fc", "#0284c7", "#041a2b", "#e6f7ff"], ["#1a2e05", "#bef264", "#65a30d", "#0e1a03", "#f7fee7"],
  ["#3b0764", "#f0abfc", "#c026d3", "#1f0338", "#fdf0ff"], ["#18181b", "#52525b", "#ef4444", "#0b0b0d", "#fafafa"], ["#1e3a8a", "#93c5fd", "#facc15", "#0c1c49", "#ffffff"],
];
const FUR = [["#d98e4a", "#fff1dc"], ["#3b3b42", "#d7d7de"], ["#c9ccd6", "#ffffff"], ["#8b5e3c", "#f3dcc2"], ["#e9d8bd", "#fffaf0"], ["#5b6b84", "#e3ebf7"]];

const back = (p, r) => `<defs><linearGradient id="b" x1="${r() < 0.5 ? 0 : 0.3}" y1="0" x2="${r() < 0.5 ? 0 : 0.8}" y2="1"><stop offset="0" stop-color="${p[0]}"/><stop offset="1" stop-color="${p[1]}"/></linearGradient></defs><rect width="192" height="192" fill="url(#b)"/>`;
const stars = (r, n, top = 192, c = "#fff") => Array.from({ length: n }, () => `<circle cx="${(r() * 192) | 0}" cy="${(r() * top) | 0}" r="${(0.6 + r() * 1.7).toFixed(1)}" fill="${c}" opacity="${(0.35 + r() * 0.6).toFixed(2)}"/>`).join("");
const ridge = (r, y, amp, color, step = 24) => {
  let d = `M0 192L0 ${y}`;
  for (let x = 0; x <= 192 + step; x += step) d += `L${x} ${(y - r() * amp).toFixed(0)}`;
  return `<path fill="${color}" d="${d}L192 192z"/>`;
};
const eyes = (r, y, gap, color = "#16161c", size = 9) => {
  const kind = Math.floor(r() * 4), a = 96 - gap, b = 96 + gap;
  if (kind === 1) return `<path fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" d="M${a - 9} ${y}q9 -10 18 0M${b - 9} ${y}q9 -10 18 0"/>`;
  if (kind === 2) return `<path fill="#101218" d="M${a - 20} ${y - 12}h${gap * 2 + 40}v8q0 18-18 18h-6q-14 0-16-14h-${gap * 2 - 40}q-2 14-16 14h-6q-18 0-18-18z"/><path fill="#fff" opacity=".35" d="M${a - 12} ${y - 7}h12l-8 14zM${b - 12} ${y - 7}h12l-8 14z"/>`;
  return `<circle cx="${a}" cy="${y}" r="${size}" fill="${color}"/><circle cx="${b}" cy="${y}" r="${size}" fill="${color}"/><circle cx="${a + 3}" cy="${y - 3}" r="3" fill="#fff"/><circle cx="${b + 3}" cy="${y - 3}" r="3" fill="#fff"/>`;
};
const headset = (r, p) => (r() < 0.4 ? `<path fill="none" stroke="${p[3]}" stroke-width="9" d="M34 108C30 20 162 20 158 108"/><rect x="22" y="92" width="22" height="42" rx="10" fill="${p[2]}"/><rect x="148" y="92" width="22" height="42" rx="10" fill="${p[2]}"/>` : "");

const MOTIFS = {
  cat: (r, p, [f, l]) => `<path fill="${f}" d="M42 100L44 34l36 24h32l36-24 2 66c0 42-24 64-54 64s-54-22-54-64z"/><path fill="${l}" opacity=".75" d="M52 50l18 13-16 14zM140 50l-18 13 16 14z"/><ellipse cx="96" cy="130" rx="30" ry="22" fill="${l}"/>${eyes(r, 100, 25)}<path fill="#e67a86" d="M89 119h14l-7 8z"/><path fill="none" stroke="#3a3036" stroke-width="3" stroke-linecap="round" d="M96 127v6q-8 9-15 2M96 133q8 9 15 2M58 122l-26-5M58 130l-26 4M134 122l26-5M134 130l26 4"/>${headset(r, p)}`,
  dog: (r, p, [f, l]) => `<path fill="${f}" d="M48 92c0-36 20-52 48-52s48 16 48 52v24c0 32-20 50-48 50s-48-18-48-50z"/><path fill="${p[3]}" opacity=".55" d="M50 58C28 54 18 82 26 120c14 6 24-4 27-22zM142 58c22-4 32 24 24 62-14 6-24-4-27-22z"/><path fill="${l}" d="M84 42h24l6 60c14 8 18 20 14 34-6 18-20 26-32 26s-26-8-32-26c-4-14 0-26 14-34z"/>${eyes(r, 96, 27)}<ellipse cx="96" cy="118" rx="13" ry="9" fill="#1d1a20"/><path fill="none" stroke="#1d1a20" stroke-width="4" stroke-linecap="round" d="M96 127v8q-9 10-18 2M96 135q9 10 18 2"/>${r() < 0.6 ? '<path fill="#f0808c" d="M88 141h16v12a8 8 0 0 1-16 0z"/>' : ""}${headset(r, p)}`,
  fox: (r, p) => `<path fill="#e8743b" d="M30 30l40 24h52l40-24-4 62-62 78-62-78z"/><path fill="#fff4e6" d="M34 92l40 10 22 68zM158 92l-40 10-22 68z"/><path fill="${p[3]}" d="M38 42l20 16-18 14zM154 42l-20 16 18 14z"/>${eyes(r, 98, 28)}<circle cx="96" cy="160" r="9" fill="#1d1a20"/>${headset(r, p)}`,
  bear: (r, p, [f, l]) => `<circle cx="52" cy="56" r="22" fill="${f}"/><circle cx="140" cy="56" r="22" fill="${f}"/><circle cx="52" cy="56" r="11" fill="${l}"/><circle cx="140" cy="56" r="11" fill="${l}"/><circle cx="96" cy="104" r="62" fill="${f}"/><ellipse cx="96" cy="128" rx="30" ry="24" fill="${l}"/>${eyes(r, 96, 26)}<ellipse cx="96" cy="118" rx="11" ry="8" fill="#1d1a20"/><path fill="none" stroke="#1d1a20" stroke-width="4" stroke-linecap="round" d="M96 126v7q-7 8-14 1M96 133q7 8 14 1"/>${headset(r, p)}`,
  owl: (r, p) => `<path fill="${p[2]}" d="M40 34l30 16h52l30-16-4 80c-2 36-24 56-52 56s-50-20-52-56z"/><path fill="${p[4]}" d="M66 122h60c0 26-12 40-30 40s-30-14-30-40z"/><circle cx="70" cy="88" r="27" fill="${p[4]}"/><circle cx="122" cy="88" r="27" fill="${p[4]}"/><circle cx="70" cy="88" r="${10 + r() * 6}" fill="${p[3]}"/><circle cx="122" cy="88" r="${10 + r() * 6}" fill="${p[3]}"/><circle cx="75" cy="83" r="4" fill="#fff"/><circle cx="127" cy="83" r="4" fill="#fff"/><path fill="#f5a524" d="M87 98h18l-9 20z"/>`,
  peaks: (r, p) => `${stars(r, 14, 70)}<circle cx="${40 + r() * 110}" cy="${46 + r() * 34}" r="${15 + r() * 12}" fill="${p[4]}"/>${ridge(r, 128, 62, p[2], 38)}${ridge(r, 150, 44, p[0], 30)}${ridge(r, 176, 30, p[3], 22)}`,
  city: (r, p) => `${stars(r, 26, 90)}<circle cx="${34 + r() * 120}" cy="44" r="16" fill="${p[4]}" opacity=".9"/>${Array.from({ length: 11 }, (_, i) => { const h = 46 + r() * 84, x = i * 18 - 3; return `<rect x="${x}" y="${192 - h}" width="17" height="${h}" fill="${i % 2 ? p[3] : "#0a0d18"}"/>${Array.from({ length: Math.floor(h / 12) }, (_, k) => (r() < 0.5 ? `<rect x="${x + 3 + (r() < 0.5 ? 0 : 7)}" y="${198 - h + k * 12}" width="4" height="5" fill="${r() < 0.7 ? p[4] : p[2]}"/>` : "")).join("")}`; }).join("")}`,
  sea: (r, p) => `<circle cx="96" cy="${74 + r() * 20}" r="${26 + r() * 14}" fill="${p[4]}"/>${[108, 126, 144, 162, 178].map((y, i) => { const s = (r() * 30) | 0; return `<path fill="${[p[2], p[0], p[2], p[0], p[3]][i]}" opacity="${0.75 + i * 0.05}" d="M${-s} ${y}${"q12 -12 24 0t24 0".repeat(5)}V192H0z"/>`; }).join("")}${r() < 0.5 ? `<path fill="${p[3]}" d="M74 112h48l-8 14H82zM95 62v46h30z"/>` : ""}`,
  planet: (r, p) => `<rect width="192" height="192" fill="${p[3]}"/>${stars(r, 60)}<defs><radialGradient id="g" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="${p[4]}"/><stop offset=".5" stop-color="${p[2]}"/><stop offset="1" stop-color="${p[0]}"/></radialGradient></defs><circle cx="96" cy="96" r="${42 + r() * 14}" fill="url(#g)"/>${r() < 0.65 ? `<ellipse cx="96" cy="96" rx="86" ry="${14 + r() * 12}" fill="none" stroke="${p[1]}" stroke-width="7" opacity=".85" transform="rotate(${-30 + r() * 60} 96 96)" stroke-dasharray="176 92" stroke-dashoffset="-6"/>` : `<circle cx="${36 + r() * 20}" cy="40" r="9" fill="${p[1]}"/>`}`,
  car: (r, p) => `<circle cx="96" cy="88" r="52" fill="${p[4]}" opacity=".85"/>${ridge(r, 128, 26, p[0], 30)}<rect y="140" width="192" height="52" fill="${p[3]}"/><path stroke="${p[4]}" stroke-width="4" stroke-dasharray="20 16" d="M0 172h192"/><path fill="${p[2]}" d="M22 142c2-16 12-20 32-22l24-22h42l24 22c18 2 28 8 28 22z"/><path fill="#0d1220" d="M66 120l18-16h12v16zM102 104h14l16 16h-30z"/><path fill="#fff" opacity=".35" d="M30 128h130v3H28z"/>${[56, 138].map((x) => `<circle cx="${x}" cy="144" r="16" fill="#0a0c12"/><circle cx="${x}" cy="144" r="7" fill="${p[1]}"/>`).join("")}${r() < 0.5 ? `<path fill="${p[4]}" d="M22 134L2 128l8 7-8 7z"/>` : ""}`,
  ball: (r, p) => `<path fill="${p[4]}" opacity=".9" d="M0 ${168 + r() * 20}L84 84l28 28L24 192H0z"/><path fill="${p[2]}" d="M0 192L92 92l12 12L16 192z"/><circle cx="118" cy="76" r="48" fill="${p[3]}"/><circle cx="118" cy="76" r="44" fill="${p[1]}"/><g fill="none" stroke="${p[3]}" stroke-width="5"><path d="M118 32v88M74 76h88M86 46q32 26 64 0M86 106q32-26 64 0"/></g><circle cx="118" cy="76" r="13" fill="${p[3]}"/>`,
  blob: (r, p) => Array.from({ length: 5 }, (_, i) => `<circle cx="${(r() * 192) | 0}" cy="${(r() * 192) | 0}" r="${(34 + r() * 60) | 0}" fill="${p[[2, 4, 0, 1, 3][i]]}" opacity=".62"/>`).join("") + `<path fill="none" stroke="${p[4]}" stroke-width="${3 + r() * 5}" opacity=".8" d="M-10 ${(60 + r() * 60) | 0}C50 ${(r() * 190) | 0} 120 ${(r() * 190) | 0} 202 ${(60 + r() * 80) | 0}"/>`,
  retro: (r, p) => `<rect width="192" height="192" fill="${p[3]}"/>${stars(r, 24, 90)}<defs><clipPath id="s"><circle cx="96" cy="84" r="50"/></clipPath><linearGradient id="q" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p[4]}"/><stop offset="1" stop-color="${p[2]}"/></linearGradient></defs><g clip-path="url(#s)"><rect width="192" height="140" fill="url(#q)"/>${[84, 97, 109, 120, 129].map((y, i) => `<rect y="${y}" width="192" height="${3 + i}" fill="${p[3]}"/>`).join("")}</g><rect y="122" width="192" height="70" fill="${p[3]}"/><g stroke="${p[2]}" stroke-width="2.500">${[122, 130, 141, 156, 176].map((y) => `<path d="M0 ${y}h192"/>`).join("")}${[-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((i) => `<path d="M${96 + i * 12} 122L${96 + i * 56} 192"/>`).join("")}</g>`,
  robot: (r, p) => `<path stroke="${p[4]}" stroke-width="6" d="M96 44V24"/><circle cx="96" cy="20" r="8" fill="${p[2]}"/><rect x="40" y="44" width="112" height="98" rx="${12 + r() * 26}" fill="${p[4]}"/><rect x="26" y="78" width="14" height="34" rx="6" fill="${p[2]}"/><rect x="152" y="78" width="14" height="34" rx="6" fill="${p[2]}"/><rect x="54" y="62" width="84" height="44" rx="14" fill="${p[3]}"/>${r() < 0.5 ? `<circle cx="78" cy="84" r="10" fill="${p[2]}"/><circle cx="114" cy="84" r="10" fill="${p[2]}"/>` : `<path stroke="${p[2]}" stroke-width="8" stroke-linecap="round" d="M70 88l10-9 10 9M102 88l10-9 10 9" fill="none"/>`}<path stroke="${p[3]}" stroke-width="5" stroke-linecap="round" d="M72 124h48M84 118v12M96 118v12M108 118v12"/><path fill="${p[2]}" d="M62 142h68l16 50H46z"/>`,
  pixel: (r, p) => { const cell = 16, out = []; for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) if (r() < 0.56) for (const cx of [x, 7 - x]) out.push(`<rect x="${32 + cx * cell}" y="${32 + y * cell}" width="${cell}" height="${cell}" fill="${(x + y) % 3 ? p[4] : p[2]}"/>`); return `<rect width="192" height="192" fill="${p[3]}"/>${out.join("")}`; },
  gem: (r, p) => { const w = 40 + r() * 16; return `${stars(r, 18)}<path fill="${p[2]}" d="M${96 - w} 74L${96 - w / 2} 40h${w}L${96 + w} 74 96 160z"/><path fill="${p[4]}" opacity=".8" d="M${96 - w / 2} 40L96 74H${96 - w}zM${96 + w / 2} 40L96 74h${w}z"/><path fill="${p[1]}" opacity=".85" d="M${96 - w / 2} 40h${w}L96 74zM${96 - w / 2.4} 74h${w / 1.2}L96 160z"/><path fill="#fff" opacity=".7" d="M${96 - w / 2} 46l8-2-14 24z"/>`; },
};

const LIST = Object.keys(MOTIFS);
const TOTAL = LIST.length * PER;
/** picture n (1 ... TOTAL): neighbours are of different motifs */
function svg(n) {
  const i = n - 1, r = seeded("road-avatar:" + n), kind = LIST[i % LIST.length], round = Math.floor(i / LIST.length);
  const p = PAL[(round * 5 + (i % LIST.length) * 7) % PAL.length], fur = FUR[(round + (i % LIST.length)) % FUR.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 192 192">${back(p, r)}${MOTIFS[kind](r, p, fur)}</svg>`;
}
const file = (n) => `av-${String(n).padStart(2, "0")}.jpg`;

const PAGE = `<!doctype html><meta charset="utf-8"><title>Road avatars</title><body style="margin:0;background:#111"><script>
(async()=>{const list=await (await fetch("/list")).json();const c=document.createElement("canvas");c.width=c.height=192;const g=c.getContext("2d");
for(const x of list){const i=new Image();i.width=i.height=76;await new Promise((ok,no)=>{i.onload=ok;i.onerror=()=>no(new Error("picture "+x.n));i.src="data:image/svg+xml,"+encodeURIComponent(x.svg)});document.body.append(i);
g.drawImage(i,0,0,192,192);await fetch("/save/"+x.n,{method:"POST",body:await new Promise(r=>c.toBlob(r,"image/jpeg",0.86))})}
document.title="done "+list.length})().catch(e=>{document.title="failed: "+e.message})</script>`;

if (require.main === module) {
  const port = Number(process.argv[2]) || 5183;
  fs.mkdirSync(OUT, { recursive: true });
  http
    .createServer((req, res) => {
      const save = /^\/save\/(\d+)$/.exec(req.url);
      if (req.method === "POST" && save && Number(save[1]) >= 1 && Number(save[1]) <= TOTAL) {
        const parts = [];
        req.on("data", (d) => parts.push(d)).on("end", () => (fs.writeFileSync(path.join(OUT, file(Number(save[1]))), Buffer.concat(parts)), res.end("ok")));
      } else if (req.url === "/list") res.end(JSON.stringify(Array.from({ length: TOTAL }, (_, i) => ({ n: i + 1, svg: svg(i + 1) }))));
      else res.setHeader("content-type", "text/html").end(PAGE);
    })
    .listen(port, "127.0.0.1", () => console.log(`Road avatars: open http://localhost:${port} once, ${TOTAL} pictures are written to ${OUT}`));
}
module.exports = { svg, TOTAL, file };
