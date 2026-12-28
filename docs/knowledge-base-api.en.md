# Personal Content API (Notes / Bookmarks / Prompts / Skills / Todos)

GeekNav exposes an HTTP API for external tools (AI assistants, scripts) to read and write your personal content. Anything that can make HTTP requests can use it — not tied to a specific product.

In-app one-click copy: Profile → API tokens. "Copy API docs for AI tools" copies the complete documentation + usage instructions (base URL filled with the current site); right after creating a token you can copy a version with the real token embedded — paste it to an AI tool and it can call the API immediately, no links to look up. The full endpoint-by-endpoint document is in the Chinese version ([knowledge-base-api.md](knowledge-base-api.md)) and in the in-app docs section; this page is the English summary.

## Authentication & scopes

1. Sign in, go to Profile → API tokens, pick scopes, create a token. Plaintext is shown once; only its hash is stored.
2. Send on every request: `Authorization: Bearer gk_your_token`

- Scopes: five resources — `notes`, `bookmarks`, `prompts`, `skills`, `todos` — each with `:read` (GET) and `:write` (POST/PATCH/DELETE). All five are checked by default at creation. Existing tokens keep their original scopes (no auto-expansion).
- Server/monitor/alerts/terminal/Docker/admin/site-settings/backup/user-management endpoints are never accessible with a token (`403`), including token management itself.
- Invalid/revoked/expired token `401`; bad parameters `400`; missing or not-yours content `404`.
- Token writes are always private: `visibility: "public"` is rejected (`403`), and public content cannot be modified or deleted with a token.

Base URL is your site origin plus `/api`; examples use `https://nav.example.com`.

## Endpoints

### Notes (knowledge base)
`GET /api/notes/categories` tree · `POST/PATCH/DELETE /api/notes/categories[/{id}]` ·
`GET /api/notes?q=&categoryId=&tag=&full=1` search/list (summary `excerpt` by default) ·
`GET /api/notes/{id}` · `POST /api/notes` · `PATCH /api/notes/{id}` · `DELETE /api/notes/{id}` ·
`POST /api/notes/import` bulk upsert by `sourcePath`, `categoryPath` auto-creates categories (max 200).

### Bookmarks
`GET /api/groups` all groups with folder tree + items · `GET /api/items?q=` search · `GET /api/items/{id}` ·
`POST /api/bookmarks/import` flat bulk import: `group` is the top-level category (e.g. `Games`), `folderPath` is the folder path inside the group (e.g. `Open world`) — do not put the top level into `folderPath`; both auto-created,
same-group same-URL skipped, folders reused by parent+name, all private (max 500) ·
`POST/PATCH/DELETE /api/groups[/{id}]` · `POST/PATCH/DELETE /api/items[/{id}]` ·
`POST/PATCH/DELETE /api/folders[/{id}]` (delete = dissolve, items stay) ·
`POST /api/folders/{id}/items` move item in · `DELETE /api/folders/{id}/items/{itemId}` move out.

### Prompts / Skills / Todos
Each: `GET /api/{prompts|skills|todos}?q=` · `GET .../{id}` · `POST ...` · `PATCH .../{id}` · `DELETE .../{id}` ·
`POST .../import` bulk upsert (prompts by `title`, skills by `name` or `title`, todos by `title`; max 200, all private).

Fields: prompts `title/content/category/tags`; skills `name/title/content/description/sourceUrl/version/tags` plus optional `files: [{path, content}]` for the whole package (SKILL.md + scripts/references/assets; single file ≤512KB, total ≤5MB, ≤200 files, oversized skipped and reported; syncing locally installed Skills must include `files`, `content` alone does not carry source code). `GET /api/skills/{id}/files` lists package files, `GET /api/skills/{id}/files/content?path=` reads one file;
todos `title/description/dueAt/done`.

## Examples

```bash
# Search first, then write
curl -H "Authorization: Bearer gk_your_token" "https://nav.example.com/api/items?q=docs"

# Bulk bookmarks with folder path
curl -X POST -H "Authorization: Bearer gk_your_token" -H "Content-Type: application/json" \
  -d '{"entries":[{"title":"Docs","url":"https://example.com/docs","group":"Favorites","folderPath":"Dev/Docs"}]}' \
  "https://nav.example.com/api/bookmarks/import"
# -> {"created":3,"skipped":0,"failed":0,"errors":[]}

# Bulk notes (dedupe by sourcePath)
curl -X POST -H "Authorization: Bearer gk_your_token" -H "Content-Type: application/json" \
  -d '{"entries":[{"sourcePath":"infra/home-server","title":"Home server","content":"# Home server","categoryPath":"Infra/Home server","tags":"server,ops"}]}' \
  "https://nav.example.com/api/notes/import"
# -> {"ok":true,"created":1,"updated":0,"ids":[10]}

# Bulk prompts / skills / todos
curl -X POST -H "Authorization: Bearer gk_your_token" -H "Content-Type: application/json" \
  -d '{"entries":[{"title":"Translate","content":"Translate to English…","category":"Language","tags":"en"}]}' \
  "https://nav.example.com/api/prompts/import"
curl -X POST -H "Authorization: Bearer gk_your_token" -H "Content-Type: application/json" \
  -d '{"entries":[{"name":"deploy","title":"Deploy","content":"# Steps…","tags":"ops","files":[{"path":"SKILL.md","content":"# Steps…"},{"path":"scripts/run.py","content":"print(1)"}]}]}' \
  "https://nav.example.com/api/skills/import"
curl -X POST -H "Authorization: Bearer gk_your_token" -H "Content-Type: application/json" \
  -d '{"entries":[{"title":"Renew domain","dueAt":"2026-02-01T00:00:00.000Z"}]}' \
  "https://nav.example.com/api/todos/import"
```

## Conventions for AI tools

- Search before writing; update via import dedupe keys instead of duplicating.
- Bookmarks: top-level category in `group`, sub-folders in `folderPath`; notes with `categoryPath`. Keep names/tags stable.
- Skills: when syncing installed Skills, always send the whole package via `files` (see above), never MD only.
- Markdown for note/skill bodies; set `lastVerifiedAt` after verifying note content.
- Ask the user before deleting anything. Never leak the token or store it in content.
- Server-related endpoints are out of scope — do not attempt them.
- Safety net (all five resources): before bulk import/reorder/delete the server
  auto-saves a snapshot (last 20 kept, `SNAPSHOT_KEEP` to configure), per resource
  type. Restore from the UI ("AI Access → Snapshots & Restore"); restoring first
  saves the current state. Only a logged-in session can restore/delete snapshots —
  API tokens always get 403. Deletes rely on these pre-write snapshots (no trash bin).
- Retry safety: all five bulk imports accept an idempotency key
  (`Idempotency-Key` header or `batch_id` in the body); resubmitting the same key
  returns the first result without duplicates. Bulk imports are transactional.
- Before large reorganizations, show the user a plan and wait for confirmation.
