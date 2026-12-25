// Serves ./demo locally. `/long?words=20000` builds a large page for performance checks.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = new URL('../demo/', import.meta.url).pathname;
const port = Number(process.env.PORT ?? 4173);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css' };
const vocabulary = 'the service sends a request and waits for the replica to answer before it writes data into storage while another worker reads from memory and logs each step of the process with care'.split(' ');

function longPage(words) {
  let n = 0;
  const paragraphs = [];
  while (n < words) {
    const list = Array.from({ length: 100 }, (_, i) => (i % 50 === 20 ? 'jitter' : i % 40 === 5 ? 'backoff' : vocabulary[(n + i * 7) % vocabulary.length]));
    paragraphs.push(`<p id="p${paragraphs.length}">Paragraph ${paragraphs.length}: ${list.join(' ')}.</p>`);
    n += 100;
  }
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Long page</title><link rel="stylesheet" href="/style.css"><body><article><h1>Long page</h1>${paragraphs.join('\n')}</article></body></html>`;
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/long') {
    res.writeHead(200, { 'content-type': types['.html'] }).end(longPage(Number(url.searchParams.get('words') ?? 20000)));
    return;
  }
  const path = url.pathname === '/' ? 'index.html' : url.pathname.startsWith('/spa/') ? 'spa.html' : normalize(url.pathname).replace(/^([/\\]|\.\.)+/, '');
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`Demo: http://localhost:${port}/`));
