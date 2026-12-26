# MyOperator SUV setup
[Plan documentation](https://support.myoperator.com/portal/en/kb/articles/which-myoperator-plans-include-api-crm-integrations) identifies SUV as API-capable. The [general API](https://signup.myoperator.com/api/) describes search, pagination and recordings. No account contract or signed example events are available. Live operations fail closed. The webhook route always rejects requests. No external URL is accepted by the media route.
 
Obtain from the institution or vendor
- Current production and sandbox origins, exact authentication method and token provisioning, rotation and account/company ID.
- SUV entitlements, call history endpoint, time filters and timezone, pagination order and cursor limits, rate limits and retry headers, maximum backfill and retention.
- Redacted log samples for answered, transferred, failed, missed, busy, multi-leg and outbound calls, stable identifiers, employee/extension and department directory mapping.
- Recording readiness endpoint, allowed HTTPS origins, expiration, audio formats, authorization, storage restrictions and download rights.
- Webhook support, signed raw payload examples, signature and replay verification contract, event IDs and delivery retry schedule.

Implement only verified operations in src/lib/integrations/telephony. Map status, participants and employee IDs before enabling scheduling. The demo imports a stable hourly fixture under the syncing administrator. Never use this assignment rule for live data. Persist cursor after a successful page, reconcile overlapping time windows, handle duplicates, exercise late audio and run sandbox contract tests. If using remote media, enforce exact host allowlists, public IP egress policy and disabled redirects. Never log query tokens. Authenticate raw events before persisting minimal IDs in WebhookEvent, enqueue work atomically and reject replay. Keep webhooks off until this is tested.
