import { globe } from '../reel/sample.js';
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
function terrain(light) {
  const c = document.createElement('canvas');
  c.width = 1080;
  c.height = 1920;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(775, 680, 35, 470, 780, 1190);
  grad.addColorStop(0, light ? '#fffaf0' : '#143936');
  grad.addColorStop(1, light ? '#e2e9df' : '#0c1219');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1080, 1920);
  const rule = light ? '#23423e0c' : '#b0fff80d';
  for (let x = 0; x <= 1080; x += 72) line(g, x, 0, x, 1920, rule, 1.3);
  for (let y = 0; y <= 1920; y += 72) line(g, 0, y, 1080, y, rule, 1.3);
  return c;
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
  g.save();
  g.rotate(-0.12 + 0.035 * Math.sin(t * 2));
  g.scale(1, 0.89);
  for (let j = 0; j < 4; j++) {
    for (let i = -4; i <= 4; i++) {
      const x = i * 38,
        dx = i * 42,
        y = 260 + (i % 3) * 18;
      const c = i % 3 === 0 ? orange : teal;
      line(g, x, 180, x, y, c + '95', 5);
      line(g, x, y, dx * 1.75, y + 60, c + '95', 5);
      line(g, dx * 1.75, y + 60, dx * 1.75, y + 110, c + '95', 5);
      const f = (t * 0.78 + i * 0.16 + j * 0.13 + 3) % 1;
      circle(g, x, 180 + f * (y - 180), 6, c);
      box(g, x - 9, 180, 18, 43, 4, '#bfcfbd');
    }
    g.rotate(Math.PI / 2);
  }
  card(g, -197, -179, 394, 394, '#10242a', '#597777');
  box(g, -197, -197, 394, 394, 34, '#173937', teal);
  const grad = g.createLinearGradient(-170, -190, 150, 170);
  grad.addColorStop(0, '#3fb8a3');
  grad.addColorStop(0.5, '#175650');
  grad.addColorStop(1, '#123938');
  box(g, -155, -155, 310, 310, 20, grad, '#85e2ca');
  label(g, '01 01', 0, -12, 69, ivory);
  label(g, '10 11', 0, 72, 69, ivory);
  circle(g, -171, -168, 7, orange);
  g.restore();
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
  g.translate(540, 927);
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
  } else if (kind === 'chip') chip(g, t);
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
    let word =
      kind === 'math'
        ? '∑'
        : kind === 'figure'
          ? scene.line.match(/[٠-٩0-9]+(?:[.,٫][0-9٠-٩]+)?[%٪]?/)?.[0]
          : null;
    word = word || scene.title.split(/\s+/).sort((a, b) => b.length - a.length)[0];
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.ellipse(0, 0, 312 + i * 25, 200 + i * 18, t * 0.23 + i * 0.37, 0, TAU);
      g.strokeStyle = ink + '27';
      g.lineWidth = 3;
      g.stroke();
      const a = t * 1.2 + i * 1.8,
        rot = t * 0.23 + i * 0.37,
        x = (312 + i * 25) * Math.cos(a),
        y = (200 + i * 18) * Math.sin(a);
      circle(
        g,
        x * Math.cos(rot) - y * Math.sin(rot),
        x * Math.sin(rot) + y * Math.cos(rot),
        11 + i * 2,
        i % 2 ? teal : orange,
      );
    }
    g.rotate(-0.07 + 0.04 * Math.sin(t * 1.3));
    box(g, -353, -117, 706, 234, 29, accent);
    label(g, word, 0, 49, 141, dark, 655);
  }
  g.restore();
}
export async function prepare(plan, logo, look) {
  await Promise.all([
    logo.decode(),
    document.fonts.load('700 64px Kufi', 'وتد'),
    document.fonts.load('700 50px Inter', 'W'),
  ]);
  const earth = plan.scenes.some((s) => s.art === 'orbit' || s.art === 'earth')
    ? await globe(390).catch(() => null)
    : null;
  const bg = [terrain(false), terrain(true)];
  return (g, time, cuts) => {
    let i = cuts.findIndex((v, i) => i > 0 && v > time) - 1;
    if (i < 0) i = plan.scenes.length - 1;
    const scene = plan.scenes[i],
      t = time - cuts[i],
      p = clamp(t / (cuts[i + 1] - cuts[i]));
    const light =
      look === 'print' ||
      (look === 'auto' &&
        i % 2 === 1 &&
        !['orbit', 'outro', 'hole', 'earth', 'sun', 'mars'].includes(scene.art));
    const ink = light ? dark : ivory,
      accent = i % 3 === 2 ? orange : teal,
      strong = light ? (accent === teal ? '#027665' : '#ad4a13') : accent;
    g.save();
    g.drawImage(bg[Number(light)], 0, 0);
    g.lineCap = 'round';
    const width = 896 / plan.scenes.length;
    for (let j = 0; j < plan.scenes.length; j++) {
      const x = 92 + j * width;
      box(g, x, 101, width - 9, 8, 4, ink + '30');
      if (i >= j) box(g, x, 101, (width - 9) * (i === j ? p : 1), 8, 4, strong);
    }
    brand(g, logo, 937, 208, 95);
    label(g, 'وَتَد تِك', 863, 207, 36, ink, 320, 'right');
    label(g, 'WATAD TECH', 863, 242, 20, strong, 320, 'right');
    label(g, pad(i + 1) + '   /   ' + pad(plan.scenes.length), 92, 219, 28, ink, 300, 'left');
    const pop = ease(t * 2.6 + 0.36);
    g.save();
    g.translate(0, 60 * (1 - pop));
    let size = 94,
      titles;
    do {
      font(g, size);
      titles = lines(g, scene.title, 875);
      size -= 3;
    } while (titles.length > 2 && size > 46);
    size += 3;
    const step = size * 1.55,
      base = 462 - ((titles.length - 1) * step) / 2;
    titles.slice(0, 3).forEach((l, j) => label(g, l, 540, base + j * step, size, j ? strong : ink, 885));
    g.restore();
    visual(g, scene, t, p, { ink, accent, earth, logo });
    // Keep each phrase joined for RTL shaping, with progress measured inside this scene.
    const words = scene.line.split(/\s+/);
    const pieces = [];
    font(g, 52, 650);
    let from = 0;
    for (let k = 1; k <= words.length; k++) {
      if (k - from > 5 || g.measureText(words.slice(from, k).join(' ')).width > 793) {
        if (k - 1 > from) pieces.push({ from, text: words.slice(from, k - 1).join(' ') });
        from = k - 1;
      }
    }
    pieces.push({ from, text: words.slice(from).join(' ') });
    const pos = Math.min(words.length - 1, Math.floor(p * words.length));
    let k = pieces.findLastIndex((x) => pos >= x.from);
    const first = k - (k % 2);
    const second = pieces[first + 1];
    for (let j = 0; j < (second ? 2 : 1); j++) {
      label(
        g,
        pieces[first + j].text,
        540,
        (second ? 1435 : 1477) + 93 * j,
        52,
        first + j === k ? strong : ink,
        835,
        'center',
        650,
      );
    }
    line(g, 100, 1645, 980, 1645, ink + '30', 2);
    label(g, '@watad.tech', 100, 1715, 34, strong, 420, 'left');
    label(g, plan.category, 980, 1715, 32, ink, 380, 'right');
    if (i && t < 0.26) {
      const u = ease(t / 0.26);
      g.fillStyle = accent;
      if (i % 2) g.fillRect(-180 + 1260 * u, 0, 180, 1920);
      else g.fillRect(0, 2140 * u - 220, 1080, 220);
    }
    g.restore();
  };
}
