const tau = Math.PI * 2,
  clamp = (n) => Math.min(1, Math.max(0, n));
export const easeOut = (n) => 1 - (1 - clamp(n)) ** 4;
export const smooth = (n) => {
  const x = clamp(n);
  return x * x * (3 - 2 * x);
};
const random = (i) => Math.abs(Math.sin(i * 127.1 + 311.7) * 43758.5453) % 1;
export function gradient(g, x, y, x2, y2, colors) {
  const fill = g.createLinearGradient(x, y, x2, y2);
  colors.forEach((c, i) => fill.addColorStop(i / (colors.length - 1), c));
  return fill;
}
function path(g, points, color, stroke, width = 2) {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (color) {
    g.closePath();
    g.fillStyle = color;
    g.fill();
  }
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.stroke();
  }
}
function dot(g, x, y, r, c) {
  g.beginPath();
  g.arc(x, y, r, 0, tau);
  g.fillStyle = c;
  g.fill();
}
function glow(g, x, y, r, c, alpha) {
  const fill = g.createRadialGradient(x, y, 0, x, y, r);
  fill.addColorStop(0, c + alpha);
  fill.addColorStop(1, c + '00');
  dot(g, x, y, r, fill);
}
// Full frame exposure with a stable grain plate. Nothing random changes between export and preview.
export function plate(light) {
  const c = document.createElement('canvas');
  c.width = 1080;
  c.height = 1920;
  const g = c.getContext('2d');
  g.fillStyle = gradient(
    g,
    0,
    0,
    620,
    1920,
    light ? ['#f3f6ed', '#fff9ec', '#d4e4dd'] : ['#061519', '#10141b', '#04080f'],
  );
  g.fillRect(0, 0, c.width, c.height);
  const texture = document.createElement('canvas');
  texture.width = texture.height = 192;
  const q = texture.getContext('2d'),
    pixels = q.createImageData(192, 192);
  for (let i = 0; i < pixels.data.length; i += 4) {
    pixels.data.fill(random(i) < 0.5 ? 0 : 255, i, i + 3);
    pixels.data[i + 3] = random(i + 1) * 10;
  }
  q.putImageData(pixels, 0, 0);
  g.fillStyle = g.createPattern(texture, 'repeat');
  g.fillRect(0, 0, 1080, 1920);
  return c;
}
export function environment(g, time, style, index, beat) {
  const { ink, accent, light } = style;
  g.save();
  const offset = index % 2 ? -1 : 1;
  glow(
    g,
    540 + offset * 327 * Math.cos(time * 0.45),
    870 + 165 * Math.sin(time * 0.56),
    830,
    accent,
    light ? '44' : '42',
  );
  glow(
    g,
    250 - 260 * Math.sin(time * 0.25),
    1010,
    650,
    index % 2 ? '#18bcb4' : '#faa161',
    light ? '20' : '25',
  );
  // Foreshortened depth planes, vanishing at the subject.
  g.translate(540, 910);
  g.rotate(offset * (0.28 + 0.035 * Math.sin(0.6 * time)));
  const q = ink + (light ? '14' : '19');
  for (let j = 0; j < 19; j++) {
    const z = (j + 1.2 - ((time * 0.9) % 1)) / 20;
    const y = 71 + 680 * z * z;
    path(
      g,
      [
        [-930, y],
        [930, y],
      ],
      null,
      q,
      1.5,
    );
  }
  for (let i = -13; i <= 13; i++)
    path(
      g,
      [
        [i * 18, 65],
        [i * 135, 765],
      ],
      null,
      q,
      1.4,
    );
  for (let i = 0; i < 85; i++) {
    const z = random(i + 104);
    const x = 1420 * (((random(i) + 0.05 * time * (z + 0.1)) % 1) - 0.5);
    const y = (random(i + 20) - 0.5) * 1620;
    dot(g, x, y, 0.9 + 3 * z * z, ink + (z > 0.8 ? '65' : '32'));
  }
  for (let i = 0; i < 4; i++) {
    const r = 280 + i * 92 + beat * 25;
    const start = time * (0.18 + 0.1 * i) + i * 3.4;
    g.beginPath();
    g.arc(0, 0, r, start, start + Math.PI * 0.84);
    g.lineWidth = i === 1 ? 3 : 1.5;
    g.strokeStyle = i === 1 ? accent + '91' : ink + '30';
    g.stroke();
  }
  g.restore();
}
// Orthographic exploded chip package. Move each layer on its own depth axis.
export function processor(g, t, p, accent) {
  const angle = 0.68 + 0.13 * Math.sin(t * 0.83);
  const tilt = 0.56 + 0.1 * Math.sin(t * 0.72);
  const spread = 35 + 54 * easeOut(t * 1.6) + 20 * Math.sin(t * 1.8);
  const project = (x, y, z) => [
    x * Math.cos(angle) - y * Math.sin(angle),
    (x * Math.sin(angle) + y * Math.cos(angle)) * tilt - z,
  ];
  const slab = (w, z, h, c, stroke) => {
    const pts = [
      [-w, -w],
      [w, -w],
      [w, w],
      [-w, w],
    ];
    const top = pts.map(([x, y]) => project(x, y, z));
    const foot = pts.map(([x, y]) => project(x, y, z - h));
    for (let i = 1; i < 3; i++)
      path(g, [top[i], top[i + 1], foot[i + 1], foot[i]], i === 1 ? '#1a3037' : '#07161b', '#467076');
    path(g, top, c, stroke, 3);
  };
  const plane = (z, fn) => {
    g.save();
    g.translate(0, -z);
    g.scale(1, tilt);
    g.rotate(angle);
    fn();
    g.restore();
  };
  g.save();
  g.translate(0, 54 + 21 * Math.sin(t * 1.2));
  glow(g, 0, -70, 404, accent, '88');
  const metal = gradient(g, -262, -90, 255, 31, ['#122931', '#154542', '#17303b', '#111922']);
  slab(267, -spread, 31, metal, accent);
  plane(-spread, () => {
    for (let j = 0; j < 4; j++) {
      for (let i = -9; i <= 9; i++) {
        const x = i * 24;
        path(
          g,
          [
            [x, 170],
            [x, 204],
            [x + 13, 218],
            [x + 13, 257],
          ],
          null,
          '#78bfb2',
          2,
        );
        if (i % 2 === 0) dot(g, x + 13, 247, 5, '#f4c686');
        dot(g, x, 170 + 36 * ((t * 1.6 + i * 0.25 + j + 11) % 1), 4, accent);
      }
      g.rotate(Math.PI / 2);
    }
  });
  for (let j = 0; j < 4; j++) {
    const x = j % 2 ? 153 : -153,
      y = j > 1 ? 153 : -153;
    path(g, [project(x, y, -spread), project(x, y, spread + 50)], null, accent + 'ad', 3);
    dot(g, ...project(x, y, -spread + ((p * 3 + j / 4) % 1) * (spread * 2 + 50)), 6, '#fff3cd');
  }
  slab(197, 4, 24, gradient(g, -180, 0, 176, 0, ['#8198a1', '#dbddd4', '#72948b', '#ced6cb']), '#e0e7d6');
  slab(166, 17, 10, '#111f26', '#153131');
  const z = spread + 44;
  slab(
    151,
    z,
    18,
    gradient(g, -130, -z - 90, 124, -z + 90, ['#065852', accent, '#18544e', '#e8aa60']),
    accent,
  );
  plane(z, () => {
    g.beginPath();
    g.rect(-149, -149, 298, 298);
    g.clip();
    for (let i = -7; i < 7; i++)
      for (let k = -7; k < 7; k++) {
        const main = Math.abs(i) < 4 && Math.abs(k) < 6;
        g.fillStyle = main ? (random(344 + i * 41 + k) > 0.7 ? '#0f4943' : '#17373d') : '#213944b3';
        g.fillRect(20 * i + 1, 20 * k + 1, 17, 17);
      }
    const shine = 390 * ((t * 0.6) % 1) - 260;
    g.fillStyle = gradient(g, shine, 0, shine + 134, 0, ['#ffffff00', '#ffffff75', '#ffffff00']);
    g.fillRect(shine, -151, 134, 302);
  });
  g.restore();
}
export function gpu(g, t, accent) {
  g.save();
  g.rotate(-0.34 + 0.07 * Math.sin(t * 1.4));
  g.transform(1, 0.04 * Math.sin(t), 0.15, 0.87 + 0.07 * Math.sin(t), 0, 0);
  const steel = gradient(g, -310, -150, 340, 180, ['#334045', '#a8b3ae', '#293337', '#607378', '#233338']);
  const outline = [
    [-382, -154],
    [-333, -196],
    [315, -196],
    [382, -138],
    [382, 158],
    [326, 196],
    [-323, 196],
    [-382, 143],
  ];
  path(
    g,
    outline.map(([x, y]) => [x + 7, y + 33]),
    '#08171e',
    '#638780',
  );
  for (let k = -14; k <= 14; k++)
    path(
      g,
      [
        [k * 21, 195],
        [k * 21 + 7, 226],
      ],
      null,
      '#5a6969',
      6,
    );
  path(g, outline, steel, '#cbddd1');
  path(
    g,
    [
      [0, -190],
      [116, -190],
      [24, -37],
      [24, 37],
      [116, 190],
      [-116, 190],
      [-24, 37],
      [-24, -37],
      [-116, -190],
    ],
    '#111e23',
    '#84a7a3',
  );
  for (const side of [-1, 1]) {
    g.save();
    g.translate(side * 198, 0);
    dot(g, 0, 0, 171, '#131718');
    dot(g, 0, 0, 163, '#738384');
    dot(g, 0, 0, 159, '#070c11');
    g.rotate(t * 2.9 * side + 11 * easeOut(t * 1.1));
    const blade = gradient(g, 33, -10, 151, 80, ['#0c171b', '#697f83', '#23363a']);
    for (let j = 0; j < 11; j++) {
      g.beginPath();
      g.moveTo(31, -14);
      g.bezierCurveTo(84, -31, 134, -5, 150, 36);
      g.lineTo(113, 93);
      g.quadraticCurveTo(110, 27, 27, 17);
      g.closePath();
      g.fillStyle = blade;
      g.fill();
      g.strokeStyle = '#94ada6';
      g.lineWidth = 1.4;
      g.stroke();
      g.rotate(tau / 11);
    }
    dot(g, 0, 0, 52, '#121d21');
    dot(g, 0, 0, 40, steel);
    dot(g, 0, 0, 36, '#102127');
    dot(g, 0, 0, 10, accent);
    g.restore();
  }
  for (const sign of [-1, 1])
    path(
      g,
      [
        [sign * 49, -172],
        [sign * 10, -92],
        [sign * 10, 92],
        [sign * 49, 172],
      ],
      null,
      accent,
      6,
    );
  glow(g, 0, 0, 136, accent, '60');
  g.restore();
}
// Abstract flowing threads are a quiet backdrop for key phrases that lack a literal illustration.
export function ribbon(g, t, accent, ink) {
  g.save();
  g.rotate(-0.26 + 0.07 * Math.sin(t));
  for (let j = 0; j < 38; j++) {
    const f = j / 38;
    g.beginPath();
    for (let x = -800; x <= 800; x += 20) {
      const a = x / 222 + t * 1.3 + f * 3.4;
      const y = Math.cos(a) * 139 + Math.sin(t * 0.92 - f + x / 122) * 72 + (f - 0.5) * 185;
      if (x === -800) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.strokeStyle = f < 0.5 ? accent + '90' : ink + '58';
    g.lineWidth = 1.8;
    g.stroke();
  }
  g.restore();
}
export function transition(g, phase, index, color) {
  if (Math.abs(phase) >= 1) return;
  const u = smooth((phase + 1) / 2);
  g.save();
  if (index % 3 === 1) {
    g.translate(540, 960);
    g.rotate(-0.33);
    const x = 2750 * (2 * u - 1);
    g.fillStyle = color;
    g.fillRect(x - 1050, -1400, 2100, 2800);
    g.fillStyle = '#071519';
    g.fillRect(x - 973, -1400, 1740, 2800);
    g.fillStyle = '#f9e5c9';
    g.fillRect(x + 1100, -1400, 22, 2800);
  } else if (index % 3 === 2) {
    g.translate(540, 960);
    g.beginPath();
    g.arc(0, 0, Math.max(1, 1850 * u), 0, tau);
    g.strokeStyle = color;
    g.lineWidth = 42;
    g.stroke();
    g.fillStyle = phase < 0 ? color : '#091618';
    if (phase < 0) {
      dot(g, 0, 0, Math.min(1150, 2450 * u), color);
    } else {
      g.beginPath();
      g.rect(-540, -960, 1080, 1920);
      g.arc(0, 0, Math.max(0.1, (u - 0.5) * 2580), 0, tau);
      g.fillStyle = color;
      g.fill('evenodd');
    }
  } else {
    for (let j = 0; j < 6; j++) {
      const k = clamp((u - j * 0.038) * 1.25);
      g.fillStyle = j % 2 ? '#0b1d21' : color;
      g.fillRect(j * 180 - 1, 1920 - 3840 * k, 182, 1920);
    }
  }
  g.restore();
}
