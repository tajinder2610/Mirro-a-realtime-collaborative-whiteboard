# Mirro

A realtime collaborative whiteboard with an AI facilitator. Stack: MongoDB, Express, React (Konva), Node, Yjs, Hocuspocus, BullMQ, Redis, Gemini.

Live demo: _add your URL_

## Quick start (Node 20.6+)
```
cp .env.example .env    # set MONGODB_URI and JWT_SECRET
npm install
npm run build
npm start               # http://localhost:3000
npm run seed            # test logins
```

## Configuration
| Variable | Purpose |
|---|---|
| `MONGODB_URI`, `JWT_SECRET` | Required |
| `ENABLE_EVAL_HOOKS` | `true` enables `/api/eval/session` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | AI features |
| `REDIS_URL` | Multi-instance sync and job queue |
| `EXTERNAL_WORKER`, `SYNC_URL` | Run AI jobs with `npm run worker` |

## Test logins
`owner@mirro.test` and `editor@mirro.test`, password `mirro-demo-123` (after seeding).

## Evaluation endpoints
```
curl -X POST localhost:3000/api/eval/session
curl -H "Authorization: Bearer $TOKEN" localhost:3000/api/boards/$BOARD/objects
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"type":"sticky","text":"hi"}' localhost:3000/api/boards/$BOARD/objects
```

## Testing
With the server running and eval hooks on: `npm test` (set `BASE2` for a second instance), `node features-test.js`, and `node ai-test.js` (start the server with `GEMINI_API_KEY=mock GEMINI_URL=http://localhost:4010`). `node perf.js` seeds a 2,000-object board.

## Status
| Requirement | State |
|---|---|
| M1 Workspaces, roles, share links | Implemented, API tested |
| M2 Canvas | Implemented; editing controls not browser tested |
| M3 Realtime and offline merge | Implemented, tested with 10 clients |
| M4 Snapshots, history, load time | Implemented; 0.83 s local load of 2,000 objects |
| M5 Comments and mentions | Implemented; notices are in-app only |
| M6 AI facilitator | Implemented, tested against a mock only |
| Export, templates, voice | Implemented, not browser tested |
| Two-instance scaling | Implemented, tested locally |

## Deploy on Render
Build `npm install && npm run build`, start `node server.js`, and set the variables in the dashboard. Leave `EXTERNAL_WORKER` empty on the free tier.

## AI usage log
| Tool | Used for |
|---|---|
| Claude | Generated the application code, tests and documentation. The commit history is a staged replay of the finished code, not the order it was written in. |
