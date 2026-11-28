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