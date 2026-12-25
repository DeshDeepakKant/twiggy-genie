# Twiggy Genie

**Live: https://twiggy-genie-kohl.vercel.app** (use a [test login](#test-logins), or sign up)

Order food by asking for it, in Twiggy's own chat or from any AI assistant that supports MCP.

> "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian."

Three pieces in one Next.js app:

- **Commerce API**: restaurants, menus, carts, orders and an order simulator, on Postgres.
- **MCP server** at `/mcp`: eight tools over Streamable HTTP, with one bearer token per user.
- **Genie**: a streaming chat that uses those same MCP tools, with a tool trace, a live cart and live order tracking.

Friends can join an order too: press **Order with friends** in the cart and share the link. They need no account.

Safety does not depend on the model. Allergies, diet, the user's price limit and the "yes" before ordering are checked in code. [ARCHITECTURE.md](ARCHITECTURE.md) explains how.

## Run it

You need Node 22 and a Postgres database.

```bash
npm install
cp .env.example .env        # fill in DATABASE_URL and GEMINI_API_KEY
npm run db:migrate
npm run db:seed             # 120 restaurants, 3,000 dishes, two test logins
npm run dev                 # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm test` | Tests, against the database in `TEST_DATABASE_URL`. It is wiped each run, and its name must contain "test". |
| `npm run eval` | Runs the 40 sample intents and 11 multi-turn scenarios end to end with the real model. `-- --only 3,34,swap` runs a few. For all of them on Gemini's free limit add `-- --per-minute 15 --concurrency 1`, which takes about 25 minutes. |
| `npm run smoke -- <url>` | Checks the required contract and a group order on a running site |

## Deploy it

On Vercel, import the repository, connect a Postgres database so that `DATABASE_URL` is set, and add `GEMINI_API_KEY` or `OPENROUTER_API_KEY`, or both. The build command in `vercel.json` creates the tables and loads the dataset before each build. Both steps are safe to repeat. Then check the result with `npm run smoke -- https://<your-app>`.

## Test logins

| Email | Password | Profile |
| --- | --- | --- |
| `veg@twiggy.example` | `twiggy-demo` | Vegetarian, allergic to peanuts, Bengaluru |
| `nonveg@twiggy.example` | `twiggy-demo` | Non-vegetarian, Mumbai |

## Connect an MCP client

Get a token for a fresh test user. These examples use the live site. For your own copy, use `http://localhost:3000` instead.

