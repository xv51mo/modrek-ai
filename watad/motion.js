import { globe } from '../reel/sample.js';
import {
  gpu,
  processor,
  gradient,
  plate,
  environment,
  ribbon,
  transition,
  easeOut,
  smooth,
} from './cinema.js?v=4';
const TAU = 2 * Math.PI,
  clamp = (x) => Math.min(1, Math.max(0, x)),
  ease = (x) => 1 - (1 - clamp(x)) ** 3;
const dark = '#0c1519',
  teal = '#21d8bc',
  orange = '#ffb071',
  ivory = '#f6f4e9';
const pad = (n) => String(n).padStart(2, '0');

function box(g, x, y, w, h, r, color, stroke) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  if (color) {
    g.fillStyle = color;
    g.fill();
  }
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = 3;
    g.stroke();
  }
}
function line(g, x, y, u, v, color, size = 3) {
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(u, v);
  g.strokeStyle = color;
  g.lineWidth = size;
  g.stroke();
}
function circle(g, x, y, r, fill, stroke, w = 3) {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  if (fill) {
    g.fillStyle = fill;
    g.fill();
  }
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = w;
    g.stroke();
  }
}
function font(g, size, weight = 750) {
  g.font = weight + ' ' + size + 'px Inter,Kufi,sans-serif';
}
function label(g, s, x, y, size, color, max = 880, align = 'center', weight = 750) {
  font(g, size, weight);
  g.textAlign = align;
  g.direction = /^[a-zA-Z0-9@]/.test(s) ? 'ltr' : 'rtl';
  g.fillStyle = color;
  g.fillText(s, x, y, max);
}
function lines(g, text, width) {
  const list = [];
  for (const w of text.split(/\s+/)) {
    const next = list.at(-1) + ' ' + w;
    if (!list.length || g.measureText(next).width > width) list.push(w);
    else list[list.length - 1] = next;
  }
  return list;
}
function brand(g, logo, x, y, size) {
  const ratio = size / Math.min(logo.naturalWidth, logo.naturalHeight);
  g.save();
  circle(g, x, y, size / 2, null, '#ffffff25');
  g.clip();
  const w = logo.naturalWidth * ratio,
    h = logo.naturalHeight * ratio;
  g.drawImage(logo, x - w / 2, y - h / 2, w, h);
  g.restore();
}
function card(g, x, y, w, h, color, outline) {
  g.save();
  g.shadowColor = '#00000038';
  g.shadowBlur = 36;
  g.shadowOffsetY = 24;
  box(g, x, y, w, h, 32, color);
  g.restore();
  if (outline) box(g, x, y, w, h, 32, null, outline);
}
function chip(g, t) {
  processor(g, t, 0, teal);
}
function neurons(g, t, ink) {
  const columns = [3, 5, 4, 2].map((n, i) =>
    Array.from({ length: n }, (_, j) => [
      i * 233 - 350,
      (j - (n - 1) / 2) * 133 + 13 * Math.sin(t * 1.8 + i + j * 2),
    ]),
  );
  columns.forEach((layer, i) => {
    for (const [x, y] of layer) {
      for (const [u, v] of columns[i + 1] || []) {
        line(g, x, y, u, v, ink + '36', 3);
        const f = (t * 0.7 + y / 1400 + v / 1400 - i * 0.24 + 3) % 1;
        circle(g, x + (u - x) * f, y + (v - y) * f, 8, i === 1 ? orange : teal);
      }
    }
  });
  columns.forEach((layer, i) =>
    layer.forEach(([x, y], j) => {
      const color = i === 3 ? orange : teal;
      const r = 21 + 8 * Math.sin(t * 3 - i + j);
      circle(g, x, y, r + 18, color + '30');
      circle(g, x, y, r, dark, color, 6);
      circle(g, x, y, r * 0.45, color);
    }),
  );
}
function orbits(g, t, p, earth, turn, ink) {
  const a = TAU * p - 0.6;
  g.setLineDash([7, 15]);
  circle(g, 0, 0, 277, null, ink + '77', 4);
  g.setLineDash([]);
  if (turn) {
    box(g, -96, -100, 192, 208, 40, '#924925');
    box(g, -96, -120, 192, 196, 38, orange);
    box(g, -96, -130, 192, 50, 18, '#dc814d');
  } else if (earth) {
    circle(g, 0, 0, 179, '#0c222e', '#66c5fa44', 20);
    g.drawImage(earth(t), -176, -176, 352, 352);
  } else circle(g, 0, 0, 156, '#187b87');
  g.save();
  g.rotate(a);
  g.translate(277, 0);
  line(g, -78, 0, -128, 0, orange, 5);
  if (turn) {
    circle(g, 0, 0, 60, teal);
    circle(g, -22, -19, 8, dark);
    circle(g, -22, 19, 8, dark);
    box(g, -65, -10, 20, 20, 8, ivory);
  } else {
    const moon = g.createRadialGradient(21, -27, 4, 2, -5, 77);
    moon.addColorStop(0, '#fffefa');
    moon.addColorStop(0.6, '#bec7cb');
    moon.addColorStop(1, '#626e7a');
    circle(g, 0, 0, 67, moon);
    for (const [x, y, r] of [
      [-24, 28, 16],
      [29, 10, 10],
      [10, -22, 17],
      [-38, -27, 8],
    ])
      circle(g, x, y, r, '#172c4140');
    circle(g, -58, 0, 11, orange, dark);
  }
  g.restore();
}
function disk(g, t) {
  card(g, -234, -265, 468, 530, '#142226', '#678581');
  const fill = g.createConicGradient?.(t * 2, 0, -24);
  if (fill) {
    ['#bbdcd7', '#557783', '#f5f4e7', '#49656d', '#bbdcd7'].forEach((c, i) => fill.addColorStop(i * 0.25, c));
  }
  circle(g, 0, -24, 201, fill || '#6e9294');
  for (let r = 60; r < 200; r += 12) circle(g, 0, -24, r, null, '#19394760', 2);
  circle(g, 0, -24, 51, dark);
  circle(g, 0, -24, 25, teal);
  const y = -24 - 67 * Math.sin(t * 2);
  line(g, 167, 189, 93, y, ivory, 28);
  circle(g, 167, 189, 36, '#407572', ivory, 6);
  circle(g, 93, y, 18, orange);
}
function windowArt(g, t, p, kind, accent, text) {
  const opened = ease(t * 2);
  g.rotate(0.04 * Math.sin(t * 1.6));
  card(g, -360, -233, 720, 466, '#101e23', '#426362');
  for (let i = 0; i < 3; i++) circle(g, -300 + i * 32, -185, 9, [orange, teal, ivory][i]);
  line(g, -358, -143, 358, -143, '#4b6e6b', 2);
  if (kind === 'code') {
    const snippets = [
      'const idea = "WATAD";',
      'function create(idea) {',
      '  return render(idea);',
      '}',
      'create(idea);',
    ];
    snippets.forEach((l, i) =>
      label(
        g,
        l.slice(0, Math.floor((p * 1.5 - i * 0.16) * 70 < 0 ? 0 : (p * 1.5 - i * 0.16) * 70)),
        -290,
        -71 + i * 60,
        37,
        [teal, ivory, orange, ivory, teal][i],
        575,
        'left',
        550,
      ),
    );
  } else if (kind === 'film' || kind === 'wave') {
    for (let i = 0; i < 44; i++) {
      const height = (18 + Math.abs(98 * Math.sin(t * 4 + i * 0.88) * Math.cos(i * 0.34 + t))) * opened;
      box(g, -300 + i * 14, 23 - height, 8, 2 * height, 4, i / 44 < p ? orange : teal);
    }
    box(g, -305, 170, 610, 9, 4, '#43595d');
    box(g, -305, 170, Math.max(1, 610 * p), 9, 4, accent);
    circle(g, -305 + 610 * p, 175, 13, ivory);
  } else if (kind === 'chat') {
    ['•••', '✦', '•••'].forEach((s, i) => {
      const f = ease(t * 2 - i * 0.52);
      if (!f) return;
      box(g, i === 1 ? -303 : 0, -95 + i * 103, 300 * f, 80, 25, i === 1 ? ivory : teal);
      if (f > 0.5) label(g, s, i === 1 ? -150 : 150, -43 + i * 103, 43, dark);
    });
  } else {
    box(g, -302, -80, 604, 106, 53, '#243a41', teal);
    circle(g, 238, -31, 21, null, teal, 6);
    line(g, 254, -15, 272, 3, teal, 6);
    label(
      g,
      text
        .split(' ')
        .slice(0, 4)
        .join(' ')
        .slice(0, Math.round(t * 24)),
      192,
      -15,
      36,
      ivory,
      430,
      'right',
      600,
    );
    for (let i = 0; i < 3; i++)
      box(g, -273, 70 + i * 43, (500 - i * 55) * ease(t * 1.75 - i * 0.28), 13, 6, i ? '#51716d' : orange);
  }
}
function stack(g, t, kind, title, ink) {
  for (let i = 0; i < 3; i++) {
    g.save();
    const angle = (i - 1) * 0.29 * Math.cos(t * 0.7);
    g.translate((i - 1) * 170 * ease(t + 0.22), -30 * (i % 2) + 14 * Math.sin(t * 2 + i));
    g.rotate(angle);
    card(g, -172, -188, 344, 406, [orange, teal, ivory][i]);
    if (kind === 'photo') {
      box(g, -151, -167, 302, 304, 9, '#194648');
      circle(g, 71, -87, 40, orange);
      for (let j = 0; j < 2; j++) {
        g.beginPath();
        g.moveTo(-151, 135);
        g.lineTo(-151, -20 + j * 94);
        g.lineTo(-59 + j * 126, -105 + j * 60 + Math.sin(t * 2) * 20);
        g.lineTo(151, 94 - j * 56);
        g.lineTo(151, 135);
        g.fillStyle = j ? '#0e292e' : '#11b499';
        g.fill();
      }
      line(g, -121, 175, 58, 175, dark, 9);
    } else {
      label(g, pad(i + 1), -130, -98, 44, dark, 120, 'left');
      if (i === 2) label(g, title.split(' ')[0], 0, 10, 58, dark, 280);
      for (let j = 0; j < 3; j++) box(g, -125, 70 + 33 * j, 240 - j * 30, 13, 6, dark + 'ac');
    }
    g.restore();
  }
}
function book(g, t, p) {
  for (let d of [-1, 1]) {
    g.save();
    g.scale(d, 1);
    g.rotate(-0.1);
    box(g, -4, -174, 350, 410, 20, '#0a655d', teal);
    box(g, 0, -200, 326, 403, 15, ivory);
    for (let i = 0; i < 8; i++)
      box(g, 31, -144 + i * 39, 233 - (i % 3) * 20, 11, 5, i === Math.floor(8 * p) ? '#ec935f' : '#73928c');
    g.restore();
  }
  const x = Math.cos(p * Math.PI) * 305;
  g.fillStyle = '#ffffff99';
  g.beginPath();
  g.moveTo(0, -200);
  g.quadraticCurveTo(x / 2, -340, x, -240);
  g.lineTo(x, 131);
  g.quadraticCurveTo(x / 2, 101, 0, 203);
  g.fill();
}
function sky(g, kind, t, earth, accent) {
  for (let j = 1; j < 124; j++) {
    const x = Math.sin(j * 17.192) * 420,
      y = Math.sin(j * j * 1.43) * 295;
    circle(g, x, y, 1.8 + Math.sin(j * 2 + t * 1.4), ivory + 'a0');
  }
  if (kind === 'earth' && earth) {
    circle(g, 0, 0, 251, null, '#78c9f544', 20);
    g.drawImage(earth(t * 1.7), -250, -250, 500, 500);
    return;
  }
  if (kind === 'hole') {
    g.rotate(-0.29);
    const disk = g.createRadialGradient(0, 0, 145, 0, 0, 260);
    disk.addColorStop(0, '#fffde9');
    disk.addColorStop(0.12, orange);
    disk.addColorStop(1, '#f8792800');
    circle(g, 0, 0, 260, disk);
    circle(g, 0, 0, 152, '#05080c');
    for (let j = 0; j < 42; j++) {
      const a = t * 1.6 + j * 1.3;
      g.beginPath();
      g.ellipse(0, 0, 199 + j * 5, 12 + j * 1.38, 0, a, a + 0.95);
      g.strokeStyle = j % 2 === 0 ? '#fff8b7cb' : '#fb892c9a';
      g.lineWidth = 4;
      g.stroke();
    }
    return;
  }
  const sun = kind === 'sun';
  const fill = g.createRadialGradient(-83, -129, 14, 5, 5, 249);
  fill.addColorStop(0, sun ? '#fffad6' : '#ffbc84');
  fill.addColorStop(0.7, sun ? '#ffad37' : '#db693e');
  fill.addColorStop(1, sun ? '#ff7410' : '#621e19');
  if (sun) {
    for (let j = 0; j < 40; j++) {
      const a = t * 0.08 + (j * TAU) / 40,
        u = Math.cos(a),
        v = Math.sin(a);
      const k = 304 + 35 * Math.sin(j * 1.7 + t * 2);
      line(g, u * 263, v * 263, u * k, v * k, orange, 7);
    }
  }
  circle(g, 0, 0, 240, fill);
  g.save();
  g.clip();
  for (let j = 0; j < 48; j++) {
    const x = ((j * 217 + t * 21) % 530) - 265,
      y = Math.sin(j * 23) * 228;
    circle(g, x, y, 10 + 15 * (j % 3), sun ? '#ffffff13' : '#7c241c23');
  }
  g.restore();
}
function city(g, t, p, ink) {
  circle(g, -164, -100 + 56 * Math.cos(t * 0.6), 122, orange);
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 12; i++) {
      const h = (146 + 69 * Math.cos(i * 15 + j * 7)) * ease(t * 1.25 + 0.5 - i * 0.03);
      const x = -430 + i * 72 + (j ? -32 : 32) * (p - 0.5);
      box(g, x, 109 - h, 70, h, 4, j ? '#124947' : '#31716b');
      for (let k = 0; k < Math.floor(h / 32); k++)
        for (let m = 0; m < 3; m++)
          box(
            g,
            x + m * 17 + 11,
            117 - h + k * 32,
            9,
            13,
            1,
            Math.sin(k + i + m + t) > 0.72 ? orange : '#94fddb37',
          );
    }
  line(g, -437, 115, 437, 115, ink, 7);
  for (let j = 0; j < 28; j++) {
    const x = 360 * Math.cos(j * 2.73 + t * 0.37),
      y = 144 + ((j * 29) % 126);
    line(g, x - 34, y, x + 34, y, j % 3 === 0 ? orange : teal, 5);
  }
}

