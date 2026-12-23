const taskBadges = Object.freeze({
  'game-01': '491056967211274',
  'game-02': '54561314143347',
  'game-03': '105332501206894',
  'game-04': '4074697343767010',
  'game-05': '4063526043902100',
  'game-06': '1553525921230096',
  'game-07': '4324461726513786',
  'game-08': '2435351337095301',
  'game-09': '4028155095116150',
  'game-10': '2409676505889604',
  'game-11': '3563171839952548',
  'game-12': '809893746887735',
  'game-13': '3454381992585779',
  'game-14': '420046184979012',
  'game-15': '2942979486197394',
  'game-16': '2294121616575680',
  'game-17': '45361759079869',
  'game-18': '2689258810055952',
  'game-19': '3028724184702738',
  'game-20': '233296233255480',
  'game-21': '2461617012201191',
  'game-22': '2909661780015839',
  'game-23': '1222375529113673',
  'game-24': '3576972892198586',
  'game-25': '886719854852962',
  'game-26': '957768563013093',
  'game-27': '349238953800913',
  'game-28': '249033022998478',
  'game-29': '3626082029467429'
});

const responseHeaders = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}

async function fetchRoblox(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    throw new Error('Roblox returned an unreadable response.');
  }
}

export default async function robloxBadges(request) {
  if (request.method !== 'POST') {
    return jsonResponse(405, { code: 'method-not-allowed', message: 'Use POST.' });
  }

  const apiKey = process.env.ROBLOX_OPEN_CLOUD_API_KEY;
  if (!apiKey) {
    return jsonResponse(503, {
      code: 'checker-not-configured',
      message: 'Set ROBLOX_OPEN_CLOUD_API_KEY in Netlify to enable badge checks.'
    });
  }

  let username;
  try {
    const body = await request.json();
    username = typeof body.username === 'string' ? body.username.trim() : '';
  } catch {
    return jsonResponse(400, { code: 'invalid-request', message: 'A Roblox username is required.' });
  }

  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
    return jsonResponse(400, { code: 'invalid-username', message: 'Enter a valid Roblox username.' });
  }

  try {
    const usernameResponse = await fetchRoblox('https://users.roblox.com/v1/usernames/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usernames: [username], excludeBannedUsers: true })
    });

    if (usernameResponse.status === 429) {
      return jsonResponse(429, { code: 'rate-limited', message: 'Roblox username lookup was rate limited.' });
    }
    if (!usernameResponse.ok) {
      return jsonResponse(502, { code: 'roblox-unavailable', message: 'Roblox username lookup is unavailable.' });
    }

    const usernameData = await readJson(usernameResponse);
    const user = Array.isArray(usernameData.data) ? usernameData.data[0] : null;
    if (!user || !Number.isSafeInteger(user.id)) {
      return jsonResponse(404, { code: 'username-not-found', message: 'No Roblox user matched that username.' });
    }

    const visibilityResponse = await fetchRoblox(
      `https://inventory.roblox.com/v1/users/${user.id}/can-view-inventory`,
      { headers: { 'x-api-key': apiKey } }
    );
    if (visibilityResponse.status === 429) {
      return jsonResponse(429, { code: 'rate-limited', message: 'Roblox inventory lookup was rate limited.' });
    }
    if (!visibilityResponse.ok) {
      return jsonResponse(502, { code: 'roblox-unavailable', message: 'Roblox inventory visibility could not be checked.' });
    }
    const visibility = await readJson(visibilityResponse);
    if (visibility.canView === false) {
      return jsonResponse(403, { code: 'private-inventory', message: 'This Roblox user has a private inventory.' });
    }
    if (visibility.canView !== true) {
      return jsonResponse(502, { code: 'roblox-unavailable', message: 'Roblox returned an unknown inventory visibility state.' });
    }

    const badgeIds = Object.values(taskBadges);
    const inventoryUrl = new URL(`https://apis.roblox.com/cloud/v2/users/${user.id}/inventory-items`);
    inventoryUrl.searchParams.set('filter', `badgeIds=${badgeIds.join(',')}`);
    inventoryUrl.searchParams.set('maxPageSize', '100');

    const ownedBadgeIds = new Set();
    let pageCount = 0;
    while (true) {
      pageCount += 1;
      if (pageCount > 5) {
        return jsonResponse(502, { code: 'roblox-unavailable', message: 'Roblox badge results exceeded the supported page limit.' });
      }
      const inventoryResponse = await fetchRoblox(inventoryUrl, {
        headers: { 'x-api-key': apiKey }
      });
      if (inventoryResponse.status === 429) {
        return jsonResponse(429, { code: 'rate-limited', message: 'Roblox badge lookup was rate limited.' });
      }
      if (inventoryResponse.status === 401 || inventoryResponse.status === 403) {
        return jsonResponse(502, { code: 'inventory-permission', message: 'The Open Cloud API key lacks inventory read permission or was rejected.' });
      }
      if (!inventoryResponse.ok) {
        return jsonResponse(502, { code: 'roblox-unavailable', message: 'Roblox badge lookup is temporarily unavailable.' });
      }

      const inventory = await readJson(inventoryResponse);
      if (!Array.isArray(inventory.inventoryItems)) {
        return jsonResponse(502, { code: 'roblox-unavailable', message: 'Roblox returned an invalid inventory response.' });
      }
      for (const item of inventory.inventoryItems) {
        const assetId = item?.assetDetails?.assetId;
        if (assetId !== undefined) ownedBadgeIds.add(String(assetId));
      }

      if (!inventory.nextPageToken || inventory.inventoryItems.length === 0) break;
      inventoryUrl.searchParams.set('pageToken', inventory.nextPageToken);
    }

    const results = Object.fromEntries(Object.entries(taskBadges).map(([taskId, badgeId]) => [
      taskId,
      ownedBadgeIds.has(badgeId)
    ]));

    return jsonResponse(200, {
      username: user.name,
      userId: user.id,
      results
    });
  } catch (error) {
    const timeout = error?.name === 'AbortError';
    return jsonResponse(502, {
      code: 'roblox-unavailable',
      message: timeout ? 'Roblox took too long to respond.' : 'Roblox badge lookup failed.'
    });
  }
}
