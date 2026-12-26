# Testing
Use a disposable demo database, a running application and its worker, with APP_URL matching the browser. Tests create demo data, exports, job history and activity events. Use a fresh seed for repeatable UI tests. Keep automatic transcription off and login throttling in mind during repeated runs.

```sh
npx prisma validate
npx prisma migrate status
npm run typecheck
npm run lint
npm run build
```

Start the built application and worker after the build. In another terminal run the checks below. Install Chromium only if a compatible local browser is unavailable. TEST_BROWSER accepts an executable path.

```sh
npx playwright install chromium
npm test
npm run e2e
```

The API tests exercise role denial, forged requests, range playback, a second institution scope, job deduplication, report consistency, callbacks through the UI, private exports and mock synchronization. Browser tests use Chromium and axe-core. The suite does not substitute for load testing, provider sandbox verification, a full accessibility audit, backup restoration testing or production security review.
