# Twiggy Genie

**Live: https://twiggy-genie-kohl.vercel.app** (use a [test login](#test-logins), or sign up)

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
| `npm run eval` | Runs the 40 sample intents and 10 multi-turn scenarios end to end with the real model. Costs up to $0.45 in API credit. `-- --only 3,34,swap` runs a few. |
| `npm run smoke -- <url>` | Checks the required contract on a running site |

## Deploy it

On Vercel, import the repository, connect a Postgres database so that `DATABASE_URL` is set, and add `LLM_API_KEY`. The build command in `vercel.json` creates the tables and loads the dataset before each build. Both steps are safe to repeat. Then check the result with `npm run smoke -- https://<your-app>`.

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
| M4 | Genie agent | Done. Tested with the real model from the command line. The chat page has only been tried with a scripted model. |
| M5 | Guardrails in code | Done |
| M6 | Evals | Done. A full run of the latest version is pending, see below. |
| G1 | Streaming with a tool trace | Done |
| G2 | Preference memory | Done: "my usual" comes from past orders |
| G3 | Live tracking in the chat | Done, with server-sent events |
| Bonus | Voice, Hinglish, time-of-day ideas | Built. Voice needs a browser with speech recognition, such as Chrome. |

## Eval results

Two full runs on 22 December 2026 with `deepseek-flash`, **before** the fixes listed under them:

| Measure | Sample intents (40) | Our multi-turn scenarios (10) |
| --- | --- | --- |
| Tasks passed | 38 and 37 | 10 and 10 |
| Constraint violations | 1 and 1 | none |
| Tool calls per task | 4.2 | 4.7 |
| Reply time, median and 95th percentile | 2.2 s, 4.6 s | 3.0 s, 4.3 s |
| Tokens per task, in and out | 28734, 349 | 28725, 365 |
| Cost per task, at most | $0.0090 | $0.0091 |

Where the runs differ, the last four rows show the second one.

| What failed | What changed |
| --- | --- |
| "A dessert under 150" in Hyderabad, where there are none. After "you choose", Genie put a ₹272 dish in the cart. | `lib/agent/limits.ts` reads the price limit from the user's own words, and code adds it to every `add_to_cart` call. The model can no longer drop or raise it. |
| Genie offered "fish curry" and "veg fried rice", which nobody sells. The first version of the evals passed this. We found it by reading the chats. | An empty search now returns `alternatives`: safe dishes really on sale within the same limits. The evals fail a reply that names one of the dishes Genie has made up before. |
| Genie said nobody sells vada pav, when it was hidden for a peanut allergy. | Search returns `hidden_because`, for example "contains peanut". |
| Two chats that broke off halfway, when the API failed, counted as passes. | An empty reply or an API error now fails the task. |

A full run with these changes is still to do: our API credit ran out partway. The 20 intents that finished in that run all passed.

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
