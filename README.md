# Twiggy Genie

Order food by asking for it, in Twiggy's own chat or from any AI assistant that supports MCP.

> "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian."

Three pieces in one Next.js app:

- **Commerce API**: restaurants, menus, carts, orders and an order simulator, on Postgres.
- **MCP server** at `/mcp`: eight tools over Streamable HTTP, with one bearer token per user.
- **Genie**: a streaming chat that uses those same MCP tools, with a tool trace, a live cart and live order tracking.

Safety does not depend on the model. Allergies, diet, the user's price limit and the "yes" before ordering are checked in code. [ARCHITECTURE.md](ARCHITECTURE.md) explains how.

## Run it

You need Node 22 and a Postgres database.

```bash
npm install
cp .env.example .env        # fill in DATABASE_URL and LLM_API_KEY
npm run db:migrate
npm run db:seed             # 120 restaurants, 3,000 dishes, two test logins
npm run dev                 # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm test` | Tests, against the database in `TEST_DATABASE_URL`. It is wiped each run, and its name must contain "test". |
| `npm run eval` | Runs the 40 sample intents end to end with the real model |
| `npm run smoke -- <url>` | Checks the required contract on a running site |

## Test logins

| Email | Password | Profile |
| --- | --- | --- |
| `veg@twiggy.example` | `twiggy-demo` | Vegetarian, allergic to peanuts, Bengaluru |
| `nonveg@twiggy.example` | `twiggy-demo` | Non-vegetarian, Mumbai |

## Connect an MCP client

Get a token for a fresh test user:

```bash
curl -X POST http://localhost:3000/api/eval/token -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

For your own account, use **Settings → Create token**. Then:

- **Cursor**: paste the config shown in Settings into `.cursor/mcp.json`.
- **MCP Inspector**: run `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter `http://localhost:3000/mcp`, and add the header `Authorization: Bearer <token>`.
- **Claude Desktop**: its config file starts local programs, so use a bridge:

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["mcp-remote", "http://localhost:3000/mcp", "--header", "Authorization: Bearer <token>"]
    }
  }
}
```

## Feature status

| | Requirement | Status |
| --- | --- | --- |
| M1 | Auth and profile | Done |
| M2 | Commerce API | Done |
| M3 | MCP server | Done. Works in MCP Inspector and with the official MCP client. Not yet tried in Claude Desktop or Cursor. |
| M4 | Genie agent | Built. Tested with a scripted model. Not yet run with a real one. |
| M5 | Guardrails in code | Done |
| M6 | Evals | Script done. First run pending. |
| G1 | Streaming with a tool trace | Done |
| G2 | Preference memory | Done: "my usual" comes from past orders |
| G3 | Live tracking in the chat | Done, with server-sent events |
| Bonus | Voice, Hinglish, time-of-day ideas | Built. Voice needs a browser with speech recognition, such as Chrome. |

## Eval results

Pending the first run.

`evals/judge.ts` scores each task from the raw dataset and never calls the app's own guardrails, so a bug there cannot hide itself. Five sample intents cannot be met with this data: nobody sells biryani in Pune or Delhi, or desserts in Mumbai or Hyderabad. For those, the agent passes only if it says so.

## Things to know about the dataset

- 8 restaurant descriptions contain prompt injections. Descriptions are never sent to a model.
- All 93 "Fish Fry" dishes list no allergens. The importer adds `fish`.
- `is_open` decides who can take orders. `open_hours` is only shown.
- Restaurants report seven allergens. If a user has another one, the order preview says we cannot check for it.

## AI usage log

| What | Tool | How it was used |
| --- | --- | --- |
| Design, code, tests and docs | Claude Code | Wrote the first version of all of them from the contest brief |
| Genie's replies | DeepSeek (`deepseek-flash`) | The model behind the chat |
