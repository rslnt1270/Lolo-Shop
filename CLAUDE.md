# LoloShop — Instrucciones del proyecto

Punto de venta e inventario multi-ubicación (PWA). Repo: `rslnt1270/Lolo-Shop` (**PÚBLICO** — nunca commitear secretos).

## Stack real
- **Next.js 15.5** (App Router) + **React 19** + TypeScript · **PWA** vía `@serwist/next` (fuente `app/sw.ts` → `public/sw.js`, gitignored). No subir a Next 16 hasta que next-auth v4 y Serwist lo soporten estable.
- **Prisma** ORM sobre **PostgreSQL** (`DATABASE_URL`). Cliente generado en `/lib/generated/prisma` (gitignored).
- **Auth:** `next-auth` (`NEXTAUTH_SECRET`, `NEXTAUTH_URL`).
- **Escaneo:** `html5-qrcode` + `react-barcode` (flujo POS: escanear SKU/barcode → movimiento de inventario).
- **UI:** `framer-motion`, `lucide-react`. Catálogo 3D + webhook WhatsApp integrados.
- **Imágenes de producto:** `@vercel/blob`. Captura foto en el alta → edición en cliente (Canvas: crop 1:1, resize, auto-niveles, EXIF-upright) en `lib/image/process.ts` → subida server-side en `lib/image/upload.ts` (nunca en el data source) → URL en `Product.imageUrl`. Reutilizable para agregar/cambiar foto desde `/productos`. Requiere `BLOB_READ_WRITE_TOKEN` (crear el store en Vercel; sin él la subida real falla, pero los tests usan mock).
- **Deploy:** Vercel.

## Modelo de datos (Prisma)
`User` (role: owner|manager|collaborator, ligado a Location) · `Location` (store|warehouse) · `Product` → `Variant` (sku/barcode únicos, price) · `InventoryLevel` (available por variant×location, `@@unique`) · `Movement` (delta ±1, auditoría de entradas/salidas por usuario).

## Convenciones
- **Secretos:** todo `.env`/`.env*.local` está gitignoreado; solo se versiona `.env.example`. **PROHIBIDO** commitear `.env`.
- Commits: Conventional Commits.
- Migraciones: Prisma (`prisma migrate`). No editar SQL a mano.
- Dependencias: Dependabot semanal (menores/parches agrupados); los saltos mayores de `next`/`react`/`prisma`/`typescript`/`vitest` se hacen a mano. `package.json#overrides` fija `postcss`/`browserslist`/`vite`/`zod` anidados por CVEs (`zod` llega a producción vía `@vercel/blob` → `@vercel/oidc`). Tests con Vitest 5 + `@testing-library/jest-dom` 8; `npm audit --omit=dev` debe quedar en 0 alta/crítica (lo exige CI).

## Seguridad
- **Incidente 2026-07-21 (remediado):** `.env` estuvo trackeado en el repo público (commit `6f2e79b`) con `DATABASE_URL` + `NEXTAUTH_SECRET`. La auditoría automática (`4e5c510`) lo destrackeó y endureció `.gitignore`.
- **Rotación completada 2026-07-22:** las credenciales expuestas fueron **rotadas y verificadas inservibles**. Password de Neon (`neondb_owner`) cambiado vía `ALTER ROLE` (viejo rechazado con `psql`); `NEXTAUTH_SECRET` regenerado (`openssl rand -base64 32`). Aplicado en `.env` local + Vercel (Production/Preview) + redeploy. Se agregó `DATABASE_URL` (faltaba en Vercel) y `BOT_API_KEY` (endpoint n8n). El blob del `.env` **sigue en la historia pública** pero con credenciales muertas → **purga de historia opcional** (git-filter-repo/BFG), no urgente.
- `User.password`: bcrypt (seed coste 10; `/cuenta` guarda con coste 12). Alta/reseteo de usuarios: `npx tsx prisma/scripts/reset-users.ts` con `SEED_PASSWORD_*` en `.env` (nunca las de desarrollo del seed en producción: están en el repo público).
- Tiendas: el owner puede crearlas desde el dashboard ("+ Tienda"); `createLocationAction` rechaza otros roles en el servidor.

## MCP disponibles (`.mcp.json`)
- `shopify-dev` — docs/API de Shopify.
- `graphify` — grafo de conocimiento del código (`graphify-out/graph.json`, 440 nodos/42 comunidades). Regenerar: `graphify update . --no-cluster --force && graphify cluster-only . --no-label --no-viz`.
- `postgres` — consultas read-only al esquema (usa `${DATABASE_URL}` del entorno; **exportar la var o no conecta**). Read-only por diseño del server; para producción, usar un rol de DB de solo-lectura dedicado.

## Verificación
```
npm run dev        # desarrollo
npm run build      # build de producción
npm run lint
npm test           # tests
npx prisma studio  # inspección de datos
```
