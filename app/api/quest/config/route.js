// Public client settings for the static Quest page (the anon key is public by design).
export const dynamic = 'force-dynamic';
// Email sign-in: needs Supabase's own email sender (Resend, set up Dec 2026). Set to false to hide it.
const EMAIL_SIGN_IN = true;
export function GET() {
  const q = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, email: EMAIL_SIGN_IN };
  return new Response(`window.__QUEST=${JSON.stringify(q)};`, { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } });
}
