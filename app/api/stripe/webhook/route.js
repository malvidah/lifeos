import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';
import { syncSubscription } from '../../_lib/plan.js';

export async function POST(request) {
  const sig = request.headers.get('stripe-signature');
  const body = await request.text();

  let event;
  try {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (e) {
    return Response.json({ error: `Webhook error: ${e.message}` }, { status: 400 });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  // Anything that can change a subscription: read it afresh and write down what it says. An error here makes Stripe try again.
  const about = event.data.object, paid = event.type === 'checkout.session.completed';
  const sub = event.type.startsWith('customer.subscription.') ? about.id
    : paid || event.type === 'invoice.paid' || event.type === 'invoice.payment_failed' ? about.subscription || about.parent?.subscription_details?.subscription : null;
  if (sub) try { await syncSubscription(supabase, sub.id || sub, paid ? about.client_reference_id || about.metadata?.userId : undefined); }
  catch (e) { console.error('[stripe]', event.type, e); return Response.json({ error: 'plan not saved' }, { status: 500 }); }

  return Response.json({ received: true });
}
