# Giftsplosion Checklist

A static Roblox Giftsplosion checklist and live countdown dashboard.

## Schedule

Edit `countdown-config.js` to change the Pacific dates, daily reset time, gift range, or concert reference and durations. Local timestamps use `YYYY-MM-DDTHH:mm:ss` in `America/Los_Angeles`. An explicit UTC offset can resolve a repeated daylight-saving hour.

Gift 6 starts at midnight Pacific on December 22, 2026. The reported concert start is 9 PM Pacific. Its reference is anchored to December 21, the previous evening. Any confirmed start at 9 PM gives the same hourly cycle. The concert reference marks the start of a 2-minute-20-second concert. The next concert begins 60 minutes later.

Set a schedule's `confirmed` value to `false` to show a provisional notice while its reference is being verified.

Countdowns derive from absolute time. The gift advances on Pacific calendar days until it reaches 15. The concert cycle repeats from its fixed reference even while the site is closed.

## Run locally

Open `index.html` directly, or serve the project with a local web server. Local previews use the device clock if the Netlify time function is unavailable.

## Publish on Netlify

Connect the repository to Netlify. The included `netlify.toml` builds the site with `node scripts/build.mjs`, publishes `dist`, and deploys the time function from `netlify/functions`. The function supplies server time for periodic clock synchronization.

For a local build, run `node scripts/build.mjs`. Publishing only the generated static files without the function uses the device clock fallback.

### Roblox badge checker

The checker uses Roblox's username lookup and Open Cloud Inventory APIs. In Netlify, add the environment variable `ROBLOX_OPEN_CLOUD_API_KEY` with a Roblox Open Cloud API key that has read access for the `user.inventory-item:read` permission. Keep the key in Netlify's environment settings; do not add it to this repository. The function also checks Roblox's inventory visibility endpoint and stops without changing results when the target inventory is private.

The task-to-badge mapping is server-side in `netlify/functions/roblox-badges.mjs`, so visitors cannot edit or submit mappings. The current partner quest badge IDs were matched to the 29-game table at [Giftsplosion Wiki: Partner experiences](https://giftsplosiongame.wiki/partner-games/).

Manual selections and checker preferences are saved in this browser's local storage. This project has no Google sign-in, so the saved checklist is scoped to the current browser and device.

## Tests

Run `node --test tests/countdowns.test.cjs` to check countdown boundaries, Pacific daylight-saving transitions, gift progression, and concert cycles.
