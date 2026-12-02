# Backend

Express + TypeScript + Prisma API for the geospatial intelligence MVP.

## Environment

```bash
copy .env.example .env
```

Required only for persistent storage:

```text
DATABASE_URL=postgresql://...
```

Without `DATABASE_URL`, the API still runs with in-memory location storage and service fallbacks.

## Commands

```bash
npm run dev
npm run build
npm run test
npm run db:migrate
npm run db:migrate:dev
npm run db:push
npm run db:seed
```

## Deploy Notes

- Vercel (current): the root `vercel.json` builds this folder and serves it through `api/index.js`.
- Render (alternative): root directory `backend`, build `npm install && npm run build`,
  start `npm run start` (runs `dist/src/server.js`).
- Optional `DATABASE_URL` (for example from Neon), then `npm run db:migrate` and `npm run db:seed`.
- `FRONTEND_ORIGIN` is only needed when the dashboard is served from a different domain.
