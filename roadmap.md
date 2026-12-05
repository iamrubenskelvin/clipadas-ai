# Migration tasks
- [x] Import CLIPADAS.AI source and preserve its appearance and features.
- [x] Create Cloud schema, private storage and sign-in.
- [x] Verify routes, source tests and authenticated video flow.
- [ ] Import existing records and users (waiting for exports).
- [ ] Import existing private videos and watermarks (waiting for files).
- [ ] Verify imported-user ownership and complete cutover (waiting for exports and publication).

## Phase 1 — BYO R2
- [x] Add isolated server-encrypted R2 configuration and safe owner reads.
- [x] Implement authenticated connect, paginated usage check and disconnect.
- [x] Add account storage modal and preventive upload gate without changing the editor; videos stay in existing Cloud storage as confirmed.
- [x] Test encryption, quota boundaries, owner scoping, real browser credential denial and signed-in upload blocking on desktop/mobile.
- [x] Validate the connected bucket and refreshed usage against real R2 operations.

## Phase 2 — Resilient private R2 media
- [x] Add owner-bound multipart sessions, atomic quota reservations and signed reads.
- [x] Send new videos directly to R2 in resumable 10 MB parts with progress and cancellation.
- [x] Persist rendered cuts and safely clean temporary originals without breaking re-editing; retain the original timeline privately under clips/source, still counted in usage.
- [x] Test quotas, ownership, initialization response loss, resume, cancellation and existing editor regressions.
- [x] Verify real multipart upload, F5 resume skipping confirmed parts, signed playback, exported-file reads, safe cleanup and mobile cancellation; remove the validation files afterward.
## Phase 3 — Storage, durable queue and editorial calendar
- [x] Add explicit original-only deletion with durable-cut preservation and usage refresh.
- [x] Add owner-scoped persistent processing jobs, secure dispatch and worker callback contract, and realtime progress/retry UI.
- [x] Queue uploaded videos and authorized YouTube links without browser processing.
- [x] Keep censorship off by default, mask offensive words as **** and retain timed mute/export behavior.
- [x] Add persistent publication calendar and distribute cuts on the day after the live.
- [x] Verify authenticated real R2 upload, queue reload, realtime updates, retry, timed preview/export mute, calendar persistence, original-only deletion and final-cut playback/download; remove temporary validation records.
- [ ] Validate long-live processing with the Render worker (waiting for evidence of the real failing multipart callback).

## Render worker multipart diagnostics
- [x] Test YouTube source initialization with job requestId and no projectId, including reuse.
- [x] Preserve database/R2 causes and log sanitized real errors in the worker callback catch.
- [ ] Identify the production multipart exception (waiting for the failing callback to reach this deployment).
