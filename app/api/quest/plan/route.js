import { withAuth, getServiceClient } from '../../_lib/auth.js';
import { isPremium } from '../../_lib/tier.js';
import { premiumOf, stripe, syncSubscription } from '../../_lib/plan.js';

// Quest Premium: photos and food estimates, the two things that cost money per person.
const IDS = { monthly: () => process.env.STRIPE_PRICE_ID_MONTHLY, yearly: () => process.env.STRIPE_PRICE_ID_YEARLY };
const HOME = 'https://www.questquestquest.app';
let prices = null, at = 0;
async function priceList() {
  if (prices && Date.now() - at < 3600e3) return prices;
  const out = {};
  if (process.env.STRIPE_SECRET_KEY) for (const k in IDS) if (IDS[k]()) try {
    const p = await stripe().prices.retrieve(IDS[k]());
    if (p.active) out[k] = { amount: p.unit_amount, currency: p.currency };
  } catch {}
  if (Object.keys(out).length) { prices = out; at = Date.now(); }
  return out;
}
export const GET = withAuth(async (req, { supabase, user }) => {
  const [{ premium: p }, list] = await Promise.all([premiumOf(supabase, user.id), priceList()]);
  // `ready`: there is something to buy. Until then nothing is locked.
  return Response.json({ ready: !!Object.keys(list).length, premium: p?.active === true, plan: p?.plan || null, manage: !!p?.stripeCustomerId, prices: list });
});

export const POST = withAuth(async (req, { supabase, user }) => {
  const { op, plan, session, native } = await req.json().catch(() => ({}));
  if (!process.env.STRIPE_SECRET_KEY) return Response.json({ error: 'Premium isn’t available yet.' }, { status: 503 });
  const { premium: has } = await premiumOf(supabase, user.id);
  if (op === 'checkout') {
    if (has?.active) return Response.json({ error: 'You already have Premium.' }, { status: 409 });
    const price = IDS[plan]?.();
    if (!price) return Response.json({ error: 'That plan isn’t available.' }, { status: 400 });
    const back = native ? `${HOME}/quest/premium.html` : `${HOME}/`;
    const s = await stripe().checkout.sessions.create({
      mode: 'subscription', allow_promotion_codes: true, client_reference_id: user.id,
      ...(has?.stripeCustomerId ? { customer: has.stripeCustomerId } : { customer_email: user.email }),
      line_items: [{ price, quantity: 1 }],
      metadata: { userId: user.id, plan }, subscription_data: { metadata: { userId: user.id } },
      success_url: `${back}?premium={CHECKOUT_SESSION_ID}`, cancel_url: native ? `${back}?cancelled` : back,
    });
    return Response.json({ url: s.url });
  }
  // Back from paying: check with Stripe straight away rather than waiting for its message
  if (op === 'done') {
    const s = await stripe().checkout.sessions.retrieve(String(session || ''));
    if (s.client_reference_id !== user.id) return Response.json({ error: 'Not your purchase.' }, { status: 403 });
    if (s.status === 'complete' && s.subscription) await syncSubscription(getServiceClient(), typeof s.subscription === 'string' ? s.subscription : s.subscription.id, user.id);
    return Response.json({ premium: await isPremium(supabase, user.id) });
  }
  if (op === 'manage') {
    if (!has?.stripeCustomerId) return Response.json({ error: 'There’s no subscription on this account.' }, { status: 404 });
    const p = await stripe().billingPortal.sessions.create({ customer: has.stripeCustomerId, return_url: HOME + '/' });
    return Response.json({ url: p.url });
  }
  return Response.json({ error: 'unknown' }, { status: 400 });
});
