'use strict';
Object.defineProperty(exports, '__esModule', { value: true });
exports.StripeEventDigest = void 0;

const ZERO_DECIMAL = new Set(['bif','clp','djf','gnf','jpy','kmf','krw','mga','pyg','rwf','ugx','vnd','vuv','xaf','xof','xpf']);

function major(amount, currency) {
  if (amount === undefined || amount === null || isNaN(Number(amount))) return null;
  const c = String(currency || '').toLowerCase();
  return ZERO_DECIMAL.has(c) ? Number(amount) : Number(amount) / 100;
}

function fmt(amount, currency) {
  if (amount === null || amount === undefined) return '';
  const c = String(currency || '').toUpperCase();
  const d = ZERO_DECIMAL.has(c.toLowerCase()) ? 0 : 2;
  return (amount < 0 ? '-' : '') + Math.abs(amount).toFixed(d) + (c ? ' ' + c : '');
}

function monthlyFactor(interval, count) {
  const n = Number(count) || 1;
  switch (interval) {
    case 'day': return 365 / 12 / n;
    case 'week': return 52 / 12 / n;
    case 'month': return 1 / n;
    case 'year': return 1 / 12 / n;
    default: return 0;
  }
}

function itemMonthly(item) {
  if (!item) return 0;
  const price = item.price || item.plan || {};
  const rec = price.recurring || (price.interval ? { interval: price.interval, interval_count: price.interval_count } : null);
  if (!rec) return 0;
  const unit = price.unit_amount !== undefined && price.unit_amount !== null ? price.unit_amount : price.amount;
  const q = item.quantity === undefined || item.quantity === null ? 1 : item.quantity;
  return (Number(unit) || 0) * q * monthlyFactor(rec.interval, rec.interval_count);
}

function subMonthly(sub) {
  if (!sub) return 0;
  if (sub.items && Array.isArray(sub.items.data) && sub.items.data.length) {
    return sub.items.data.reduce((s, it) => s + itemMonthly(it), 0);
  }
  if (sub.plan) return itemMonthly({ plan: sub.plan, quantity: sub.quantity });
  return 0;
}

function previousMonthly(sub, prev) {
  if (!prev) return null;
  if (prev.items && Array.isArray(prev.items.data)) {
    return prev.items.data.reduce((s, it) => s + itemMonthly(it), 0);
  }
  if (prev.plan || prev.quantity !== undefined) {
    const plan = prev.plan || sub.plan || (sub.items && sub.items.data && sub.items.data[0] && (sub.items.data[0].price || sub.items.data[0].plan));
    const q = prev.quantity !== undefined ? prev.quantity : sub.quantity;
    return itemMonthly({ plan, quantity: q });
  }
  return null;
}

function currencyOf(o) {
  if (!o) return '';
  if (o.currency) return o.currency;
  const it = o.items && o.items.data && o.items.data[0];
  const p = it && (it.price || it.plan);
  return (p && p.currency) || (o.plan && o.plan.currency) || '';
}

function emailOf(o) {
  if (!o) return '';
  return o.customer_email || (o.customer_details && o.customer_details.email) || o.receipt_email || o.email || (o.billing_details && o.billing_details.email) || '';
}

function customerOf(o) {
  if (!o) return '';
  if (o.object === 'customer') return o.id;
  return typeof o.customer === 'string' ? o.customer : (o.customer && o.customer.id) || '';
}

function round2(n) { return Math.round(n * 100) / 100; }

