# Architecture

```mermaid
flowchart LR
  B[React canvas + IndexedDB] <-->|Yjs over WebSocket| S[Express + Hocuspocus]
  B -->|REST| S
  S --> M[(MongoDB)]
  S <-->|pub/sub| R[(Redis, optional)]
  S -->|jobs| R --> W[AI worker]
  W <-->|Yjs| S
  W --> G[Gemini]
```
Without Redis, AI jobs run inside the web process.

## Data model
Each board is a Yjs document with a map `objects`: id to `{type,x,y,w,h,text,from?,to?}`.

Collections: `users`, `workspaces` (members and roles), `boards`, `updates` (incremental), `snapshots`, `versions`, `comments`, `jobs`.

## Permissions
| Action | Owner | Editor | Commenter | Viewer |
|---|---|---|---|---|
| Read | yes | yes | yes | yes |
| Comment | yes | yes | yes | no |
| Edit, restore, AI | yes | yes | no | no |
| Share link | yes | no | no | no |
| Delete workspace or board | yes | no | no | no |

REST checks the token's board and role. Non-writers get a read-only websocket.

Workspace membership uses the account email, including for accounts with a separate display username. Older account tokens without an email claim use their name claim as the email.

## Conflict resolution
Yjs merges edits to different fields. Concurrent writes to the same field resolve deterministically by Yjs's internal ordering, not by clock time, so one value wins on every client.

## Persistence
Updates are batched each second into `updates`. Hocuspocus then stores a full snapshot and deletes updates older than 10 seconds before it. Loading applies the snapshot, then the remaining updates. Versions are full JSON copies.

When transactions are available, board writes fence on the board record in the same MongoDB transaction as persisted updates, snapshots, comments, versions and AI jobs. Workspace board creation fences on the workspace record. Owner deletion removes the relevant records in a transaction; concurrent writes conflict or observe the missing board. Each sync instance checks its active documents for deletion and closes their connections. New Redis jobs contain only IDs and updated workers reload them from MongoDB. Deletion is disabled by default until all processes writing Mirro collections have been upgraded or stopped; mixed-version Mirro writers are unsafe. Unrelated applications can use separate collections in the same database.

## AI edits and undo
```mermaid
sequenceDiagram
  Browser->>API: start job
  API->>Worker: queue
  Worker->>Gemini: prompt
  Worker->>Board: normal CRDT edit
  Worker->>MongoDB: created ids, old positions
  Browser->>API: undo job
  API->>Board: delete created, restore positions
```
Browser undo tracks only the user's own edits, so AI changes are undone through the job record, which works for any editor.

## Trade-offs
- One process on free hosting, with cold starts.
- Comments and job status are polled.
- AI undo covers the latest canvas change; critique comments remain.
- Share-link display names are unverified.
- Tokens last 7 days and share links cannot be revoked.
- Logout removes tab-local tokens but does not revoke issued tokens or clear IndexedDB.
- Deletion requires transaction-capable MongoDB and an explicitly coordinated upgrade of all processes writing Mirro collections. Offline browser caches cannot be remotely erased, and a running Redis job may remain queued until its worker finishes.
