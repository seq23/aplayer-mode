// Serves the web export as production does: the file, else <route>/index.html or <route>.html, else index.html.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = process.argv[2];
const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };
const isFile = async (path) => (await stat(path).catch(() => undefined))?.isFile() === true;

createServer(async (request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname));
  let file = join(root, path);
  if (!(await isFile(file))) {
    const named = [join(file, 'index.html'), `${file}.html`];
    file = (await isFile(named[0])) ? named[0] : (await isFile(named[1])) ? named[1] : join(root, 'index.html');
  }
  response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  response.end(await readFile(file));
}).listen(8788, '127.0.0.1');