function digest(event) {
  if (!event || typeof event !== 'object' || !event.type || !event.data) {
    return { category: 'not_a_stripe_event', severity: 'info', summary: 'Input is not a Stripe event object' };
  }
  const o = event.data.object || {};
  const prev = event.data.previous_attributes || null;
  const type = event.type;
  const cur = currencyOf(o);
  let category = 'other';
  let severity = 'info';
  let amountMinor = null;
  let mrr = null;
  let mrrDelta = 0;

  if (type.startsWith('customer.subscription.')) {
    mrr = subMonthly(o);
    if (type === 'customer.subscription.created') {
      if (o.status === 'trialing') { category = 'trial_started'; mrrDelta = 0; }
      else { category = 'new_subscription'; severity = 'good'; mrrDelta = mrr; }
    } else if (type === 'customer.subscription.deleted') {
      category = 'churn'; severity = 'bad'; mrrDelta = o.status === 'trialing' ? 0 : -mrr;
    } else if (type === 'customer.subscription.trial_will_end') {
      category = 'trial_ending'; severity = 'warn';
    } else if (type === 'customer.subscription.updated') {
      const old = previousMonthly(o, prev);
      if (prev && prev.status === 'trialing' && o.status === 'active') {
        category = 'trial_converted'; severity = 'good'; mrrDelta = mrr;
      } else if (prev && prev.cancel_at_period_end === false && o.cancel_at_period_end === true) {
        category = 'cancel_scheduled'; severity = 'warn';
      } else if (prev && prev.cancel_at_period_end === true && o.cancel_at_period_end === false) {
        category = 'cancel_reverted'; severity = 'good';
      } else if (prev && prev.status && o.status === 'past_due') {
        category = 'past_due'; severity = 'bad';
      } else if (old !== null && old !== mrr) {
        mrrDelta = mrr - old;
        category = mrrDelta > 0 ? 'upgrade' : 'downgrade';
        severity = mrrDelta > 0 ? 'good' : 'warn';
      } else {
        category = 'subscription_updated';
      }
    }
  } else if (type === 'invoice.payment_failed') {
    category = 'payment_failed'; severity = 'bad'; amountMinor = o.amount_due;
  } else if (type === 'invoice.paid' || type === 'invoice.payment_succeeded') {
    category = 'payment'; severity = 'good'; amountMinor = o.amount_paid;
  } else if (type === 'charge.refunded') {
    category = 'refund'; severity = 'warn'; amountMinor = o.amount_refunded;
  } else if (type === 'charge.dispute.created') {
    category = 'dispute'; severity = 'bad'; amountMinor = o.amount;
  } else if (type === 'charge.failed' || type === 'payment_intent.payment_failed') {
    category = 'payment_failed'; severity = 'bad'; amountMinor = o.amount;
  } else if (type === 'checkout.session.completed') {
    category = 'checkout_completed'; severity = 'good'; amountMinor = o.amount_total;
  } else if (type === 'customer.created') {
    category = 'new_customer'; severity = 'good';
  }

  const amount = major(amountMinor, cur);
  const mrrMajor = mrr === null ? null : round2(major(mrr, cur));
  const deltaMajor = round2(major(mrrDelta, cur) || 0);
  const email = emailOf(o);
  const who = email || customerOf(o) || o.id || '';
  const label = category.replace(/_/g, ' ');
  let summary = label.charAt(0).toUpperCase() + label.slice(1);
  if (who) summary += ' — ' + who;
  if (amount !== null) summary += ' — ' + fmt(amount, cur);
  if (deltaMajor) summary += ' — MRR ' + (deltaMajor > 0 ? '+' : '') + fmt(deltaMajor, cur);
  if (event.livemode === false) summary += ' (test mode)';
  return {
    event_id: event.id || '',
    type,
    category,
    severity,
    customer: customerOf(o),
    email,
    amount,
    currency: String(cur || '').toUpperCase(),
    mrr_monthly: mrrMajor,
    mrr_delta: deltaMajor,
    livemode: event.livemode !== false,
    created: event.created ? new Date(event.created * 1000).toISOString() : '',
    summary,
  };
}

class StripeEventDigest {
  constructor() {
    this.description = {
      displayName: 'Stripe Event Digest',
      name: 'stripeEventDigest',
      icon: 'file:stripeEventDigest.svg',
      group: ['transform'],
      version: 1,
      subtitle: '={{"MRR + category"}}',
      description: 'Turn raw Stripe webhook events into a category (new subscription, upgrade, downgrade, churn, failed payment, refund, dispute), MRR change and a one-line summary for Slack or Sheets',
      defaults: { name: 'Stripe Event Digest' },
      inputs: ['main'],
      outputs: ['main'],
      properties: [
        {
          displayName: 'Event Field',
          name: 'eventField',
          type: 'string',
          default: '',
          placeholder: 'body',
          description: 'Path to the Stripe event in the incoming item. Leave empty to auto-detect (item itself, or "body" from a Webhook node).',
        },
        {
          displayName: 'Only Categories',
          name: 'onlyCategories',
          type: 'multiOptions',
          default: [],
          description: 'Keep only these categories. Leave empty to keep all.',
          options: [
            { name: 'Cancel Scheduled', value: 'cancel_scheduled' },
            { name: 'Checkout Completed', value: 'checkout_completed' },
            { name: 'Churn', value: 'churn' },
            { name: 'Dispute', value: 'dispute' },
            { name: 'Downgrade', value: 'downgrade' },
            { name: 'New Customer', value: 'new_customer' },
            { name: 'New Subscription', value: 'new_subscription' },
            { name: 'Past Due', value: 'past_due' },
            { name: 'Payment', value: 'payment' },
            { name: 'Payment Failed', value: 'payment_failed' },
            { name: 'Refund', value: 'refund' },
            { name: 'Trial Converted', value: 'trial_converted' },
            { name: 'Trial Ending', value: 'trial_ending' },
            { name: 'Trial Started', value: 'trial_started' },
            { name: 'Upgrade', value: 'upgrade' },
          ],
        },
        {
          displayName: 'Keep Original Event',
          name: 'keepOriginal',
          type: 'boolean',
          default: false,
          description: 'Whether to include the original event under "event"',
        },
      ],
    };
  }

  async execute() {
    const items = this.getInputData();
    const out = [];
    for (let i = 0; i < items.length; i++) {
      const field = String(this.getNodeParameter('eventField', i, '') || '').trim();
      const only = this.getNodeParameter('onlyCategories', i, []) || [];
      const keep = this.getNodeParameter('keepOriginal', i, false);
      const j = items[i].json || {};
      let ev = j;
      if (field) {
        ev = field.split('.').reduce((a, k) => (a && typeof a === 'object' ? a[k] : undefined), j);
      } else if (!j.type && j.body && typeof j.body === 'object') {
        ev = j.body;
      }
      const d = digest(ev);
      if (only.length && !only.includes(d.category)) continue;
      if (keep) d.event = ev;
      out.push({ json: d, pairedItem: { item: i } });
    }
    return [out];
  }
}

exports.StripeEventDigest = StripeEventDigest;
exports.digest = digest;
