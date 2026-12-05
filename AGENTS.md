<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Application architecture
- Preserve the imported video-editor domain modules and their tests; routes compose them so media rendering, captions and export share the same rules.
- Keep target TanStack bootstrap and generated Cloud clients rather than imported runtime configuration; this prevents cross-project credentials and framework regressions.
- AI analysis uses the Lovable Gateway SDK behind a bearer-authenticated streaming endpoint; user-scoped reads and writes remain protected by row-level policies.
- Per-user R2 credentials are handled only by authenticated server functions and stored with AES-GCM bound to the owner; browsers read safe status columns only, so credentials never cross the client boundary.
- New source videos and rendered cuts use owner-registered R2 multipart sessions with atomic database quota reservations; legacy Cloud media paths remain readable to avoid breaking existing projects.
- Multipart RPCs verify owner, configuration and upload identity before signing, and reconcile uploaded parts with R2 instead of trusting browser checkpoints to prevent cross-account access and incomplete completion.
- Automatic cleanup only removes temp originals after every rendered cut is durable and the source timeline is archived; explicit owner-confirmed original deletion is separate, preserves final exports and disables source re-editing.
- Disconnect scrubs R2 credentials but retains the configuration identity, and reconnection cannot switch buckets with linked media, so saved projects remain reconnectable.
- Long-video work is persisted in owner-scoped jobs and dispatched by authenticated server functions to an external processor; the app worker cannot run native video tools, so missing configuration leaves jobs queued without simulated progress.
- Worker callbacks require a shared server-only token, a job-specific expiring database lease and monotonic revisions; this prevents duplicate execution and unauthorized cross-project media operations.
- Worker failures retain causal database/R2 errors and log only sanitized server diagnostics; this enables debugging without exposing credentials, SDK requests or signed URLs.
- Processing changes use private per-owner data-free Realtime broadcasts and debounced query invalidation; this avoids broadcasting large job rows or source references.
- Calendar entries reuse clip metadata in owned projects, with a saved live date and explicit publication status; scheduling never implies delivery to social networks.
