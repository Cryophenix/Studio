import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const page = readFileSync(new URL('./index.html', import.meta.url));

createServer((req, res) => {
  if (req.url === '/now') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ now: new Date().toISOString(), pid: process.pid }));
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
}).listen(Number(process.env.PORT), process.env.HOST ?? '127.0.0.1');
