const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.wav': 'audio/wav', '.glb': 'model/gltf-binary', '.png': 'image/png', '.blend': 'application/octet-stream' };
types['.mp4'] = 'video/mp4';
types['.webm'] = 'video/webm';
types['.jpg'] = 'image/jpeg';
types['.wasm'] = 'application/wasm';
types['.mjs'] = 'text/javascript';
http.createServer((request, response) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
  catch { response.writeHead(400).end(); return; }
  if (pathname === '/') {
    response.writeHead(302, { Location: '/preview/explore.html' }).end();
    return;
  }
  const target = path.resolve(root, '.' + pathname, pathname.endsWith('/') ? 'index.html' : '');
  const relative = path.relative(root, target);
  if (relative.startsWith('..') || path.isAbsolute(relative) || !['preview', 'output'].includes(relative.split(path.sep)[0])) {
    response.writeHead(403).end(); return;
  }
  fs.stat(target, (error, stats) => {
    if (error || !stats.isFile()) { response.writeHead(404).end(); return; }
    const headers = { 'Content-Type': types[path.extname(target)] || 'application/octet-stream', 'Accept-Ranges': 'bytes' };
    let start = 0, end = stats.size - 1;
    if (request.headers.range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range);
      start = match ? Number(match[1]) : -1;
      end = match?.[2] ? Math.min(Number(match[2]), end) : end;
      if (start < 0 || start > end) { response.writeHead(416, { 'Content-Range': `bytes */${stats.size}` }).end(); return; }
      headers['Content-Range'] = `bytes ${start}-${end}/${stats.size}`;
    }
    headers['Content-Length'] = Math.max(0, end - start + 1);
    response.writeHead(request.headers.range ? 206 : 200, headers);
    if (request.method === 'HEAD' || !stats.size) { response.end(); return; }
    const stream = fs.createReadStream(target, { start, end });
    stream.on('error', () => response.destroy());
    stream.pipe(response);
  });
}).listen(Number(process.env.ASTER_PORT || 8873), '127.0.0.1', function () {
  console.log(`Aster http://127.0.0.1:${this.address().port}/preview/explore.html`);
});
