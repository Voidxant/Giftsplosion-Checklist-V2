export default function time() {
  return new Response(JSON.stringify({ now: Date.now() }), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    }
  });
}