function solar(g, t, ink) {
  for (let i = 0; i < 7; i++) {
    const x = (i - 3) * 94,
      y = -289 + ((t * 213 + i * 70) % 180);
    line(g, x, y, x - 18, y + 67, orange, 9);
  }
  line(g, 0, 164, 0, 269, ink, 32);
  line(g, -120, 269, 120, 269, ink, 19);
  g.save();
  g.transform(1, 0, -0.24, 0.88, 0, 50);
  box(g, -344, -170, 688, 358, 8, '#1b4566', ink);
  for (let j = -3; j < 3; j++)
    for (let k = -1; k < 2; k++) box(g, 113 * j + 3, k * 116 - 48, 106, 107, 9, '#153245', '#72d2e3');
  const x = ((t * 240) % 840) - 440;
  if (Math.abs(x) < 312) line(g, x, -159, x, 174, '#9fefff47', 58);
  g.restore();
}
function scatter(g, t, ink) {
  for (let j = 0; j < 28; j++) {
    const a = (TAU * j) / 28;
    const r = 338 * (0.55 + 0.3 * Math.sin(t + j));
    circle(g, r * Math.cos(a), r * Math.sin(a), 10, '#58b8ff');
  }
  line(g, -402, 0, 402, 0, orange, 7);
  for (let j = 0; j < 8; j++) {
    const a = (j * TAU) / 8 + 0.34;
    const r = (t * 177 + j * 20) % 285;
    line(g, 0, 0, 269 * Math.cos(a), 269 * Math.sin(a), '#559bfa91', 5);
    circle(g, r * Math.cos(a), r * Math.sin(a), 12, '#6dbfff');
  }
  circle(g, 0, 0, 29, ink);
}

