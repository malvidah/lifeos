// Public client settings for the static Quest page (the anon key is public by design).
export const dynamic = 'force-dynamic';
export function GET() {
  const q = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
  return new Response(`window.__QUEST=${JSON.stringify(q)};`, { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } });
}
