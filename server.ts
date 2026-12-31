import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import 'dotenv/config';
import { createServer as createViteServer } from 'vite';
import { ensureStorageDirs, readDb } from './server/db.ts';
import { createApiRouter } from './server/routes.ts';
import { mountAuthProviders } from './server/authProviders.ts';
import { isAllowedOrigin } from './server/oauthHelpers.ts';
import { attachWebSocketServer } from './server/ws.ts';

async function bootstrap() {
  ensureStorageDirs();
  readDb();

  const app = express();
  const port = Number(process.env.PORT || 3000);

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Hardened HTTP security headers (iframe-compatible for preview hosting)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader(
      'Content-Security-Policy',
      "object-src 'none'; base-uri 'self';"
    );
    next();
  });

  // Restrict CORS to APP_URL origin only (no wildcard or arbitrary origin reflection)
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (isAllowedOrigin(origin)) return callback(null, origin);
        return callback(null, false);
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

  // Mount Google OAuth, Apple Sign-In, and Mobile OTP auth routes (includes /auth/callback/*)
  mountAuthProviders(app);

  // Mount REST API
  app.use('/api', createApiRouter());

  // Error fallback for API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  const server = http.createServer(app);
  attachWebSocketServer(server);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`M&U server running on http://0.0.0.0:${port}`);
  });
}

bootstrap().catch((err) => {
  console.error('M&U server failed to start:', err);
  process.exit(1);
});