function visual(g, scene, t, p, style) {
  const { ink, accent, earth, logo } = style;
  let kind = scene.art;
  g.save();

  const s = 0.89 + 0.11 * ease(t * 2.2) + 0.018 * Math.sin(t * 1.85);
  g.scale(s, s);
  if (scene.image) {
    g.rotate(-0.044 + 0.08 * p);
    card(g, -405, -273, 810, 546, ivory);
    const img = scene.image;
    g.beginPath();
    g.roundRect(-387, -255, 774, 510, 19);
    g.clip();
    const k = Math.max(774 / img.width, 510 / img.height) * (1 + 0.09 * p);
    g.drawImage(img, (-img.width * k) / 2, (-img.height * k) / 2, img.width * k, img.height * k);
  } else if (kind === 'outro') {
    for (let j = 0; j < 3; j++)
      circle(g, 0, 0, 210 + j * 45 + 14 * Math.sin(t * 2 + j), null, accent + '53', 4);
    brand(g, logo, 0, 0, 385);
  } else if (kind === 'gpu') gpu(g, t, accent);
  else if (kind === 'chip') processor(g, t, p, accent);
  else if (kind === 'network') neurons(g, t, ink);
  else if (kind === 'orbit' || kind === 'turn') orbits(g, t, p, earth, kind === 'turn', ink);
  else if (['hole', 'sun', 'mars', 'earth'].includes(kind)) sky(g, kind, t, earth, accent);
  else if (kind === 'city') city(g, t, p, ink);
  else if (kind === 'solar') solar(g, t, ink);
  else if (kind === 'scatter') scatter(g, t, ink);
  else if (kind === 'disk') disk(g, t);
  else if (kind === 'book') book(g, t, p);
  else if (['photo', 'stack'].includes(kind)) stack(g, t, kind, scene.title, ink);
  else if (['film', 'wave', 'code', 'search', 'chat'].includes(kind))
    windowArt(g, t, p, kind, accent, scene.title);
  else if (kind === 'compare') {
    for (const d of [-1, 1]) {
      g.save();
      g.translate(d * (202 + 18 * Math.cos(t * 2)), d * 24 * Math.sin(t));
      g.scale(0.65, 0.65);
      if (d === 1) chip(g, t);
      else disk(g, t);
      g.restore();
    }
    circle(g, 0, 0, 64, ivory);
    label(g, 'VS', 0, 16, 44, dark);
  } else {
    ribbon(g, t, accent, ink);
  }
  g.restore();
}
function cueList(g, text, size, max, limit) {
  font(g, size, 800);
  const cues = [];
  const tokens = text.trim().split(/\s+/);
  let start = 0;
  for (let i = 1; i <= tokens.length; i++) {
    const phrase = tokens.slice(start, i).join(' ');
    if (i > start + 1 && (g.measureText(phrase).width > max || i - start > limit)) {
      cues.push({ from: start, text: tokens.slice(start, i - 1).join(' ') });
      start = i - 1;
    }
  }
  if (tokens.length - start === 1 && cues.length) {
    const prev = cues.at(-1);
    if (g.measureText(prev.text + ' ' + tokens[start]).width <= max * 1.06) start = cues.pop().from;
    else if (start - prev.from > 2) {
      start--;
      prev.text = tokens.slice(prev.from, start).join(' ');
    }
  }
  cues.push({ from: start, text: tokens.slice(start).join(' ') });
  return cues.map((q, i) => ({
    ...q,
    from: q.from / tokens.length,
    end: (cues[i + 1]?.from ?? tokens.length) / tokens.length,
  }));
}
const cueAt = (list, p) => list.find((c) => c.end > p) ?? list.at(-1);
function kinetic(g, q, elapsed, x, y, max, size, color, accent, back) {
  const open = easeOut(elapsed / 0.28 + 0.16);
  g.save();
  g.translate(x, y + 24 * (1 - open));
  g.scale(0.96 + 0.04 * open, 0.96 + 0.04 * open);
  font(g, size, 800);
  const w = Math.min(max, g.measureText(q.text).width);
  if (back) {
    box(g, -w / 2 - 35, -size * 0.99, w + 70, size * 1.57, size * 0.28, '#040b12e0');
    box(g, -w / 2, -size * 0.99, w * Math.max(0.01, open), 4, 2, accent);
  }
  g.globalAlpha *= 0.65 + 0.35 * open;
  label(g, q.text, 0, 0, size, color, max, 'center', 800);
  g.restore();
}
function heading(g, text, t, ink, accent, base, right = false) {
  let size = 112,
    rows = [];
  do {
    font(g, size, 850);
    rows = lines(g, text, 848);
    if (rows.length <= 2 || size <= 47) break;
    size -= 4;
  } while (true);
  const dy = size * 1.42;
  rows.forEach((str, j) => {
    const f = easeOut((t + 0.16 - 0.058 * j) / 0.58);
    const y = base + (j - (rows.length - 1) / 2) * dy;
    g.save();
    g.beginPath();
    g.rect(60, y - size * 1.02, 951, size * 1.49);
    g.clip();
    label(
      g,
      str,
      right ? 965 : 540,
      y + size * (1 - f) * 1.34,
      size,
      j % 2 ? accent : ink,
      850,
      right ? 'right' : 'center',
      850,
    );
    g.restore();
  });
}
function figure(g, text, style, t, beat) {
  g.save();
  const { accent, ink } = style;
  g.rotate(-0.07 + 0.08 * easeOut(t * 0.9));
  const size = 311;
  font(g, size, 880);
  g.textAlign = 'center';
  g.direction = 'ltr';
  g.strokeStyle = ink + '30';
  g.lineWidth = 2.5;
  for (let i = -1; i <= 1; i += 2) g.strokeText(text, 0, 108 + i * (232 + beat * 23), 852);
  g.fillStyle = gradient(g, 0, -163, 50, 140, [ink, ink, style.strong]);
  g.fillText(text, 0, 108 + 75 * (1 - easeOut(t * 2)), 859);
  const w = 820 * easeOut(t * 1.65);
  line(g, 410, 160, 410 - w, 160, accent, 9);
  circle(g, 410 - w, 160, 12, ink);
  g.restore();
}
function shotFor(scene, index, plan) {
  const generic = ['type', 'stack', 'search', 'figure', 'math'].includes(scene.art);
  let art = scene.art;
  if (/نفيديا|NVIDIA|بطاق[ةه] (?:ال)?رسوم|gpu/i.test(scene.line)) art = index % 2 ? 'chip' : 'gpu';
  else if (art === 'chip' && index % 2 && plan.scenes[index - 1]?.art === 'chip') art = 'gpu';
  else if (generic && plan.literal && !/\d|[٠-٩]/.test(scene.line)) art = 'type';
  if (
    plan.literal &&
    index > 0 &&
    art === 'type' &&
    plan.scenes[index - 1]?.art === 'chip' &&
    /بطاق|رسوم|مروح|شريحة/.test(scene.line)
  )
    art = 'gpu';
  const number = scene.line.match(/[٠-٩0-9]+(?:[.,٫][0-9٠-٩]+)?[%٪]?/)?.[0];
  const bigNumber = number && art === 'figure';
  return {
    ...scene,
    art,
    bigNumber: bigNumber ? number : '',
    typography: art === 'type' || (art === 'figure' && !number),
  };
}
function styleFor(plan, i, look, shot, earth, logo, hint) {
  let light =
    look === 'print' ||
    (look === 'auto' &&
      (hint
        ? hint.light
        : i % 4 === 2 && !['orbit', 'hole', 'outro', 'sun', 'earth', 'mars'].includes(shot.art)));
  const ink = light ? '#10232a' : ivory;
  const accent = hint?.color || [teal, orange, '#21c9aa', '#8bceff'][i % 4];
  return { earth, logo, light, ink, accent, strong: light ? '#006b62' : hint ? ivory : accent };
}
function at(cuts, time) {
  let lo = 0,
    hi = cuts.length - 1;
  while (lo < hi - 1) {
    const m = (lo + hi) >> 1;
    if (time < cuts[m]) hi = m;
    else lo = m;
  }
  return lo;
}
async function ready(logo) {
  await Promise.all([
    logo.decode(),
    document.fonts.load('800 84px Kufi', 'وتد'),
    document.fonts.load('850 66px Inter', 'W'),
  ]);
}
export async function overlay(plan, logo, withLogo) {
  await ready(logo);
  const cache = new Map();
  return (g, time, cuts) => {
    const i = at(cuts, time),
      d = cuts[i + 1] - cuts[i],
      t = time - cuts[i];
    const w = g.canvas.width,
      h = g.canvas.height;
    const scale = Math.min(w / 1080, h / 890);
    if (!cache.has(i)) cache.set(i, cueList(g, plan.scenes[i].line, 68, 870, 5));
    const list = cache.get(i),
      q = cueAt(list, t / d);
    g.save();
    g.scale(scale, scale);
    const width = w / scale,
      height = h / scale;
    if (withLogo) brand(g, logo, width - 100, 106, 93);
    kinetic(g, q, t - q.from * d, width / 2, height * 0.8, 874, 68, ivory, teal, true);
    g.restore();
  };
}
// Layout changes follow the phrase rather than running a single backdrop on repeat.
function editorial(g, cues, q, t, p, age, shot, style, variant) {
  const { ink, strong, light, accent } = style;
  const enter = easeOut(age / 0.35 + 0.08),
    idx = cues.indexOf(q);
  if (variant === 0) {
    // Tight tracking-like growth without separating joined Arabic glyphs.
    const words = q.text.split(/\s+/);
    const mid = Math.ceil(words.length / 2);
    const top = words.slice(0, mid).join(' '),
      bottom = words.slice(mid).join(' ');
    const size = bottom ? 163 : 191;
    g.save();
    g.translate(540, 990);
    const zoom = 1.19 - 0.21 * enter + 0.045 * p;
    g.scale(zoom, zoom);
    label(g, top, 0, (bottom ? -75 : 34) + 50 * (1 - enter), size, ink, 860, 'center', 900);
    if (bottom) {
      g.save();
      g.globalAlpha = easeOut(age / 0.28);
      label(
        g,
        bottom,
        0,
        151 + 110 * (1 - enter),
        size,
        gradient(g, -398, 43, 409, 184, [strong, light ? '#7144be' : '#b5a3ff', strong]),
        860,
        'center',
        900,
      );
      g.restore();
    }
    g.restore();
  } else if (variant === 1) {
    // Camera follows a compositor's list of the actual phrases.
    const pos = idx - (idx ? 1 - enter : 0);
    g.save();
    g.beginPath();
    g.rect(0, 570, 1080, 799);
    g.clip();
    for (let j = Math.max(0, idx - 3); j <= Math.min(cues.length - 1, idx + 2); j++) {
      const d = j - pos;
      const intensity = Math.max(0, 1 - Math.abs(d));
      g.globalAlpha = 0.14 + 0.86 * intensity;
      label(g, cues[j].text, 947, 991 + 188 * d, 72 + 21 * intensity, ink, 825, 'right', 720);
    }
    g.restore();
    circle(g, 82, 959, 14 + 7 * enter, strong);
    line(g, 950, 1068, 950 - 830 * enter, 1068, strong, 4);
  } else if (variant === 2) {
    // A mobile composing screen in perspective, with a masked RTL reveal.
    g.save();
    g.translate(540, 972);
    g.rotate(-0.08 + 0.095 * p);
    const z = 0.93 + 0.09 * p;
    g.scale(z, z);
    g.shadowColor = '#05122245';
    g.shadowBlur = 70;
    g.shadowOffsetY = 32;
    box(g, -416, -414, 832, 824, 76, '#12161e', '#89919a');
    g.shadowColor = 'transparent';
    box(g, -401, -396, 802, 789, 64, '#f7f8fa');
    box(g, -94, -373, 188, 46, 24, '#13151a');
    label(g, 'WATAD TECH', 0, -218, 32, '#0e2622', 360, 'center', 750);
    const width = 680 * enter;
    g.save();
    g.beginPath();
    g.rect(342 - width, -171, width, 192);
    g.clip();
    label(g, q.text, 321, -48, 76, '#101519', 645, 'right');
    g.restore();
    line(g, 344 - width, -121, 344 - width, -25, '#008778', 5);
    for (let j = 0; j < 3; j++) {
      const count = 10 - j;
      for (let k = 0; k < count; k++) box(g, (k - count / 2) * 71, 72 + 81 * j, 61, 67, 13, '#e1e6eb');
    }
    box(g, -206, 319, 412, 46, 14, '#c6d0d8');
    circle(g, 305, 340, 27, accent);
    g.restore();
  } else {
    const paper = light ? '#101922' : '#fcf5e4';
    const list = q.text.split(/\s+/);
    const first = list.shift(),
      rest = list.join(' ');
    g.save();
    g.translate(540, 947);
    g.rotate(-0.044 + 0.034 * p);
    g.fillStyle = paper;
    g.fillRect(-635, -147, 1270 * easeOut(t * 2 + 0.2), 289);
    label(g, first, (1 - enter) * 68, 56, 175, light ? '#fff' : '#0e171c', 871, 'center', 900);
    label(g, rest, 0, 312 + 48 * (1 - enter), 101, ink, 797);
    g.restore();
  }
}

