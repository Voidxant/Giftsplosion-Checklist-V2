# Giftsplosion Helper

The website includes the existing checklist and live countdowns, plus a **Featured Items Sale** tracker. The tracker keeps Giftsplosion evidence separate from current Roblox catalog facts.

## Featured Items data

The initial data file is [`data/featured-items.json`](data/featured-items.json). It contains ten items supported by the configured public community sources and catalog identity links:

- Candy Cane Antlers — `100981923`
- Crown of Festive Lights — `1241181117`
- Snowman Santa — `136776051`
- Gingerbread Pal — `11459567378`
- Telamon's Santa Chicken Suit — `583150211`
- Frostfall Valkyrie — `113717396025516`
- Adurite Clockwork Shades — `334106334`
- Warm Winter Scarf — `562257932`
- Festive Sword Valkyrie — `189963816`
- Merrywrath — `138761063`

Each entry keeps its catalog identity URL, Giftsplosion evidence source, source date, confirmation timestamp, supported wave, and imported historical notes. The Crown of Festive Lights history explicitly records conflicting public reports; the card's current state comes from Roblox's live catalog response.

The current evidence sources are the [Giftsplosion shop items guide](https://thegiftsplosion.wiki/guides/shop-items/) and the [Giftsplosion 2026 event page](https://robloxs.wiki/wiki/giftsplosion-2026/). These are community pages, not Roblox announcements. The tracker checks only these configured pages and is not exhaustive. An ID discovered in a source is a candidate until a configured source connects it to Giftsplosion; a catalog record alone is not that connection.

The tracker has no authenticated admin system. Candidate approval and public editing controls are intentionally unavailable. To add a confirmed item, update the config in code with its ID, catalog identity, source URL, source date, and a confirmation timestamp, then deploy the project.

## Live catalog handling

The Netlify function batches configured IDs through Roblox's public catalog endpoint:

`POST https://catalog.roblox.com/v1/catalog/items/details`

The request uses `items: [{ itemType: "Asset", id: number }]`. The response is read from `data[]`. The implementation uses these documented response fields when present:

- `id`, `name`, `price`, `lowestPrice`, `lowestResalePrice`, `priceStatus`
- `itemStatus`, `itemRestrictions`, `offSaleDeadline`
- `collectibleItemId`, `totalQuantity`, `unitsAvailableForConsumption`
- `hasResellers`, `isOffSale`

Roblox's [Marketplace response field reference](https://create.roblox.com/docs/projects/assets/api) documents the related item status, restriction, price, reseller-price, and price-status fields. The current batch-details schema and exact fields above are also listed in the [Catalog v1 endpoint schema](https://rozod.alrovi.com/reference/classic/catalogv-1/). Roblox can change these public endpoints, so a malformed or missing field stays unknown instead of becoming an assumed sale state.

`isOffSale` is the primary sale-state fact. The tracker does not treat an absent deadline as proof that an item is off sale. `hasResellers` is separate from sale state. Limited status is taken from a boolean if returned, recognized string restrictions if provided, or collectible/quantity facts; numeric restriction enums that cannot be safely interpreted remain unknown. Historical source notes and live API facts are stored separately.

Thumbnails use Roblox's public [Thumbnails API](https://create.roblox.com/docs/cloud/reference/domains/thumbnails). The server checks returned image URLs and only displays HTTPS `rbxcdn.com` hosts. If the image call fails, an existing saved thumbnail is retained when possible.

Each item exposes a normalized state: `fresh`, `stale`, `unavailable`, or `invalid-data`. Fetch errors and rate limits do not mean an item is off sale. The last successful facts remain visible as stale data after refresh errors. A valid off-sale deadline is stored as an absolute UTC timestamp, displayed in the visitor's local time, and counted down in the browser. When it reaches zero, the page asks the server for fresh catalog data and keeps the prior sale status until Roblox confirms a change.

The server batches up to 100 IDs per request, has a six-second request timeout, at most one retry with a short delay, and a shared cache of about 45 seconds. A Roblox 403 is retried only if the response provides an `x-csrf-token`. The browser receives one aggregated tracker response, not one Roblox request per card.

## Persistence and scheduled discovery

[`netlify/functions/lib/featured-tracker.mjs`](netlify/functions/lib/featured-tracker.mjs) stores snapshots, candidate discoveries, source check results, and status-change observations in Netlify Blobs with strong consistency. Observations record when this tracker saw a change; they do not claim that timestamp is when Roblox changed the item. Imported historical notes keep their own source and date.

[`netlify/functions/featured-items-scan.mjs`](netlify/functions/featured-items-scan.mjs) is a Netlify Scheduled Function that scans the configured announcement pages and refreshes catalog facts every 30 minutes (UTC). Scheduled functions run only on published deploys, so deploy the site through a Netlify build that includes the functions and install the declared dependency. A drag-and-drop static-only deploy of `dist` will not deploy these serverless functions or the scheduler.

No Roblox API key or visitor credentials are required for these public catalog lookups. Netlify Blobs and Functions use the published site's Netlify runtime. No app-specific environment variable or admin login is configured by this project.

## Build and deploy

Netlify is configured in [`netlify.toml`](netlify.toml) to run `node scripts/build.mjs`, publish `dist`, and deploy functions from `netlify/functions`. Netlify installs `@netlify/blobs` from [`package.json`](package.json).

For local output generation:

```powershell
npm install
npm run build
```

For the complete tracker, connect the project to a Git repository in Netlify or deploy with Netlify CLI so the build command, dependency install, functions, and scheduled function are included. After publishing, open **Featured Items Sale** once and check the visible catalog/source timestamps and errors. Netlify's scheduled function log is the place to inspect recurring scan failures.

## Deployment changes

- `data/featured-items.json`: initial confirmed data, source list, endpoints, and sourced historical facts.
- `netlify/functions/featured-items.mjs`: aggregated visitor endpoint.
- `netlify/functions/featured-items-scan.mjs`: scheduled source/catalog scan.
- `netlify/functions/lib/featured-tracker.mjs`: catalog normalization, source scans, durable state, and history.
- `featured-items.js`, `index.html`, `styles.css`, `app.js`: responsive visitor interface and reveal navigation.
- `scripts/build.mjs`, `package.json`, `netlify.toml`: build and deployment wiring.