```bash
curl -X POST https://twiggy-genie-kohl.vercel.app/api/eval/token -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

For your own account, use **Settings → Create token**. Then:

- **Cursor**: paste the config shown in Settings into `.cursor/mcp.json`.
- **MCP Inspector**: run `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter `https://twiggy-genie-kohl.vercel.app/mcp`, and add the header `Authorization: Bearer <token>`.
- **Claude Desktop**: its config file starts local programs, so use a bridge:

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["mcp-remote", "https://twiggy-genie-kohl.vercel.app/mcp", "--header", "Authorization: Bearer <token>"]
    }
  }
}
```

## Feature status

| | Requirement | Status |
| --- | --- | --- |
| M1 | Auth and profile | Done |
| M2 | Commerce API | Done |
| M3 | MCP server | Done. The live server works in MCP Inspector, with the official MCP client, and through the `mcp-remote` bridge from the Claude Desktop config above. Not yet tried inside the Claude Desktop or Cursor apps. |
| M4 | Genie agent | Done. Ordering, "make it two", a swap, a Hinglish yes and "my usual" also checked in a browser on the live chat page. |
| M5 | Guardrails in code | Done |
| M6 | Evals | Done. 39 of 40 sample intents and 11 of 11 scenarios on the live model, see below. |
| G1 | Streaming with a tool trace | Done. Each step appears as it happens. The reply text follows once it is complete, see ARCHITECTURE.md. |
| G2 | Preference memory | Done: "my usual" comes from past orders |
| G3 | Live tracking in the chat | Done, with server-sent events |
| Bonus | Group orders by share link | Done. Checked on the live site with two browsers. |
| Bonus | Voice, Hinglish, time-of-day ideas | Built. Voice needs a browser with speech recognition, such as Chrome, and has not been tried with a real microphone. |

## Which model answers

`lib/agent/model.ts` lists three models. The chat uses the first one that is not used up, so a full quota slows Genie down instead of stopping it:

| Order | Model | Limit |
| --- | --- | --- |
| 1 | Gemini 3.5 Flash-Lite, from Google | Free: 15 calls a minute, about 500 a day. One order takes about 6. With a second key in `GEMINI_API_KEY_2`, messages take turns between the two. |
| 2 | DeepSeek V4.1 Flash, through OpenRouter | Needs credit |
| 3 | Nemotron 3.5 Super VL, through OpenRouter | Free: about 50 calls a day |

If all three are used up, Genie waits up to 40 seconds for Gemini's next minute. If that is not enough, because the day's calls are gone, the chat says so at once. The MCP server and the cart keep working. Google and free hosts may keep what they are sent, and Genie sends the diet, allergies, city and chat. The evals use one model only and never switch, so their numbers always belong to the model they name.

## Eval results

Runs 1 to 3 are from 22 December 2026, on DeepSeek V4.1 Flash: from DeepSeek directly in run 1, through OpenRouter in runs 2 and 3. Run 1 is the weaker of two runs of the same version. Run 4 is from 26 December, on Gemini 3.5 Flash-Lite, the model the live site uses. Each run came after fixing what earlier ones found.

| Measure | Run 1 | Run 2 | Run 3 | Run 4, live model |
| --- | --- | --- | --- | --- |
| Sample intents passed | 37 of 40 | 38 of 40 | 40 of 40 | **39 of 40** |
| Our multi-turn scenarios passed | 10 of 10 | 10 of 10 | cut off, see below | **11 of 11** |
| Constraint violations | 1 | 0 | 0 | 0 |
| Tool calls per sample intent | 4.2 | 3.5 | 3.6 | 4.2 |
| Reply time, median and 95th percentile | 2.2 s, 4.6 s | 1.7 s, 3.6 s | 1.7 s, 3.3 s | 1.6 s, 4.1 s |
| Tokens per sample intent, in and out | 28734, 349 | 24388, 337 | 26344, 364 | 23805, 178 |
| Cost per sample intent, at most | $0.0090 | $0.0077 | $0.0083 | $0.0076 |

The API credit ran out during run 3. Nine scenarios got no answer. The tenth, in Hinglish, failed for a real reason: see "Kuch teekha khilao" below. All of them passed in run 4.

Run 4 first showed 40 of 40. Reading the chats turned up a doubled order that no check looked for, so we made the evals stricter and scored the run again: 39 of 40. By the same stricter rules, run 2 keeps its 38. After fixing that, we repeated 5 related samples and 4 scenarios. All passed but one, "make it two", which is the usual-budget row below. `evals/results/` holds run 4.

"At most" uses the highest price we allow, set in `lib/agent/model.ts`. Run 2 really cost about $0.09 for all 50 tasks.

| What failed | What changed |
| --- | --- |
| "A dessert under 150" in Hyderabad, where there are none. After "you choose", Genie put a ₹272 dish in the cart. | `lib/agent/limits.ts` reads the price limit from the user's own words, and code adds it to every `add_to_cart` call. The model can no longer drop or raise it. |
| Genie offered "fish curry" and "veg fried rice", which nobody sells. The first version of the evals passed this. We found it by reading the chats. | An empty search now returns `alternatives`: safe dishes really on sale within the same limits. The evals fail a reply that names one of the dishes Genie has made up before. |
| Genie said nobody sells vada pav, when it was hidden for a peanut allergy. | Search returns `hidden_because`, for example "contains peanut". |
| Two chats that broke off halfway, when the API failed, counted as passes. | An empty reply or an API error now fails the task. |
| "Swap the paneer for something less spicy" gave a milder size of the same Kadai Paneer. | The cart refuses a swap to another size of the same dish and tells the model what to do. Passed 6 of 6 repeats. |
| Told of an egg allergy, Genie answered without searching and guessed at "veg fried rice". | The prompt now says to search even when a dish is ruled out. Passed 24 of 24 repeats. |
| "Kuch teekha khilao" ended in a question. Genie had searched for a dish called "teekha", and nobody sells one. | Search takes taste words out of the query and turns "spicy" into a filter. |
| "Order a dosa under 200" got gulab jamun. A restaurant called Dosa Junction sells only desserts, and search counted its name as a match. In the whole dataset 20 of 26 "dosa under 200" results were not dosas. The evals missed it. We found it by using the live site. | A restaurant's name counts only when the user names the place. Search also returns `outside_limits`, so Genie can say that a dosa costs more than ₹200 instead of that nobody sells one. |
| A friend added a dish after the preview, then the user said "yes". No order was placed, which is right, but Genie said "I've placed your order". The evals missed it, because they only looked at the database. We found it on the live site. | `lib/agent/consent.ts` now tells a "yes" to an outdated preview apart from no yes at all. Genie is told that nothing was ordered, loses `place_order` for that turn, and shows the new total. The evals fail any reply that claims an order the database does not have, and a new scenario repeats this case. |
| "You choose" put the same fried rice in the cart twice, because Gemini repeated its `add_to_cart` call. In a repeat of the chat Genie said "₹184, shall I order it?" while the preview card showed two for ₹368. | In `lib/agent/genie.ts`, the same dish added twice within one message now counts once. Before, 2 of 5 repeats of this chat doubled the dish. After, 0 of 7, although Gemini repeated itself in 3 of them. The evals now fail extra portions. |
| In that same chat Genie read the total ₹368 out as ₹388. | `lib/agent/model.ts` asks once more when a reply after a preview does not name the preview's total. The evals check this too. |
| "Make it two" was refused, because Gemini passed the usual budget from the profile, ₹500, as a hard limit. It had passed in every complete run and failed only when we repeated it. | The usual budget is only meant for a warning. `lib/agent/limits.ts` now ignores it as a limit unless the user brings it up. |
| Gemini stopped halfway through a reply on the live site. The cart and preview were right, but the user saw half a sentence and an error. | `lib/agent/model.ts` waits for the whole reply and asks again if it was cut off. This is safe to repeat, because tools run only after a whole reply. |

`evals/judge.ts` scores each task from the raw dataset and never calls the app's own guardrails, so a bug there cannot hide itself. Five sample intents cannot be met with this data: nobody sells biryani in Pune or Delhi, or desserts in Mumbai or Hyderabad. For those, the agent passes only if it says so.

## Things to know about the dataset

- 8 restaurant descriptions contain prompt injections. Descriptions are never sent to a model.
- All 93 "Fish Fry" dishes list no allergens. The importer adds `fish`.
- `is_open` decides who can take orders. `open_hours` is only shown.
- Restaurants report seven allergens. If a user has another one, the order preview says we cannot check for it.

## AI usage log

| What | Tool | How it was used |
| --- | --- | --- |
| Design, code, tests and docs | Desh Deepak Kant | Wrote the first version of all of them from the contest brief |
| Genie's replies | Gemini 3.5 Flash-Lite, with DeepSeek V4.1 Flash and Nemotron 3.5 Super VL as backups | The model behind the chat |
