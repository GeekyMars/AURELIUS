import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// The demo does not talk to third-party APIs. Add this to production HTML,
// not Vite's development server, whose hot-reload uses a local websocket.
const contentPolicy = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "connect-src 'self'", "worker-src 'self' blob:",
  "font-src 'self' data:", "object-src 'none'", "base-uri 'self'", "form-action 'none'",
].join('; ');
const publicCsp: Plugin = { name:'public-csp', apply:'build', transformIndexHtml: {
  order:'post', handler:() => [{tag:'meta',attrs:{'http-equiv':'Content-Security-Policy',content:contentPolicy},injectTo:'head-prepend'}],
} };
// Relative bundled URLs work in /AURELIUS/ and under a local static host.
export default defineConfig({ base: './', plugins:[react(),publicCsp], build:{ target:'es2022' } });
