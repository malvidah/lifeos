// Keeps the premium record (user_settings.data.premium) in step with Stripe. Stripe is always asked what is true now,
// so events that arrive late, twice or out of order do no harm.
import Stripe from 'stripe';

let client;
export const stripe = () => (client ||= new Stripe(process.env.STRIPE_SECRET_KEY));
const GOOD = ['active', 'trialing', 'past_due']; // past_due: Stripe is still retrying the card
const idOf = x => (typeof x === 'string' ? x : x?.id || null);

export async function premiumOf(db, userId) {
  const { data, error } = await db.from('user_settings').select('data').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return { all: data?.data || {}, premium: data?.data?.premium || null };
}
// Write down what a subscription says now. `db` is the service client.
export async function syncSubscription(db, subId, userId) {
  const sub = await stripe().subscriptions.retrieve(subId), customer = idOf(sub.customer);
  let uid = userId || sub.metadata?.userId;
  if (!uid) {
    const { data, error } = await db.from('user_settings').select('user_id').eq('data->premium->>stripeCustomerId', customer).limit(1);
    if (error) throw error;
    uid = data?.[0]?.user_id;
  }
  if (!uid) return null;
  const { all, premium: was } = await premiumOf(db, uid), active = GOOD.includes(sub.status);
  // an old subscription ending says nothing about a newer one, or about premium given by hand
  if (!active && was?.active && was.stripeSubscriptionId !== sub.id) return was;
  const premium = { ...was, active, plan: sub.items?.data?.[0]?.price?.recurring?.interval === 'year' ? 'yearly' : 'monthly',
    grantedAt: was?.active && was.grantedAt || new Date().toISOString(), stripeCustomerId: customer, stripeSubscriptionId: sub.id };
  if (active) delete premium.revokedAt; else premium.revokedAt = new Date().toISOString();
  const { error } = await db.from('user_settings').upsert({ user_id: uid, data: { ...all, premium } }, { onConflict: 'user_id' });
  if (error) throw error;
  return premium;
}
