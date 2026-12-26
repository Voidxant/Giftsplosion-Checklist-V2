import { getTrackerSnapshot, publicResponse } from './lib/featured-tracker.mjs';

export default async function featuredItems(request) {
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', 'Allow': 'GET', 'Cache-Control': 'no-store' }
    });
  }
  try {
    const url = new URL(request.url);
    const state = await getTrackerSnapshot({ force: url.searchParams.get('refresh') === '1' });
    return new Response(JSON.stringify(publicResponse(state)), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  } catch (error) {
    console.error('Featured Items tracker request failed', error);
    return new Response(JSON.stringify({ error: 'The Featured Items tracker is temporarily unavailable.' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }
}
