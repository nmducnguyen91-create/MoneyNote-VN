// Chép web app (thư mục gốc repo) vào android-app/www để Capacitor đóng gói vào APK.
import { cpSync, mkdirSync, rmSync, writeFileSync, readdirSync, readFileSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const www = resolve(here, '..', 'www');

const SKIP = new Set(['android-app', '.github', '.git', 'node_modules', 'README.md',
  'PROMPT-sua-FinTrack.md', 'vercel.json', 'firestore.rules']);

rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
for (const name of readdirSync(root)) {
  if (SKIP.has(name) || name.startsWith('.')) continue;
  cpSync(join(root, name), join(www, name), { recursive: true });
}

// Trong APK, file đã nằm sẵn trên máy nên không cần service worker để cache offline.
// Thay sw.js bằng bản rỗng để tránh cache cũ che mất bản cập nhật trong APK mới.
writeFileSync(join(www, 'sw.js'),
  "self.addEventListener('install',()=>self.skipWaiting());\n" +
  "self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.map(n=>caches.delete(n)))).then(()=>self.clients.claim())));\n");

// Nạp apk-shim.js (xuất file / chia sẻ qua Android) vào đầu mỗi trang HTML,
// và apk-native.js (tính năng riêng bản Android) vào cuối trang di động moneynote.html.
copyFileSync(join(here, 'apk-shim.js'), join(www, 'apk-shim.js'));
copyFileSync(join(here, 'apk-native.js'), join(www, 'apk-native.js'));
for (const name of readdirSync(www)) {
  if (!name.endsWith('.html')) continue;
  const f = join(www, name);
  const html = readFileSync(f, 'utf8');
  if (!/<head[^>]*>/i.test(html)) continue;
  let out = html.replace(/<head[^>]*>/i, m => m + '\n<script src="apk-shim.js"></script>');
  if (name === 'moneynote.html') {
    const i = out.lastIndexOf('</body>');
    out = i >= 0 ? out.slice(0, i) + '<script src="apk-native.js"></script>\n' + out.slice(i) : out + '\n<script src="apk-native.js"></script>\n';
  }
  writeFileSync(f, out);
}

console.log('Đã chép web app vào', www);
