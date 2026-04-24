const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || '.');
const port = Number(process.env.PORT) || 3000;

function safeResolve(rel) {
  const full = path.resolve(root, rel || '.');
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

const page = `<!doctype html>
<html><head><meta charset="utf-8"><title>Markdown Viewer</title>
<script src="https://cdn.jsdelivr.net/npm/marked/marked.min.js"></script>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, system-ui, sans-serif; height: 100vh; overflow: hidden; }
  #toggle { position: fixed; top: 12px; left: 12px; z-index: 10; background: white; border: 1px solid #ccc; border-radius: 4px; width: 32px; height: 32px; cursor: pointer; font-size: 16px; padding: 0; }
  #toggle:hover { background: #f0f0f0; }
  aside { position: fixed; top: 0; left: 0; width: 280px; height: 100vh; border-right: 1px solid #ddd; overflow-y: auto; background: #fafafa; transform: translateX(-100%); transition: transform 0.2s ease; z-index: 5; padding-top: 56px; }
  aside.open { transform: translateX(0); box-shadow: 2px 0 8px rgba(0,0,0,0.1); }
  aside h2 { font-size: 12px; text-transform: uppercase; color: #888; padding: 8px 16px; margin: 0; word-break: break-all; }
  aside a { display: block; padding: 6px 16px; color: #333; text-decoration: none; font-size: 14px; cursor: pointer; }
  aside a:hover { background: #eee; }
  aside a.active { background: #0066cc; color: white; }
  aside a.dir::before { content: "📁 "; }
  aside a.up::before { content: "↩ "; }
  main { height: 100vh; overflow-y: auto; padding: 56px 40px 40px; max-width: 900px; margin: 0 auto; line-height: 1.6; }
  main pre { background: #f4f4f4; padding: 12px; border-radius: 4px; overflow-x: auto; }
  main code { background: #f4f4f4; padding: 2px 4px; border-radius: 3px; }
  main pre code { background: none; padding: 0; }
  main img { max-width: 100%; }
  #refresh { position: fixed; top: 12px; right: 12px; z-index: 10; background: white; border: 1px solid #ccc; border-radius: 4px; height: 32px; padding: 0 12px; cursor: pointer; font-size: 13px; display: none; align-items: center; gap: 6px; }
  #refresh:hover { background: #f0f0f0; }
  #refresh.live { color: #0a0; border-color: #0a0; }
</style>
</head><body>
<button id="toggle" title="Toggle sidebar">☰</button>
<button id="refresh" title="Refresh">⟳ <span id="refreshLabel">Refresh</span></button>
<aside id="sidebar"><h2 id="cwd"></h2><div id="list"></div></aside>
<main id="content">Select a file</main>
<script>
let currentDir = '';
let currentFile = '';
let watcher = null;

function parseHash() {
  const h = location.hash.slice(1);
  if (!h) return { dir: '', file: '' };
  const parts = h.split('|');
  return { dir: decodeURIComponent(parts[0] || ''), file: decodeURIComponent(parts[1] || '') };
}
function setHash(dir, file) {
  location.hash = encodeURIComponent(dir) + (file ? '|' + encodeURIComponent(file) : '');
}

async function loadDir(dir) {
  const data = await (await fetch('/list?dir=' + encodeURIComponent(dir))).json();
  currentDir = dir;
  document.getElementById('cwd').textContent = '/' + dir;
  const list = document.getElementById('list');
  const items = [];
  if (dir) items.push('<a class="up" data-dir="' + escapeAttr(parentOf(dir)) + '">..</a>');
  for (const d of data.dirs) items.push('<a class="dir" data-dir="' + escapeAttr(join(dir, d)) + '">' + escapeHtml(d) + '</a>');
  for (const f of data.files) items.push('<a data-file="' + escapeAttr(f) + '">' + escapeHtml(f) + '</a>');
  list.innerHTML = items.join('');
  list.querySelectorAll('a').forEach(a => {
    a.addEventListener('click', e => {
      e.preventDefault();
      if (a.dataset.dir !== undefined) setHash(a.dataset.dir, '');
      else { setHash(currentDir, a.dataset.file); document.getElementById('sidebar').classList.remove('open'); }
    });
  });
  highlight();
}

async function loadFile(file) {
  const refresh = document.getElementById('refresh');
  if (!file) {
    document.getElementById('content').innerHTML = 'Select a file';
    refresh.style.display = 'none';
    closeWatcher();
    return;
  }
  const md = await (await fetch('/file?dir=' + encodeURIComponent(currentDir) + '&name=' + encodeURIComponent(file) + '&t=' + Date.now())).text();
  document.getElementById('content').innerHTML = marked.parse(md);
  refresh.style.display = 'inline-flex';
  openWatcher(currentDir, file);
}

function openWatcher(dir, file) {
  closeWatcher();
  watcher = new EventSource('/watch?dir=' + encodeURIComponent(dir) + '&name=' + encodeURIComponent(file));
  const label = document.getElementById('refreshLabel');
  const btn = document.getElementById('refresh');
  watcher.onopen = () => { btn.classList.add('live'); label.textContent = 'Live'; };
  watcher.onerror = () => { btn.classList.remove('live'); label.textContent = 'Refresh'; };
  watcher.onmessage = e => { if (e.data === 'changed') loadFile(currentFile); };
}
function closeWatcher() { if (watcher) { watcher.close(); watcher = null; } }

function highlight() {
  document.querySelectorAll('aside a').forEach(a => {
    a.classList.toggle('active', a.dataset.file === currentFile);
  });
}

function parentOf(p) { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); }
function join(a, b) { return a ? a + '/' + b : b; }
function escapeHtml(s) { return s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function escapeAttr(s) { return escapeHtml(s); }

async function route() {
  const { dir, file } = parseHash();
  if (dir !== currentDir || !document.getElementById('list').children.length) await loadDir(dir);
  currentFile = file;
  highlight();
  await loadFile(file);
}

document.getElementById('toggle').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('open');
});
document.getElementById('refresh').addEventListener('click', () => loadFile(currentFile));
document.addEventListener('click', e => {
  const sidebar = document.getElementById('sidebar');
  if (sidebar.classList.contains('open') && !sidebar.contains(e.target) && e.target.id !== 'toggle') {
    sidebar.classList.remove('open');
  }
});
window.addEventListener('hashchange', route);
route();
</script>
</body></html>`;

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(page);
  } else if (url.pathname === '/list') {
    const full = safeResolve(url.searchParams.get('dir') || '');
    if (!full) return res.writeHead(400).end();
    fs.readdir(full, { withFileTypes: true }, (err, entries) => {
      if (err) return res.writeHead(500).end();
      const dirs = entries.filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => e.name).sort();
      const files = entries.filter(e => e.isFile() && e.name.toLowerCase().endsWith('.md')).map(e => e.name).sort();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ dirs, files }));
    });
  } else if (url.pathname === '/file') {
    const full = safeResolve(url.searchParams.get('dir') || '');
    const name = url.searchParams.get('name') || '';
    if (!full || name.includes('/') || name.includes('\\') || name.startsWith('.')) return res.writeHead(400).end();
    fs.readFile(path.join(full, name), 'utf8', (err, data) => {
      if (err) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(data);
    });
  } else if (url.pathname === '/watch') {
    const full = safeResolve(url.searchParams.get('dir') || '');
    const name = url.searchParams.get('name') || '';
    if (!full || name.includes('/') || name.includes('\\') || name.startsWith('.')) return res.writeHead(400).end();
    const filePath = path.join(full, name);
    if (!fs.existsSync(filePath)) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });
    res.write('retry: 2000\n\n');
    let last = 0;
    let fsWatcher;
    try {
      fsWatcher = fs.watch(filePath, () => {
        const now = Date.now();
        if (now - last < 100) return;
        last = now;
        res.write('data: changed\n\n');
      });
    } catch (e) {
      res.end();
      return;
    }
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => { clearInterval(ping); if (fsWatcher) fsWatcher.close(); });
  } else {
    res.writeHead(404).end();
  }
}).listen(port, () => console.log(`Serving ${root} at http://localhost:${port}`));