export async function prepare(plan, logo, look) {
  await ready(logo);
  const earth = plan.scenes.some((s) => s.art === 'orbit' || s.art === 'earth')
    ? await globe(600).catch(() => null)
    : null;
  const backgrounds = [plate(false), plate(true)];
  const shots = plan.scenes.map((s, i) => shotFor(s, i, plan));
  let order = 0,
    previousLayout = -1;
  for (const shot of shots) {
    if (!shot.typography || shot.image) continue;
    shot.layout = /موقع|مساعد|منص[ةه]|شاش[ةه]|رسالة|جوال|الهاتف/.test(shot.line) ? 2 : order % 4;
    if (shot.layout === previousLayout) shot.layout = (previousLayout + 1) % 4;
    previousLayout = shot.layout;
    order = shot.layout + 1;
  }
  const end = shots.length - 1;
  const byIndex = new Map();
  return (g, time, cuts) => {
    const i = at(cuts, time),
      shot = shots[i];
    const t = time - cuts[i],
      d = cuts[i + 1] - cuts[i],
      p = clamp(t / d);
    const reference = plan.reference;
    const sampleT = reference ? (time * reference.duration) / cuts.at(-1) : 0;
    const sample = reference?.samples[Math.floor((sampleT / reference.duration) * reference.samples.length)];
    const pulse = sample && sample.change > 0.25 ? sample.change : 0;
    const style = styleFor(plan, i, look, shot, earth, logo, sample);
    const { light, ink, accent, strong } = style;
    const sign = i % 2 ? -1 : 1;
    const push = 1 - easeOut(t / 0.72 + 0.08);
    const tail = i !== end ? smooth(1 - (d - t) / 0.44) : 0;
    if (!byIndex.has(i)) {
      const loud = plan.literal || shot.typography;
      byIndex.set(i, cueList(g, shot.line, loud ? 93 : 62, 827, loud ? 4 : 6));
    }
    const q = cueAt(byIndex.get(i), p),
      age = t - d * q.from;
    const beat = 1 - easeOut(age / 0.35);
    g.save();
    g.lineCap = 'round';
    g.drawImage(backgrounds[Number(light)], 0, 0);
    environment(g, time, style, i, beat);
    const abstract = shot.typography && !shot.image;
    const heroAbove = (plan.literal || i % 3 === 1) && !abstract;
    const center = abstract ? 925 : heroAbove ? 772 : 965;
    g.save();
    const camera = (1.03 + 0.075 * p + 0.14 * tail + 0.105 * pulse + 0.012 * beat) * (1 + 0.27 * push);
    g.translate(540 + sign * (112 * push - 90 * tail + 24 * (p - 0.5)), center + Math.sin(time * 1.76) * 15);
    g.rotate(sign * (0.055 * push + 0.024 * (p - 0.5) - 0.08 * tail));
    g.scale(camera, camera);
    if (shot.bigNumber) figure(g, shot.bigNumber, style, t, beat);
    else if (!abstract) visual(g, shot, t, p, style);
    g.restore();
    const wash = g.createLinearGradient(0, 1170, 0, 1750);
    wash.addColorStop(0, light ? '#e3ede600' : '#040a1200');
    wash.addColorStop(1, light ? '#edf1e8dc' : '#050a11f3');
    g.fillStyle = wash;
    g.fillRect(0, 1170, 1080, 750);
    if (!plan.literal) {
      const y = heroAbove ? 1322 : abstract ? 521 : 432;
      heading(g, shot.title, t, ink, strong, y, i % 3 === 2);
    }
    if (abstract) {
      editorial(g, byIndex.get(i), q, t, p, age, shot, style, shot.layout);
    } else if (plan.literal) {
      const y = 1390;
      const intro = easeOut(age / 0.42 + 0.15);
      g.save();
      g.translate(sign * 90 * (intro - 1), 0);
      kinetic(g, q, age, 540, y, 855, 93, ink, strong, false);
      const w = 74 + 308 * intro;
      line(g, 540 - w / 2, y + 85, 540 + w / 2, y + 85, strong, 9);
      g.restore();
    } else {
      const y = heroAbove ? 1570 : 1482;
      if (shot.line.trim() !== shot.title.trim()) kinetic(g, q, age, 540, y, 855, 62, ink, strong, !light);
      if (light) line(g, 462, y + 60, 618, y + 60, strong, 7);
    }
    // Small brand lockup kept clear of the narrative area.
    brand(g, logo, 915, 178, 96);
    if (!plan.literal) label(g, 'WATAD TECH', 840, 192, 30, ink, 278, 'right', 800);
    if (i !== end) {
      const start = Math.min(0.215, d * 0.17, (cuts[i + 2] - cuts[i + 1]) * 0.17);
      transition(g, (t - d) / start, i + 1, [teal, orange, '#91c5f6'][i % 3]);
    }
    if (i) {
      const start = Math.min(0.215, d * 0.17, (cuts[i] - cuts[i - 1]) * 0.17);
      transition(g, t / start, i, [teal, orange, '#91c5f6'][(i - 1) % 3]);
    }
    g.restore();
  };
}
