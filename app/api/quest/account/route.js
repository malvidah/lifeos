import { createPrivateKey, sign } from 'node:crypto';
import { withAuth, getServiceClient } from '../../_lib/auth.js';
import { premiumOf, stripe } from '../../_lib/plan.js';

// Deletes the account and everything in it. There is no undo, so it stops before the account itself if anything that
// would be left behind (a running subscription, files) couldn't be removed.
const B64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

// Apple asks apps to hand back the sign-in permission as well. Needs APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY and APPLE_BUNDLE_ID.
async function revokeApple(code) {
  const { APPLE_TEAM_ID: iss, APPLE_KEY_ID: kid, APPLE_PRIVATE_KEY: pem, APPLE_BUNDLE_ID: sub } = process.env;
  if (!code || !iss || !kid || !pem || !sub) return false;
  const now = Math.floor(Date.now() / 1000), head = B64({ alg: 'ES256', kid }) + '.' + B64({ iss, iat: now, exp: now + 300, aud: 'https://appleid.apple.com', sub });
  const secret = head + '.' + sign('sha256', Buffer.from(head), { key: createPrivateKey(pem.replace(/\\n/g, '\n')), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  const ask = (path, body) => fetch('https://appleid.apple.com/auth/' + path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: sub, client_secret: secret, ...body }) });
  const t = await (await ask('token', { grant_type: 'authorization_code', code })).json();
  if (!t.refresh_token) return false;
  return (await ask('revoke', { token: t.refresh_token, token_type_hint: 'refresh_token' })).ok;
}
// every file under a folder, however deep
async function files(db, bucket, dir) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.storage.from(bucket).list(dir, { limit: 1000, offset });
    if (error) throw error;
    for (const f of data) out.push(...(f.id ? [`${dir}/${f.name}`] : await files(db, bucket, `${dir}/${f.name}`)));
    if (data.length < 1000) return out;
  }
}

export const DELETE = withAuth(async (req, { user }) => {
  const { confirm, appleCode } = await req.json().catch(() => ({}));
  if (confirm !== 'delete') return Response.json({ error: 'not confirmed' }, { status: 400 });
  const db = getServiceClient(), uid = user.id;

  const sub = (await premiumOf(db, uid)).premium?.stripeSubscriptionId;
  if (sub) try { await stripe().subscriptions.cancel(sub); }
  catch (e) { if (e?.code !== 'resource_missing' && !/cancel+ed/i.test(e?.message || '')) return Response.json({ error: 'Your subscription couldn’t be cancelled just now, so nothing was deleted. Try again in a minute.' }, { status: 502 }); }

  await revokeApple(appleCode).catch(() => {});

  for (const bucket of ['quest-photos', 'journal-images']) {
    const all = await files(db, bucket, uid);
    for (let i = 0; i < all.length; i += 500) { const { error } = await db.storage.from(bucket).remove(all.slice(i, i + 500)); if (error) throw error; }
  }
  // these three don't clear themselves when an account goes
  for (const t of ['habit_completions', 'goals', 'feedback']) { const { error } = await db.from(t).delete().eq('user_id', uid); if (error && error.code !== 'PGRST205' && error.code !== '42P01') throw error; }
  const { error } = await db.auth.admin.deleteUser(uid); // every other table follows
  if (error) throw error;
  return Response.json({ ok: true });
});
