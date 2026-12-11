// Orthographic sphere projection. Cache the visible hemisphere, rotate longitudes
// in texture space, and shade the day/night terminator independently of the spin.
const size = 900;
const TAU = 2 * Math.PI;
const clamp = (x) => Math.max(0, Math.min(1, x));
async function texture(name) {
  const img = new Image();
  img.src = new URL('./assets/earth_' + name, import.meta.url);
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 1024;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, 2048, 1024).data;
}
async function globe() {
  const [day, lights] = await Promise.all([texture('atmos_2048.jpg'), texture('lights_2048.png')]);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d'),
    frame = g.createImageData(size, size),
    rgba = frame.data;
  const count = size * size,
    map = new Int32Array(count),
    shade = new Float32Array(count);
  const edge = new Float32Array(count),
    night = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = (((i % size) + 0.5) * 2) / size - 1,
      y = ((Math.floor(i / size) + 0.5) * 2) / size - 1;
    const r = x * x + y * y;
    if (r > 1) continue;
    const z = Math.sqrt(1 - r),
      light = 0.57 * x - 0.795 * y + 0.18 * z;
    const lat = y * 0.941 + z * 0.338;
    map[i] =
      Math.floor(512 + (Math.asin(lat) * 2048) / TAU) * 2048 +
      Math.floor(1240 + (Math.atan2(x, z * 0.941 - y * 0.338) * 2048) / TAU);
    shade[i] = 0.025 + Math.pow(clamp(light + 0.085), 0.68) * 1.14;
    night[i] = clamp(-light * 6);
    edge[i] = (1 - z) ** 3 * (0.32 + clamp(light) * 0.91);
    rgba[i * 4 + 3] = 255;
  }
  let last;
  return (t) => {
    const rot = Math.floor(28 * t);
    if (rot === last) return c;
    last = rot;
    for (let i = 0; i < count; i++) {
      if (!map[i]) continue;
      const j = 4 * ((map[i] & ~2047) + ((map[i] + rot) & 2047)),
        k = i * 4;
      const w = shade[i],
        e = edge[i],
        l = lights[j] * night[i];
      rgba[k] = day[j] * w + l * 1.95 + e * 105;
      rgba[k + 1] = day[j + 1] * w * 1.12 + l * 1.14 + e * 261 + 6;
      rgba[k + 2] = day[j + 2] * w * 1.24 + l * 0.43 + e * 365 + 16;
    }
    g.putImageData(frame, 0, 0);
    return c;
  };
}

function glow(g, x, y, r, color) {
  const light = g.createRadialGradient(x, y, 0, x, y, r);
  light.addColorStop(0, color);
  light.addColorStop(1, 'transparent');
  g.fillStyle = light;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}
function stars() {
  const c = document.createElement('canvas');
  c.width = 1080;
  c.height = 1920;
  const g = c.getContext('2d');
  g.fillStyle = '#030914';
  g.fillRect(0, 0, 1080, 1920);
  glow(g, 950, 700, 1100, '#054775');
  glow(g, 70, 1070, 970, '#053342');
  let seed = 621;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2900; i++) {
    const x = rand() * 1080,
      y = rand() * 1920,
      r = rand() ** 6 * 3 + 0.6;
    g.fillStyle = 'rgba(220,240,255,' + (0.25 + rand() * 0.75) + ')';
    g.fillRect(x, y, r, r);
    if (i % 37 === 0) glow(g, x, y, 18, '#92cfff88');
  }
  return c;
}

export async function createSample() {
  const sphere = await globe(),
    sky = stars();
  return function draw(g, t) {
    const i = Math.min(2, Math.floor(t / 4)),
      p = t / 4 - i;
    g.drawImage(sky, 0, 0);
    const x = [471 - 28 * p, 648 - 185 * p, 540][i],
      y = [770 - 14 * p, 1400 - 240 * p, 713][i],
      r = [482 + 42 * p, 1000, 470 - p * 98][i];
    glow(g, x, y, r * 1.5, '#51b6ff99');
    g.save();
    g.translate(x, y);
    g.rotate(-0.12);
    g.shadowBlur = 44;
    g.shadowColor = '#488fdc';
    g.drawImage(sphere(t), -r, -r, r * 2, r * 2);
    g.restore();
    const sx = x + 0.54 * r,
      sy = y - 0.84 * r;
    g.save();
    g.globalCompositeOperation = 'lighter';
    glow(g, sx, sy, 355, '#ff9e4d55');
    glow(g, sx, sy, 145, '#ffc680c4');
    glow(g, sx, sy, 54, '#fffddd');
    glow(g, sx, sy, 32, '#ffffff');
    g.translate(sx, sy);
    g.scale(1, 0.025);
    glow(g, 0, 0, 455, '#fff9e2bb');
    g.restore();
    const fade = g.createLinearGradient(0, 870, 0, 1810);
    fade.addColorStop(0, '#04091800');
    fade.addColorStop(0.68, '#040b17ed');
    fade.addColorStop(1, '#040a14');
    g.fillStyle = fade;
    g.fillRect(0, 870, 1080, 1050);
    const lines = [
      ['ليش نسمي الأرض', 'الكوكب الأزرق؟'],
      ['المياه تغطّي حوالي', '٧١٪ من سطحها'],
      ['وهذا سرّ لونها', 'من الفضاء'],
    ][i];
    g.direction = 'rtl';
    g.textAlign = 'center';
    const shift = (1 - Math.min(1, p * 6)) ** 3 * (i ? 90 : 0);
    g.fillStyle = 'white';
    g.font = '700 100px Plex,sans-serif';
    g.fillText(lines[0], 540, 1410 + shift, 956);
    g.fillStyle = '#4df5d1';
    g.font = '700 127px Plex,sans-serif';
    g.fillText(lines[1], 540, 1570 + shift, 956);
    g.fillRect(482, 1660, 116, 7);
    if (t < 12) {
      const dark = i === 0 ? clamp(p * 16 - 15) : Math.max(clamp(p * 16 - 15), clamp(1 - p * 16));
      g.fillStyle = 'rgba(0,5,12,' + dark + ')';
      g.fillRect(0, 0, 1080, 1920);
    }
  };
}
