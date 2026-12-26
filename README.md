# Campusline
A standalone admissions call CRM. Next.js App Router and a PostgreSQL-backed Node worker share the Prisma schema and server-side authorization code. The default setup is an isolated synthetic demonstration. The MyOperator account adapter and a live insights provider are pending. Do not load student data into demo mode.

## Run locally
Use Node 24, npm, PostgreSQL 17 and an empty database. Run commands from the portal directory. For Docker instructions see [Deployment](docs/deployment.md).

1. Copy .env.example to .env. Set DATABASE_URL to an empty PostgreSQL database URL, APP_URL to http://localhost:3210 and DEMO_MODE to true. Use the exact origin without a trailing slash. Leave live credentials blank.
2. Install with `npm ci`. Run `npx prisma generate`, then `npx prisma migrate deploy`.
3. Initialize once with `npm run seed`. This requires an empty institution table. It never resets an existing database.
4. Start `npm run worker` in one terminal. Start `npm run dev` in another. For the optimized version run `npm run build` and `npm start -- -H 127.0.0.1` instead of dev.
5. Open [Campusline](http://localhost:3210/login). Demo accounts use the password `Campus-demo-2026`. Try admin@demo.test, owner@demo.test, manager@demo.test, counsellor@demo.test or staff@demo.test. These identities exist only in synthetic databases.

## Explore
Open Call History, select available recordings and queue a ZIP from the selection bar. Find progress under Exports. Open a caller to listen to the shared example audio, generate a transcript version or link an existing lead. Schedule a follow-up from either a call or a lead. Managers can filter reports by date and employee. Administrators can check recent jobs and run mock sync. Transcription policy is managed through the administrator API. Ctrl or Cmd + K opens search.

## Project guide
- [Architecture](docs/architecture.md) and [implementation plan](docs/implementation-plan.md)
- [Delivery report](docs/report.md) and [test procedure](docs/testing.md)
- [Provider assumptions](docs/integration-assumptions.md), [MyOperator](docs/myoperator-setup.md) and [Sarvam](docs/sarvam-setup.md)
- [Security review](docs/security.md) and [deployment runbook](docs/deployment.md)
