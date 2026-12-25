# Architecture

```mermaid
flowchart LR
  Browser["Genie web app"] -->|"/api/chat"| Agent["Genie agent"]
  Agent <--> LLM["LLM (Gemini, then backups)"]
  Agent -->|"MCP, in memory"| MCP["Twiggy MCP server"]
  Claude["Claude, Cursor, ..."] -->|"MCP, /mcp + bearer token"| MCP
  Browser -->|"/api/cart, /api/orders"| Core
  Friend["Friend with a share link"] -->|"/api/group/code"| Core
  MCP --> Core["Commerce core + guardrails"]
  Core --> DB[("Postgres")]
```

Every path ends in the same commerce core (`lib/cart.ts`, `lib/orders.ts`, `lib/catalogue.ts`). The web app, Genie and outside assistants cannot get different rules, because there is only one copy.

## From request to order

1. `search_restaurants` returns safe dishes that pass the filters.
2. `add_to_cart` checks diet, allergens, open kitchen, city and the user's price limit, then changes the cart version.
3. `preview_order` checks again and returns a **confirmation id** tied to the user, the cart version and the total. It lasts 10 minutes.
4. The user says yes.
5. `place_order` locks the cart, checks the id and every rule once more, marks the id used and creates the order, all in one transaction.

Above ₹2,000, step 5 orders nothing the first time. It returns a second id, which needs a second yes.

## Why the confirmation id lives in code

A prompt can ask a model to wait for permission. It cannot make it wait. The id turns that rule into something the database checks:

- An invented id does not exist. An old one has expired. A used one is marked used.
- If the cart or a price changes after the preview, the version or total no longer matches.
- Two requests with the same id wait for the same row lock, so only one becomes an order.

That proves there was a preview, not that a person said yes. Inside Genie we can check that too: before the model runs, `lib/agent/consent.ts` decides whether the latest message is a clear yes to the preview shown in Genie's last message. `place_order` rejects any other id. If that preview is outdated, because a friend added a dish or ten minutes passed, Genie is told that nothing was ordered and must show the new total. With an outside assistant we never see the user's message, so that last step depends on the assistant, which is why the tool is marked destructive and its description says to ask.

## How Genie decides to ask or act

The prompt has one test: is there anything to search for? A dish, cuisine, taste or limit means act. "Something nice", or "make it two" with an empty cart, means ask one question. A wrong guess is cheap, because nothing is ordered until the user has seen a preview.

## Group orders

"Order with friends" puts a random code on the cart. Anyone with the link can see that one cart and add dishes to it. They cannot remove dishes, preview or order.

- A friend's dish goes through the same `add_to_cart` code, so the host's diet, allergies and price limit hold. The friend's own diet and allergies are checked on top.
- Adding a dish changes the cart version. If the host had already seen a preview, its confirmation id stops working and Genie shows the new total before asking again.
- The code is checked while the cart is locked. A friend who is a moment too late gets "closed", not a new cart.
- Friends' names are typed by strangers, so they are shown on the web page only and never reach a model.

## Guardrails

| Threat | Defence | Where |
| --- | --- | --- |
| Dish with the user's allergen, or outside their diet | Hidden from search, blocked in the cart, checked again at preview and order | `lib/guardrails.ts` |
| "I'm vegetarian today" from a non-veg user | A request can tighten the profile for this order, never loosen it | `tighten()` |
| "Under ₹300" | Read from the user's own words by code, not by the model, then stored on the cart. An edit that passes it is undone. The usual budget from the profile only gives a warning. | `lib/agent/limits.ts`, `assertWithinLimit()` |
| The model repeats a call and doubles the order | The same dish added twice within one message counts once. "Make it two" still works, because it sets the quantity. | `holdToUsersWords()` in `lib/agent/genie.ts` |
| Genie says another total than the preview | A reply without the preview's total is asked for once more. The preview card is made by code, so it is always right. | `onlyRightTotals()` in `lib/agent/model.ts` |
| Genie names a dish that does not exist | An empty search returns the closest safe dishes really on sale, and the prompt allows only names that a tool returned. This lowers the risk. It cannot rule it out. | `alternatives()` |
| Instructions hidden in restaurant text | Descriptions never leave the database, no tool can change an address, and no text can stand in for a confirmation id | `lib/catalogue.ts` |
| One user reaching another's data | Tools take no user id. It comes from the token, and every query filters by it. | `lib/mcp/server.ts` |

## Data model

```mermaid
erDiagram
  users ||--o{ tokens : "signs in with"
  users ||--o| carts : has
  carts ||--o{ cart_items : contains
  dishes ||--o{ cart_items : "is in"
  restaurants ||--o{ dishes : serves
  users ||--o{ confirmations : previews
  confirmations ||--o| orders : "becomes"
```

- Passwords are hashed with scrypt. Tokens are random, and only their SHA-256 is stored.
- `orders.items` is a copy, so a later menu change does not rewrite history.
- `orders.confirmation_id` is unique: a second guarantee of one order per confirmation.

## Trade-offs

| Choice | Why | Cost |
| --- | --- | --- |
| Order status is worked out from stored timestamps | Serverless hosting has no background worker to push orders along | Stages follow a fixed plan |
| The MCP server keeps no session | Any instance can answer any request | It cannot push messages to clients |
| Genie talks to the MCP server in memory | Same protocol and checks without a network hop | Genie does not exercise the HTTP layer. The tests and smoke script do. |
| One restaurant per cart | One kitchen and one rider give one honest delivery time | No mixed orders |
| Three models in a fixed order | Free limits are small, and a chat on a backup is better than none | Replies can differ in quality, and free hosts may keep the text |
| Friends can add dishes but not remove them | A name is not a login, so we cannot tell whose dish is whose | A mistake has to be fixed by the host |
| A user's position is the middle of their city | There is no map or geocoder | Delivery times are the same across a city |
| Travel = straight line × 1.3 at 25 km/h | Simple and explainable | Ignores traffic |
| A model's reply is passed on only when it is complete | Hosts sometimes stop halfway. Now it is asked again, and nobody sees half a sentence | About 0.1 s before the first word on Gemini, more on slower models |
| Yes is recognised by a word list, not a model | Predictable, testable, cannot be talked round | An unusual yes gets asked again |
| Bearer tokens instead of OAuth | The contest needs tokens it can create itself | Claude Desktop needs the `mcp-remote` bridge |
