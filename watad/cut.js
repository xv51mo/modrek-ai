import { easeOut, smooth, gradient } from './cinema.js?v=4';

// A launch-film edit decision list. Anchors are source frames, not timers on the output.
// No source media or copy is bundled. This profile is applied only after visual verification.
const beats = [
  [0, 2, 'burst'],
  [46, 1, 'capsule'],
  [80, 1, 'phone'],
  [147, 1, 'mosaic'],
  [173, 3, 'mosaic'],
  [215, 1, 'zoom'],
  [250, 4, 'globe'],
  [313, 2, 'meet'],
  [326, 3, 'mark'],
  [367, 2, 'field'],
  [390, 2, 'type'],
  [415, 3, 'fly'],
  [459, 2, 'menu'],
  [502, 2, 'menu'],
  [552, 2, 'menu'],
  [598, 2, 'menu'],
  [643, 4, 'switch'],
  [710, 1, 'day'],
  [750, 1, 'night'],
  [785, 1, 'list'],
  [806, 1, 'list'],
  [827, 1, 'list'],
  [848, 2, 'grid'],
  [921, 2, 'generate'],
  [953, 0, 'gallery'],
  [1057, 5, 'desk'],
  [1131, 3, 'lockup'],
  [1191, 2, 'chart'],
  [1237, 5, 'end'],
];
export const launchProbes = [
  [3.6, 164],
  [6.3, 220],
  [11.2, 249],
  [12.55, 140],
  [17, 237],
  [24, 153],
  [25.33, 103],
  [30, 208],
  [36, 188],
  [42.6, 251],
];
export const matchesLaunch = (video, means) =>
  Math.abs(video.videoWidth / video.videoHeight - 16 / 9) < 0.018 &&
  Math.abs(video.duration - 44.67) < 0.21 &&
  means.length === launchProbes.length &&
  means.every((n, i) => Math.abs(n - launchProbes[i][1]) < 23);

// Find phrase breaks close to the space available in each shot. Preserve whitespace,
// never ellipsize, and allow one explicitly authored line for each active shot.
export function fitLaunch(text) {
  const active = beats.filter((b) => b[1]);
  const groups = text.match(/[^\n]*\S[^\n]*(?:\n\s*|$)/gu);
  const tokens = text.match(/\s*\S+\s*/gu) || [];
  const parts = [];
  if (groups?.length === active.length && groups.join('') === text) parts.push(...groups);
  else {
    const total = active.reduce((sum, b) => sum + b[1], 0);
    let start = 0,
      target = 0;
    const sparse = tokens.length < active.length;
    for (const [i, [, weight]] of active.entries()) {
      target += weight;
      const ideal = (tokens.length * target) / total;
      const remaining = active.length - 1 - i;
      let end = tokens.length;
      if (remaining) {
        if (sparse) end = Math.max(i === 0 ? 1 : start, Math.round(ideal));
        else {
          const a = Math.max(start + 1, Math.floor(ideal - 1.5)),
            b = Math.min(tokens.length - remaining, Math.ceil(ideal + 1.5));
          let best = Infinity;
          end = Math.min(tokens.length - remaining, start + 1);
          for (let j = a; j <= b; j++) {
            const score =
              Math.abs(j - ideal) +
              Math.abs(j - start - (weight * tokens.length) / total) * 0.25 -
              (/[.،!؟,;:]\s*$/u.test(tokens[j - 1]) ? 0.76 : 0);
            if (score < best) {
              best = score;
              end = j;
            }
          }
        }
      }
      parts.push(tokens.slice(start, end).join(''));
      start = end;
    }
  }
  let i = 0;
  return beats.map(([frame, weight, kind]) => ({ time: frame / 30, kind, line: weight ? parts[i++] : '' }));
}

export function phrases(text, duration) {
  const out = [];
  let current = '';
  const tokens = text.match(/\s*\S+\s*/gu) || [];
  const max = Math.max(5, Math.ceil(tokens.length / Math.max(1, Math.floor(duration / 1.05))));
  for (const token of tokens) {
    if (
      current &&
      (current.trim().split(/\s+/).length >= max ||
        /\n\s*$/u.test(current) ||
        (/[.!؟،]\s*$/u.test(current) && current.trim().split(/\s+/).length >= 2))
    ) {
      out.push({ line: current });
      current = '';
    }
    current += token;
  }
  if (current) out.push({ line: current });
  return out;
}
export function sceneIndex(cuts, t) {
  let lo = 0,
    hi = cuts.length - 1;
  while (lo + 1 < hi) {
    const m = (lo + hi) >> 1;
    if (cuts[m] <= t) lo = m;
    else hi = m;
  }
  return lo;
}
export function sourceTime(cuts, anchors, t) {
  const i = sceneIndex(cuts, t);
  return anchors[i] + (anchors[i + 1] - anchors[i]) * clamp((t - cuts[i]) / (cuts[i + 1] - cuts[i]));
}
const clamp = (x) => Math.min(1, Math.max(0, x));
const black = '#101014',
  white = '#fff';
