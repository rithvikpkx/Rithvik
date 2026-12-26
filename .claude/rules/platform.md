---
paths:
  - "next.config.ts"
  - "vercel.json"
  - "scripts/vercel-ignore*"
  - "app/*v7*/layout.tsx"
---

# Hosting, domain, security headers

- Deployed on **Vercel**: `dev` → preview, `main` → production. **The apex `rithvik.ai` is the serving host and `www` 307s to it** — a Vercel domain setting, not code. `siteUrl` in `app/(v7)/layout.tsx` (→ `metadataBase` + `alternates.canonical`) must keep pointing at the apex to match. It was the other way round once, and Google ended up caching the favicon under `www` while indexing the apex, which is why search results showed a blank globe. Don't "fix" `siteUrl` to `www`.

- **Security headers** (`next.config.ts` `headers()`): static CSP + nosniff/Referrer-Policy/X-Frame-Options/Permissions-Policy/HSTS. `script-src` keeps `'unsafe-inline'` on purpose: per-request nonces would force every page dynamic and kill ISR, and Next's inline hydration scripts have no stable hash. Previews also allow `vercel.live`. `script-src` also has `'wasm-unsafe-eval'` (wasm compile only, no JS eval) for Corsa's meshopt decoder. A new third-party host (fonts, images, embeds) needs a CSP entry or it is blocked. No `'unsafe-eval'`: Excalidraw's SVG-export font subsetting (wasm + `Function()`) is refused, logs one CSP report, and falls back to embedding the whole font, which is the intended trade.
