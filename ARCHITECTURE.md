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

REST checks the token's board and role. Non-writers get a read-only websocket.