const palette = ['#695fed', '#ff388b', '#ff8138', '#ff4186', '#979aff'];
const rect = (g, x, y, w, h, c, r = 0) => {
  g.fillStyle = c;
  if (!r) g.fillRect(x, y, w, h);
  else {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  }
};
function ink(g, t, height = 720) {
  const x = Math.sin(t * 4) * height * 0.22;
  return gradient(g, 0, height * 0.14 + x, height * 0.28, height * 0.86 + x, palette);
}
function set(g, size, weight) {
  g.font = weight + ' ' + size + 'px Inter,Kufi,sans-serif';
}
function title(g, text, x, y, size, max, color, weight = 800, lines = 1) {
  if (!text) return;
  g.direction = /^[a-z0-9]/i.test(text) ? 'ltr' : 'rtl';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = color;
  let rows = [text];
  set(g, size, weight);
  if (lines > 1 && g.measureText(text).width > max) {
    const words = text.split(/\s+/);
    let best = Infinity;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(' '),
        b = words.slice(i).join(' ');
      const score = Math.max(g.measureText(a).width, g.measureText(b).width);
      if (score < best) {
        rows = [a, b];
        best = score;
      }
    }
  }
  const span = Math.max(1, ...rows.map((row) => g.measureText(row).width));
  size *= Math.min(1, max / span);
  set(g, size, weight);
  rows.forEach((row, j) => {
    const m = g.measureText(row);
    const shift = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    g.fillText(row, x, y + shift + (j - (rows.length - 1) / 2) * size * 1.55, max);
  });
}
function wash(g, t, spread) {
  rect(g, 0, 0, 1280, 720, white);
  g.save();
  g.translate(640, 360);
  g.scale(spread * 1.28, spread);
  const grad = g.createRadialGradient(0, 0, 8, 0, 0, 460);
  ['#ff664a', '#ff476c', '#ed46ae', '#8880fe', '#a3c3ff', '#fff'].forEach((c, i) =>
    grad.addColorStop(i / 5, c),
  );
  for (let i = -7; i < 7; i++) {
    g.save();
    g.translate(0, 42 * Math.sin(i * 2.4 + t * 6));
    rect(g, i * 96 - 1, -600, 98, 1200, grad);
    g.restore();
  }
  g.restore();
}
function badge(g, logo, x, y, s) {
  g.save();
  g.beginPath();
  g.arc(x, y, s / 2, 0, Math.PI * 2);
  g.clip();
  rect(g, x - s / 2, y - s / 2, s, s, '#101419');
  g.drawImage(logo, x - s / 2, y - s / 2, s, s);
  g.restore();
}
function photoLabel(g, line, y, w = 850) {
  const height = 90;
  set(g, 46, 800);
  w = Math.min(w, g.measureText(line).width + 74);
  g.save();
  g.shadowColor = '#17143220';
  g.shadowBlur = 22;
  g.shadowOffsetY = 6;
  rect(g, 640 - w / 2, y - height / 2, w, height, white, 26);
  g.restore();
  title(g, line, 640, y, 46, w - 46, black);
}
function launch(g, scene, scenes, i, t, age, p, logo, withLogo, line) {
  const enter = easeOut(age / 0.38);
  const up = (1 - enter) * 46;
  const frame = t * 30;
  const clear = () => rect(g, 0, 0, 1280, 720, white);
  switch (scene.kind) {
    case 'burst': {
      clear();
      const expand = smooth((age - 0.43) / 0.3);
      const first = line.split(/\s+/)[0] || '';
      if (expand > 0) wash(g, age, expand * (0.69 + 0.19 * smooth(p)));
      const f = age < 0.57 ? first : line;
      g.save();
      g.translate(640, 360);
      const zoom = 1.65 - 0.65 * easeOut(age / 0.58) - expand * 0.08;
      g.scale(zoom, zoom);
      g.beginPath();
      const w = 1200 * easeOut((age + 0.01) / 0.43);
      g.rect(-w / 2, -325, w, 650);
      g.clip();
      title(
        g,
        f,
        0,
        0,
        300 - 162 * expand,
        1160,
        expand > 0.53 ? white : gradient(g, -180, -180, 120, 220, palette),
        850,
      );
      g.restore();
      break;
    }
    case 'capsule': {
      clear();
      const end = smooth((p - 0.73) / 0.27);
      const height = 190 + (1 - enter) * 490;
      const w = 730 + (1 - enter) * 620 - 555 * end;
      g.save();
      g.translate(640, 360);
      g.scale(1, 1 - end * 0.8);
      g.beginPath();
      g.roundRect(-w / 2, -height / 2, w, height, height / 2);
      g.clip();
      rect(g, -700, -360, 1400, 720, gradient(g, -400, -120, 315, 141, palette));
      for (let n = -5; n < 6; n++)
        rect(
          g,
          n * 110 - 50,
          -360,
          110,
          720,
          gradient(g, n * 110 - 50, 0, n * 110 + 60, 0, ['#fff2', '#fff0', '#5818b722']),
        );
      title(g, line, 0, 0, 112, w - 50, white);
      g.restore();
      break;
    }
    case 'phone': {
      // Rebuild the top band, feathering it into the moving live-action plate below.
      const sky = gradient(g, 0, 0, 0, 278, ['#ff803b', '#fa495a', '#eb3088', '#d832aa', '#c236bb00']);
      rect(g, 0, 0, 1280, 278, sky);
      if (frame >= 132) {
        const fall = smooth((frame - 132) / 14);
        const cover = gradient(g, 0, 0, 0, 314 + fall * 187, [
          '#ff803b',
          '#f54778',
          '#da409e',
          '#dd37ae',
          '#cd49b5',
          '#d348ba00',
        ]);
        rect(g, 0, 0, 1280, 314 + fall * 187, cover);
      }
      title(g, line, 640, 134 + up, 132, 1120, white, 850);
      break;
    }
    case 'mosaic': {
      const a = scene.time < 5.5;
      const width = a && frame < 170 ? 570 : 825;
      rect(g, 640 - width / 2, 261, width, 172, white, 28);
      title(g, line, 640, 344 + up, a ? 120 : 73, width - 34, black);
      break;
    }
    case 'zoom': {
      clear();
      g.save();
      g.translate(640, 360);
      const z = 1 + 1.05 * (1 - enter) - 0.09 * p;
      g.scale(z, z);
      title(g, line, 0, 0, 280, 1120, gradient(g, -250, -140, 210, 112, palette), 850);
      g.restore();
      break;
    }
    case 'globe': {
      if (line) {
        g.save();
        g.translate(0, up);
        g.shadowBlur = 22;
        g.shadowColor = '#27203422';
        const chunk = line.split(/\s+/);
        const top = chunk.slice(0, Math.ceil(chunk.length / 2)).join(' '),
          bottom = chunk.slice(Math.ceil(chunk.length / 2)).join(' ');
        const scale = 1 + 0.055 * Math.sin(p * Math.PI);
        g.translate(640, 360);
        g.scale(scale, scale);
        rect(g, -195, -107, 390, 214, '#fffffffa', 64);
        g.shadowBlur = 0;
        title(g, top, 0, bottom ? -44 : 0, 56, 347, black, 850);
        title(g, bottom, 0, 46, 56, 347, black, 850);
        g.restore();
      }
      break;
    }
    case 'meet':
    case 'mark':
    case 'end': {
      clear();
      const end = scene.kind === 'end',
        meet = scene.kind === 'meet';
      const y = 360 + up - (end && withLogo ? 22 : 0);
      if (withLogo && !meet) badge(g, logo, 640, y - 119, (end ? 118 : 91) * (0.8 + enter * 0.2));
      title(
        g,
        line,
        640,
        y + (withLogo && !meet ? 33 : 0),
        meet ? 145 : end ? 76 : 100,
        1060,
        meet ? ink(g, t) : black,
        850,
      );
      if (end && line) {
        const span = Math.min(420, 55 + Array.from(line).length * 11) * smooth(p * 2);
        rect(g, 640 - span / 2, y + 113, span, 7, ink(g, t), 4);
      }
      break;
    }
    case 'field': {
      wash(g, t, 1.7);
      const width = 1120 - 170 * enter;
      rect(g, 640 - width / 2, 226, width, 268, '#ffffff34', 140);
      g.save();
      g.beginPath();
      const wipe = easeOut(p * 1.4);
      g.rect(1070 - 880 * wipe, 229, 890 * wipe, 265);
      g.clip();
      title(g, line, 640, 360, 104, width - 134, white, 650);
      g.restore();
      rect(g, 1060 - 859 * wipe, 280, 7, 155, white, 3);
      break;
    }
    case 'type': {
      // The lettering sits inside the travelling search field.
      rect(g, 412, 318, 384, 85, gradient(g, 410, 0, 800, 0, ['#fa6978', '#f5416d', '#ef5795']), 42);
      title(g, line, 603, 360, 42, 329, white, 750);
      break;
    }
    case 'fly': {
      const x = 640 - 90 * smooth(p);
      {
        rect(g, x - 242, 312 + 31 * smooth(p), 414, 96, '#fffffffa', 54);
        title(g, line, x - 35, 360 + 31 * smooth(p), 36, 365, black);
      }
      break;
    }
    case 'menu': {
      rect(g, 0, 0, 587, 720, white);
      const first = scenes.findIndex((s) => s.kind === 'menu');
      const current = i - first;
      const cy = 178 + current * 128 - (current ? 128 * (1 - enter) : 0);
      rect(g, 524, cy - 13, 26, 26, gradient(g, 505, cy - 20, 549, cy + 15, palette), 14);
      for (let n = 0; n < 4; n++) {
        const scale = clamp(1 - Math.abs(178 + n * 128 - cy) / 128);
        const value = n === current ? line : scenes[first + n].line.trim();
        g.save();
        g.globalAlpha *= 0.23 + 0.77 * scale;
        title(g, value, 272 - 18 * scale, 178 + 128 * n, 54 + 10 * scale, 467, black, 520 + 270 * scale);
        g.restore();
      }
      break;
    }
    case 'switch': {
      if (frame <= 677) clear();
      if (frame > 677) {
        rect(g, 282, 260, 712, 193, white, 40);
      }
      const on = smooth((age - 0.5) / 0.34),
        slide = easeOut((age - 0.5) / 0.41);
      g.save();
      g.translate(640 - 329 * slide, 360);
      const k = 1.6 - 0.6 * slide;
      g.scale(k, k);
      rect(g, -94, -53, 188, 106, on > 0.5 ? '#8aee9a' : '#e3e2e7', 53);
      rect(g, -85 + 82 * on, -44, 88, 88, white, 44);
      g.restore();
      g.globalAlpha *= slide;
      title(g, line, 758, 361, 56, 608, black);
      break;
    }
    case 'day':
    case 'night': {
      const y = 360;
      const w = 410 - (frame - 710) * 1.2;
      rect(g, 633 - w / 2, y - 62, w, 123, '#f3f1f6');
      title(g, line, 633, y + up * 0.25, 54, w - 32, black);
      break;
    }
    case 'list': {
      clear();
      const start = scenes.findIndex((s) => s.kind === 'list');
      const base = i - start;
      for (let n = -2; n <= 2; n++) {
        const index = i + n;
        if (!scenes[index]) continue;
        const y = 360 + n * 158 + (base ? 158 * (1 - enter) : up);
        const strength = clamp(1 - Math.abs(y - 360) / 155);
        g.save();
        g.globalAlpha *= 0.15 + 0.85 * strength;
        title(g, index === i ? line : scenes[index].line.trim(), 640, y, 68 + strength * 23, 811, black, 650);
        g.restore();
      }
      rect(g, 991, 345, 30, 30, gradient(g, 982, 340, 1020, 375, palette), 15);
      break;
    }
    case 'grid': {
      if (line) photoLabel(g, line, 622 + up);
      break;
    }
    case 'generate': {
      // Keep the source's alternating thumbnails and replace the type beside them.
      rect(g, 195, 242, 633, 232, white);
      title(g, line, 524, 358 + up * 0.46, 68, 550, black);
      break;
    }
    case 'gallery':
      break;
    case 'desk': {
      if (line) photoLabel(g, line, 579 + up);
      break;
    }
    case 'lockup': {
      clear();
      const words = line.split(/\s+/);
      const visible = Math.min(words.length, Math.ceil((age + 0.035) * Math.max(3, words.length)));
      title(
        g,
        words.slice(0, visible).join(' '),
        640,
        360 + up,
        92,
        1100,
        age < 0.39 ? ink(g, t) : black,
        840,
      );
      break;
    }
    case 'chart': {
      clear();
      for (let n = 0; n < 10; n++) {
        const top = 720 - (n * 57 + 115) * easeOut(age * 2.8 - n * 0.1);
        rect(
          g,
          n * 133 - 8,
          top,
          142,
          800,
          gradient(g, n * 133, top, n * 133 + 35, 785, ['#8267ff', '#fa319e', '#fa843d']),
          27,
        );
      }
      title(g, line, 640, 320 + up, 163, 1100, black, 900);
      break;
    }
  }
}

