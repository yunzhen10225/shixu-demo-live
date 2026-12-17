import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, resolve, sep } from 'node:path';
import scoreHandler from '../api/demo/score.js';
import runStageHandler from '../api/demo/run-stage.js';
import apiStatusHandler from '../api/demo/api-status.js';
import generateFrameHandler from '../api/demo/generate-frame.js';
import fetchSocialMetricsHandler from '../api/demo/fetch-social-metrics.js';
import generateVideoHandler from '../api/demo/generate-video.js';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const PUBLIC_DIR = resolve(join(ROOT, 'public'));
const API_ROUTES = {
  '/api/demo/score': scoreHandler,
  '/api/demo/run-stage': runStageHandler,
  '/api/demo/api-status': apiStatusHandler,
  '/api/demo/generate-frame': generateFrameHandler,
  '/api/demo/fetch-social-metrics': fetchSocialMetricsHandler,
  '/api/demo/generate-video': generateVideoHandler
};
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8'
};

const port = Number(process.env.PORT || 4173);
createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const handler = API_ROUTES[url.pathname];
  if (handler) {
    let raw = '';
    if (!['GET', 'HEAD'].includes((req.method || 'GET').toUpperCase())) {
      for await (const chunk of req) raw += chunk;
    }
    req.body = raw;
    req.query = Object.fromEntries(url.searchParams.entries());
    res.status = code => { res.statusCode = code; return res; };
    res.json = obj => {
      if (!res.headersSent) res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(obj));
      return res;
    };
    try {
      return await handler(req, res);
    } catch (err) {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: err?.message || 'Internal Server Error' }));
      }
      return;
    }
  }
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }
  const rel = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const file = resolve(PUBLIC_DIR, rel);
  if ((file === PUBLIC_DIR || file.startsWith(PUBLIC_DIR + sep)) && existsSync(file) && statSync(file).isFile()) {
    res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream' });
    return res.end(readFileSync(file));
  }
  res.writeHead(404);
  res.end('Not Found');
}).listen(port, '127.0.0.1', () => {
  console.log(`Shixu Demo preview running at http://127.0.0.1:${port}`);
});
