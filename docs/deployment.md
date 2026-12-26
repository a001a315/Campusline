# Deployment runbook

## Development with Docker Compose
Copy .env.example to .env. Supply a unique randomly generated hexadecimal POSTGRES_PASSWORD. Leave DEMO_MODE=true and APP_URL=http://localhost:3210. The compose file sets DATABASE_URL for the internal database service. The database has no published port. The web port binds only to loopback.

```sh
docker compose up --build -d
docker compose ps
docker compose run --rm app npm run seed
docker compose logs -f worker
```

The migrate service must complete successfully before the other services start. Run seed once. Open http://localhost:3210. Use docker compose stop to retain the volumes. Starting without the worker leaves exports, callbacks and transcripts waiting in PostgreSQL.

## Environment
- DATABASE_URL is the Prisma PostgreSQL connection string. Use separate, minimally privileged runtime and migration credentials in production.
- APP_URL is the browser origin and CSRF boundary. Set an exact HTTPS origin in live mode. DEMO_MODE must explicitly be true or false. Both services must agree.
- JOB_CONCURRENCY is per process, between 1 and 10, default 3. Size the Prisma pool and total worker concurrency to the available database connections and API quota.
- POSTGRES_PASSWORD configures the local Compose service. ADMIN_EMAIL, ADMIN_PASSWORD (at least 16 characters) and INSTITUTION_NAME are for one-time live initialization.
- SARVAM_API_KEY enables live transcription when approved recordings are available. Optional S3_BUCKET, S3_ENDPOINT, AWS_REGION, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY configure the AWS SDK. Prefer short-lived identity credentials, private buckets, encryption and an HTTPS endpoint. Storage keys are derived internally. An ingestion adapter must call retain and persist the returned key for S3 mode. No recording is archived by default.
- TEST_BROWSER optionally selects a local Chromium executable for Playwright.

## Live deployment gates
1. Complete provider contracts and sandbox acceptance. Confirm data processing authorizations, security review and functioning backups. Provision an isolated empty live database and private storage. Never reuse the demo cluster, password, image configuration or artifacts.
2. Build a pinned image and scan it and the dependency lockfile. Deploy migrations with `npx prisma migrate deploy` using a controlled job. Set DEMO_MODE=false, APP_URL to the HTTPS origin and the three bootstrap values through secret injection. Run `npm run seed -- --bootstrap` once. It creates only the organization, department, grants and initial super administrator. Remove bootstrap values and rotate this password using a second authorized super administrator. Store runtime credentials in the secret manager.
3. Run the app and worker as non-root with the same private artifact volume, accessible only to these services. Use a dedicated database role, encrypted disks, TLS upstream and least privilege. Replace the development Compose database and static passwords before production. Restrict provider egress and configure proxy limits. Include deploy/nginx.conf in the HTTPS server and configure certificates, trusted forwarding, HTTP redirect and rate limits. Disable query string logging in all upstream systems.
4. Verify /api/health, /api/health/database, /api/health/worker and /api/health/integrations. Check the configuration field, not only the HTTP response. Health does not test live credentials. Alert on stale heartbeats, queue age, failed attempts, slow responses, storage capacity and unexpected access denials. Check logs using request or job identifiers. Verify login, isolation, playback, exports, session revocation, reminders and a sandbox transcription before enabling automation.
5. Roll out gradually with automatic transcription off. Smoke-test every upgrade against a restored copy. Use backward-compatible schema changes. Retain a previous image and a tested recovery plan.

## Backup and recovery
Schedule encrypted daily custom-format pg_dump backups with point-in-time recovery where available. Use a backup role and protected PostgreSQL service configuration. Back up private recording objects with matching object versions and lifecycle controls. Never store snapshots or credentials in this repository.

```sh
pg_dump --format=custom --file=portal.dump --dbname=service=portal_backup
pg_restore --exit-on-error --no-owner --dbname=service=portal_restore portal.dump
```

Restore into a new isolated database with scheduling and network integrations disabled. Validate migrations, tenant counts and a sample of relationships and audio. Revoke restored sessions. Review queued jobs and exports before allowing workers to run again. Reconcile deletion records, test access as separate roles and obtain change approval before flipping the application to the restored database. Measure recovery time and test restoration regularly.
