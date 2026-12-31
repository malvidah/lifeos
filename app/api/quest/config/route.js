// Public client settings for the static Quest page (the anon key is public by design).
export const dynamic = 'force-dynamic';
// Email sign-in needs Supabase to have its own email sender (Authentication > Emails > SMTP).
// Until then it only shows at /?email, for testing. Then set this to true.
const EMAIL_SIGN_IN = false;
export function GET() {
  const q = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, email: EMAIL_SIGN_IN };
  return new Response(`window.__QUEST=${JSON.stringify(q)};`, { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } });
}
