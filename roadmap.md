# Migration tasks
- [ ] Import CLIPADAS.AI source and preserve its appearance and features.
- [ ] Create Cloud schema, private storage and sign-in.
- [ ] Verify routes, source tests and authenticated video flow.
- [ ] Import existing records and users (waiting for exports).
- [ ] Import existing private videos and watermarks (waiting for files).
- [ ] Verify imported-user ownership and complete cutover (waiting for exports and publication).

## Phase 1 — BYO R2
- [x] Add isolated server-encrypted R2 configuration and safe owner reads.
- [x] Implement authenticated connect, paginated usage check and disconnect.
- [x] Add account storage modal and preventive upload gate without changing the editor; videos stay in existing Cloud storage as confirmed.
- [x] Test encryption, quota boundaries, owner scoping, real browser credential denial and signed-in upload blocking on desktop/mobile.
- [ ] Validate connect and usage against a real R2 bucket (waiting for the user to enter R2 credentials through the app).