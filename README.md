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

## AI usage log
| Tool | Used for |
|---|---|
| Claude | Generated the application code, tests and documentation. The commit history is a staged replay of the finished code, not the order it was written in. |
