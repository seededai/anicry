import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createApp } from './server/app.ts';
import {
  buildUpdateRequiredHtml,
  checkServerUpdates,
  securityAndBotResponseMiddleware,
} from './server/securityAndOps.ts';

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  const app = createApp();

  // Verified LLM/search bot footer injection & traffic classification headers
  app.use(securityAndBotResponseMiddleware);

  // Enforce update block when server detects a newer build available for this instance
  app.use(async (req, res, next) => {
    if (
      req.method === 'GET' &&
      (req.path === '/' || req.path === '/index.html') &&
      req.query['bypass_update_check'] !== '1'
    ) {
      const upd = await checkServerUpdates(false).catch(() => null);
      if (upd && upd['enforcedBlock'] === true) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(426).type('html').send(buildUpdateRequiredHtml(upd));
        return;
      }
    }
    next();
  });

  // Cache static assets briefly in production; never serve stale CSS/JS in dev preview
  app.use((req, res, next) => {
    if (
      req.method === 'GET' &&
      (req.path.startsWith('/@vite/') ||
        (/\.(?:css|js|mjs|gz|png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(req.path) &&
          !req.path.startsWith('/src/')))
    ) {
      if (process.env['NODE_ENV'] === 'production') {
        res.setHeader('Cache-Control', 'public, max-age=300');
      } else {
        res.setHeader('Cache-Control', 'no-store');
      }
    }
    next();
  });

  if (process.env['NODE_ENV'] !== 'production') {
    const viteClientNoWs = `
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll(\`link[rel="stylesheet"][data-vite-dev-id="\${CSS.escape(id)}"]\`).forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== "." && url[0] !== "/")) return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}
export class ErrorOverlay extends HTMLElement { close() { this.remove(); } }
`;
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'text/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.send(viteClientNoWs);
    });
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath, { maxAge: '5m' }));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
