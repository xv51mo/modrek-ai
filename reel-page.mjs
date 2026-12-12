import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const types = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

// Keep the chat app's CSP unchanged. The separate editor talks directly to Google.
export async function serveReelPage(path, res) {
  if (path === '/reels') {
    const page = await readFile(new URL('./modrek.html', import.meta.url), 'utf8');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' https://generativelanguage.googleapis.com https://*.googleusercontent.com https://*.googleapis.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    );
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(
      page
        .replaceAll('href="./studio/"', 'href="/#studio"')
        .replace('href="./" aria-current', 'href="/reels" aria-current')
    );
    return true;
  }
  if (!/^\/reel\/(?:assets\/)?[\w-]+\.(?:js|css|svg|png|jpg|woff2)$/.test(path)) return false;
  try {
    const file = await readFile(new URL('.' + path, import.meta.url));
    res.writeHead(200, { 'Content-Type': types[extname(path)] });
    res.end(file);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}
