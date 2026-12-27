# twiggy-genie
# Twiggy Genie

Live: https://twiggy-genie-s9el.onrender.com

A food-ordering MCP server (Node, Express, MCP SDK).

## Setup
    npm install
    npm test
    EVAL_TOKENS=on npm start

## Environment (.env.example)
    EVAL_TOKENS=on
    HIGH_VALUE=2000
    PORT=3000

## Test login
No password login yet. Get a test token:

    curl -X POST https://twiggy-genie-s9el.onrender.com/api/eval/token -H 'content-type: application/json' -d '{"diet":"veg","allergens":["peanuts"]}'

Use it as the bearer token for `/mcp` (Streamable HTTP).

## Feature status
Written: 8 MCP tools, search filters, cart, confirmation id, allergen, diet, closed-restaurant and high-value checks, order status simulator.

Not built: Genie chat app, sign up and log in, database, evals, bonus features.

## Limitations
- Data is kept in memory. Tokens, carts and orders are lost on restart, including when the free server sleeps.
- Delivery time assumes 5 km when the user's location is unknown.

## AI usage log
Claude (Anthropic) designed and wrote the code and these documents. I created the repository, pasted and uploaded the files, and deployed on Render with Claude's step-by-step guidance.