// A generic reference keeps all frames. Pick quiet bands across the shot and
// use the source motion vector and contrast to place and animate the typography.
function floating(g, line, scene, age, p, variant) {
  if (!line) return;
  const w = g.canvas.width,
    h = g.canvas.height;
  const { layout = {}, position = 'auto' } = scene;
  const slot = position === 'auto' ? (layout.slot ?? 2) : ['top', 'middle', 'bottom'].indexOf(position);
  const y = h * [0.19, 0.5, 0.81][slot];
  const unit = Math.min(w, h * 1.35);
  const enter = easeOut(age / 0.32);
  const alpha = 0.06 + 0.94 * enter;
  const light = layout.light;
  const ink = light ? '#131525' : white;
  const cloud = light ? '#ffffffed' : '#070a14dc';
  const color = layout.color || '#20d8b5';
  const direction = layout.dx > 0 ? 1 : -1;
  const effect = scene.effect && scene.effect !== 'auto' ? scene.effect : variant;
  const size = unit * (line.length > 26 ? 0.059 : 0.079);
  const width = w * 0.86;
  g.save();
  g.globalAlpha *= alpha;
  const wash = gradient(g, 0, y - size * 2.45, 0, y + size * 2.45, [
    cloud.slice(0, 7) + '00',
    cloud,
    cloud,
    cloud.slice(0, 7) + '00',
  ]);
  rect(g, 0, y - size * 2.45, w, size * 4.9, wash);
  g.translate(w * 0.5, y);
  if (effect === 'push') {
    const z = 0.72 + 0.27 * enter + 0.045 * p;
    g.scale(z, z);
  } else if (effect === 'slide') g.translate(direction * w * 0.19 * (1 - enter), 0);
  else if (effect === 'wipe') {
    g.beginPath();
    g.rect(w * 0.5 - w * enter, -size * 2, w * enter, size * 4);
    g.clip();
  } else if (effect === 'type') {
    const words = line.split(/\s+/);
    line = words.slice(0, Math.max(1, Math.ceil(words.length * easeOut(p)))).join(' ');
  } else g.translate(0, size * 0.7 * (1 - enter));
  title(g, line, 0, 0, size, width, ink, 820, 2);
  if (effect === 'slide' || effect === 'push')
    rect(g, -unit * 0.13, size * 1.49, unit * 0.26 * enter, unit * 0.008, color, 4);
  g.restore();
}
export async function montage(plan, logo, withLogo) {
  await Promise.all([
    logo.decode(),
    document.fonts.load('800 80px Kufi', 'تجربة'),
    document.fonts.load('800 80px Inter', 'W'),
  ]);
  const { scenes, anchors } = plan;
  const pages = scenes.map((s) => {
    const groups = [],
      words = s.line.trim().split(/\s+/);
    for (let j = 0; j < words.length; j += 8) groups.push(words.slice(j, j + 8).join(' '));
    return groups;
  });
  return (g, t, cuts) => {
    const i = sceneIndex(cuts, t),
      scene = scenes[i];
    const p = clamp((t - cuts[i]) / (cuts[i + 1] - cuts[i]));
    const group = Math.min(pages[i].length - 1, Math.floor(p * pages[i].length));
    const line = pages[i][group] || '';
    const source = sourceTime(cuts, anchors, t);
    const age = (p - group / pages[i].length) * (anchors[i + 1] - anchors[i]);
    const custom = (scene.position && scene.position !== 'auto') || (scene.effect && scene.effect !== 'auto');
    if (scene.kind) {
      g.save();
      g.scale(g.canvas.width / 1280, g.canvas.height / 720);
      launch(g, scene, scenes, i, source, age, p, logo, withLogo, custom ? '' : line);
      g.restore();
    }
    if (!scene.kind || custom) {
      floating(g, line, scene, age, p, ['push', 'wipe', 'slide', 'type', 'lift'][i % 5]);
      if (withLogo && !scene.kind) {
        const s = Math.min(g.canvas.width, g.canvas.height) * 0.084;
        badge(g, logo, g.canvas.width - s, s, s);
      }
    }
  };
}
