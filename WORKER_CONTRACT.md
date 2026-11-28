# External live processor contract

The app's queue is ready, but **no external processor is installed or connected**. Video downloading, splitting, transcription and rendering of long lives must run in a separate service with durable disk, native media tooling and a persistent queue. The hosted application cannot run those native tools.

## Connection
- `WORKER_WEBHOOK_URL`: HTTPS endpoint of that service (server-only).
- `WORKER_AUTH_TOKEN`: shared token, minimum 32 characters. Configure through the secure secret form when the service exists; use the same value in the service. Never commit either credential.
- The service accepts `POST { job_id, user_id }` with `Authorization: Bearer <shared token>`. Return success **only after persisting** the work in the service queue. Duplicate delivery of the same `job_id` must reuse its existing work.
- Callbacks: `POST /api/public/processing-worker` on the published app, with the same Authorization header. Publish before configuring the callback URL.

## Callback actions
Every action includes `job_id` and `user_id`. All except `claim` also include the `lease_token` and current integer `revision` returned by the app.
1. `claim`: returns a lease, revision, source type, duration, 20-minute lease duration and a bound of 4 chunks per execution. If another worker holds the lease or the job is paused/terminal, returns 409.
2. `source`: returns the private source URL (R2 signed URL lasts 2 hours), channel, duration, persisted cues and clips. YouTube URLs refer only to authorized public videos; the processor must handle unavailable/private/copyright-restricted inputs as failures, not bypass access restrictions.
3. `progress`: `status` = downloading/chunking/transcribing/analyzing_ai/rendering, `progress_percent` (0–99), `total_chunks`, `completed_chunks`, `current_step_label`. Returns the next revision and renews the lease. Duplicate/stale revisions return 409; read/claim after lease expiry rather than replaying blindly.
4. `analysis`: `cues` with absolute source timestamps and real per-word times, plus `selections` following the existing selection contract (`startCueId`, `endCueId`, `title`, `reason`, `relevance`, nullable `durationJustification`). The app validates selection evidence and creates default-uncensored clips using the existing domain rules. Returns next revision and stored clips. Existing owner-edited clips are retained.
5. `multipart`: `operation` uses the existing R2 multipart action contract. Rendered-cut init requires this project's `projectId` and a stored `clipId`. For a YouTube source, initialize without project/clip IDs and set `requestId` to the job UUID; only that job's exact temporary namespace is allowed. Uploads use the same quota reservations, resumable parts and signed URLs as the editor. Source deletion and cross-project actions are refused. Multipart does not advance the job revision.
   After the YouTube source upload completes, call `attach_source` with its `key`; the app validates the job namespace, owner and completed source registry row, then retains the original in the R2 project for playback/re-editing. `source` subsequently returns the R2 signed source URL. Attach does not advance revision.
6. `complete`: accepted only when every selected clip has a registered finalized R2 export; sets 100% and terminal status. Source is retained unless the owner explicitly deletes it.
7. `fail`: safe `error_message` and optional nullable `pause_reason` (credits/policy/provider_access/content_refusal/rate_limit). Terminal failure is visible in the app. Paused denials cannot be bypassed through the retry button.

## Processor requirements
- Check persisted pause/status before every provider call; halt on credits/policy denial or refusal. Do not switch models or replay denied requests.
- Persist chunk completion and outputs idempotently before progress; skip completed chunks on restart. The service owns chunk-level checkpoints and its durable queue.
- Process at most four chunks per execution, renew the lease before expiry, and persist remaining work for a later execution with cooldown. Do not chain unbounded immediate calls.
- Use an expiring per-job single-flight lock; a 409 means another execution/revision won. Avoid provider calls after losing the lease.
- Keep source timestamps, original captions, the shared caption-rendering rules, watermark style and opt-in censorship semantics. Never invent word times. Respect the clip's `censor` flag (false by default); when true, mask offensive tokens as `****` and silence only their real intervals.
- External service hosting and inference costs are not provisioned by this change. Long-live completion remains unverified until a real processor is connected.