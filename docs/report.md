# Campusline implementation report

## Delivered
A standalone Next.js 16 and React application with strict TypeScript, Tailwind, a customized shadcn/ui button, Lucide icons, TanStack Query and Table, React Hook Form, Zod, Recharts and Sonner. PostgreSQL 17 backs Prisma 6, database sessions and the independent Node worker. No Redis dependency.

- Dashboard with previous-period comparisons, daily or hourly direction and outcome trends, team activity, upcoming callbacks, unresolved missed calls, admissions pipeline, AI summaries and integration status.
- Calls with server-side search, filters, sorting and pagination. Local column preferences, session filter presets, a details drawer, a full call page, staff notes, disposition and contact history. Authenticated range playback, speed controls, individual WAV downloads and asynchronous ZIP exports.
- Transcripts with version history, search, download, processing states and manual retry or regeneration. Validated structured insights are separate from notes. Demo responses are examples. Summaries remain subject to human review.
- Admissions leads, matching by normalized phone, call linking, assignment, editing, merge confirmation, notes, callback scheduling, rescheduling, cancellation, completion, list and paged month views.
- Scoped search, reminders, profile, dark mode, team management, job logs, export queue, analytics and printing. Audit events remain server-side. Institution policy and retention controls are available through the administrator API.
- Demo seed with 10 accounts, three departments, 200 contacts, 840 calls before synchronization, 138 leads, 42 follow-ups, multilingual text, illustrative analysis, shared generated speech and a simulated sync failure.

## Data and API
The initial migration creates 26 Prisma models, plus a role-to-permission join table.

| Domain | Models |
|---|---|
| Identity | Institution, Department, User, Role, Permission, UserRole, Session |
| Communication | Contact, Call, Recording, Transcript, TranscriptSegment, CallInsight |
| Admissions | Lead, LeadNote, FollowUp, ActivityLog |
| Operations | IntegrationConfiguration, WebhookEvent, BackgroundJob, SyncJob, ExportJob, AuditLog, Notification, Heartbeat, Throttle |

The App Router catch-all dispatcher under src/app/api implements these route families. All paths below are relative to /api. List and report endpoints use query parameters. JSON responses include a request ID. Media and export downloads return bytes.

| Family | Operations |
|---|---|
| Access | POST login and logout, GET me, PATCH profile, GET search |
| Reporting | GET dashboard/summary, dashboard/call-trends and dashboard/recent-activity share one aggregate payload. GET analytics/calls, employees, leads and transcriptions share a report. POST analytics/export |
| Calls | GET calls, calls/{id}, activity, recording, recording/stream, recording/download, transcript, transcript/download and insights subresources. POST calls/sync, recording/retry, transcript, transcript/retry, transcript/regenerate, insights and link-lead. PATCH disposition and insights/review |
| CRM | GET and POST leads and follow-ups, GET and PATCH individual records. POST notes, assign and merge on leads, POST complete and DELETE for callback cancellation |
| Operations | GET team, integrations, integrations/jobs, retention, notifications, transcription/jobs/{id}, exports/{id} and exports/{id}/download. POST team, team/{id}, integrations/{provider}/test, integrations/jobs/{id}/retry, jobs/{id}/cancel, notifications or notifications/{id}, retention, exports and recordings/bulk-download. PATCH settings |
| Health | GET health, health/database, health/worker and health/integrations. POST webhooks/myoperator rejects requests pending verified authentication |

## Boundaries before production
- No institution-specific SSO, account credentials, approved live recordings or webhook samples were provided. The live MyOperator boundary is deliberately disabled. Real backfill, incremental cursors, employee mapping, authenticated events, retry headers and remote audio ingestion remain to be implemented against confirmed contracts. See [MyOperator checklist](myoperator-setup.md).
- The [Sarvam client](sarvam-setup.md) is implemented for canonical mono WAV. It was verified with local validation and demo jobs only. Chunking can split words and repeated retries can incur additional usage. The demo English audio is shared across calls. Demo transcripts use English and Hindi fixtures independent of the sample. No live model is connected for insights.
- S3 reads, writes and retention removal have an adapter. Connecting archival ingestion and testing private storage, deletion, versions and backups require deployment-specific storage. The proxy buffers a bounded WAV before serving a byte range. CSV and XLSX exports are capped at 50,000 rows, ZIP selection at 100 IDs. Queue delivery is at least once. Interrupted jobs can repeat external work.
- This release uses one institution per deployment, fixed role grants, India time, English UI and fixed stage names. Advanced branding, configurable locale, per-user grants, automated provider retention, configurable lead creation rules and full notification preference controls are outside this release. Recent and historical calls share the synchronized dataset. Recent calls refresh automatically. Calendar pagination follows the list page. Lead and contact histories and search results have practical display limits. The Integrations view shows recent processing jobs.
- The demo is suitable for evaluation. Before admitting real records, complete vendor sandbox verification, performance and privacy review, recovery drills and deployment hardening. Docker Compose was configuration-checked only because the local Docker daemon was unavailable. The app and worker ran directly against local PostgreSQL. Test results cover selected workflows, not every possible action, permission combination, failure or assistive technology.

See [environment and deployment steps](deployment.md), [security review](security.md) and [test procedure](testing.md).

## Verification results

| Check | Result |
|---|---|
| Prisma validate, initial migration, development seed and migrate deploy | Passed against a local PostgreSQL 17 instance, no pending migrations |
| Production Next.js build, strict TypeScript and ESLint | Passed |
| npm audit | Zero reported vulnerabilities for the included lockfile. Transitive overrides for Prisma configuration and ExcelJS were verified with the migration and export checks. |
| Node unit and integration runner | 18 passed, including IST totals, role and scope checks, authenticated ranges, deduplication, lead linkage, disabled retention, transcription, separate insights and CSV, XLSX and ZIP jobs |
| Playwright Chromium | Three passed. Admin workflow and navigation including playback, transcription and calendar, lead and callback lifecycle, staff dark mode and permission restrictions |
| Dashboard axe-core scan | No findings under the tested WCAG 2 A and AA rules |
| Health checks | App, database and worker responded successfully. Integration mode was demo. |
| Docker Compose | Configuration validated with a temporary development value. Docker engine was offline, so container startup was not verified. |

No credentials or real student data were used in provider requests. Consult the setup documents before switching environments.
