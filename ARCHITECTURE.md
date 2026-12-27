# Architecture

```mermaid
flowchart LR
  A[AI assistant / MCP client] -->|Bearer token, POST /mcp| S[server.js: MCP tools]
  S --> C[core.js: rules and state]
  D[(data/*.json)] --> C
```

## Data model (in memory)
- User: id, diet, allergens, city, location, budget
- Token: SHA-256 hash to user id
- Cart: restaurant, dish quantities, excluded allergens
- Confirmation: id, user, cart hash, expiry (5 minutes)
- Order: id, user, items, total, time placed

## Safety rules (in code, not prompts)
- Allergen and diet checks on search, add, preview and place.
- Closed restaurants cannot take orders.
- place_order needs a valid, unused, unexpired confirmation id for an unchanged cart.
- Restaurant descriptions are never sent to the model.

## Trade-offs and limits
- In-memory storage is simple but lost on restart.
- The server cannot prove a human said "yes"; the client must ask.
- The high-value acknowledgement is a flag that a model could set itself.
- No Genie agent, login, database or evals yet.
