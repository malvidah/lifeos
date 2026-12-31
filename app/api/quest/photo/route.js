import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

// Quest photos are private: an <img> asks here, the sign-in cookie says who is asking,
// and storage only signs a short-lived link for files in that person's own folder.
export async function GET(request) {
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!/^[0-9a-f-]{36}\/[\w-]+\.(jpg|png|gif|webp)$/.test(id)) return new Response('Not found', { status: 404 });
  const store = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: { getAll: () => store.getAll(), setAll: l => { try { l.forEach(c => store.set(c.name, c.value, c.options)); } catch {} } },
  });
  const { data, error } = await supabase.storage.from('quest-photos').createSignedUrl(id, 3600);
  if (error || !data?.signedUrl) return new Response('Not found', { status: 404 });
  return new Response(null, { status: 302, headers: { Location: data.signedUrl } });
}
