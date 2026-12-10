import { CheckCircle2 } from 'lucide-react';
import { useSubscription } from '@/lib/queries';
import { useNow } from '@/lib/hooks';
import { useBusiness } from '@/store/session';
import { formatINR, fmtDay } from '@/lib/format';
import { SUPPORT_EMAIL } from '@/lib/config';
import { describeLeft, fmtDateTime, msLeft, planName, stateLabel, statePill } from '@/lib/license';
import { LoadError } from '@/components/QueryState';

// Every plan has every feature; plans differ only in how long they last and their price.
const FEATURES = [
  'GST sales invoices and purchase bills',
  'Payments in and out, expenses',
  'Inventory with stock movements',
  'Credit notes for returns',
  'Party ledgers and statements',
  'GST summary, Profit & Loss and reports',
  'Print, PDF and Excel export',
];

const DURATION: Record<string, string> = { trial: '3 days', pro_2y: '2 years', pro_3y: '3 years' };

export default function Subscription() {
  const { userId, businessId, isOwner, email } = useBusiness();
  const q = useSubscription(userId, businessId);
  const now = useNow();
  const s = q.data;

  if (q.isError) return <div className="card p-3"><LoadError error={q.error} onRetry={() => q.refetch()} /></div>;
  if (!s) return <div className="card"><p className="px-4 py-8 text-center text-sm text-slate-500">Loading…</p></div>;

  const trialLeft = msLeft(s.trialEndsAt, s.serverTime, q.dataUpdatedAt, now);
  const paidLeft = msLeft(s.paidUntil, s.serverTime, q.dataUpdatedAt, now);
  const anyPrice = s.plans.some((p) => p.priceInr != null);
  const businessLocked = s.businessState != null && s.businessState !== 'pro' && s.businessState !== 'trial';
  const mailto = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('KARVEX Pro plan')}&body=${encodeURIComponent(
    `Registered email: ${email}\nPlan: \nPayment reference (UPI UTR / bank ref): \nAmount paid: \nDate paid: `)}`;

  return (
    <div className="space-y-4">
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Your plan</h3>
            <p className="text-xs text-slate-500">Plan of the account {email}</p>
          </div>
          <span className={`pill ${statePill[s.state]}`}>{stateLabel[s.state]}</span>
        </div>
        <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          {s.state === 'trial' && s.trialEndsAt && (
            <>
              <div><p className="stat-label">Trial ends</p><p className="font-semibold text-slate-900">{fmtDateTime(s.trialEndsAt)}</p></div>
              <div><p className="stat-label">Time remaining</p><p className="font-semibold text-slate-900">{describeLeft(trialLeft)}</p></div>
            </>
          )}
          {s.paidUntil && (
            <>
              <div><p className="stat-label">Plan</p><p className="font-semibold text-slate-900">{planName(s, s.plan) || 'Pro'}</p></div>
              <div>
                <p className="stat-label">{s.state === 'pro' ? 'Valid until' : 'Ended on'}</p>
                <p className="font-semibold text-slate-900">{fmtDateTime(s.paidUntil)}</p>
              </div>
              {s.state === 'pro' && <div><p className="stat-label">Time remaining</p><p className="font-semibold text-slate-900">{describeLeft(paidLeft)}</p></div>}
            </>
          )}
          {s.state === 'expired' && !s.paidUntil && s.trialEndsAt && (
            <div><p className="stat-label">Trial ended</p><p className="font-semibold text-slate-900">{fmtDateTime(s.trialEndsAt)}</p></div>
          )}
          {s.state === 'none' && (
            <p className="sm:col-span-3 text-slate-600">
              {isOwner ? 'This account has no active plan.' : 'You use this business under its owner\'s plan.'}
            </p>
          )}
        </div>
        {(s.state === 'expired' || s.state === 'suspended' || businessLocked) && (
          <p className="mx-4 mb-4 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-sm px-3 py-2">
            {s.state === 'suspended'
              ? `This account is suspended. Your records are kept and can still be viewed and exported. Contact ${SUPPORT_EMAIL}.`
              : 'New invoices, payments, expenses and stock changes need an active plan. Your records are safe: you can still view, print and export them. Renew to continue.'}
          </p>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Plans</h3>
            <p className="text-xs text-slate-500">Every plan includes every feature. Plans differ only in how long they last.</p>
          </div>
        </div>
        <div className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
          {s.plans.map((p) => (
            <div key={p.code} className={`rounded-lg border p-4 ${s.plan === p.code && s.state === 'pro' ? 'border-brand-500' : 'border-slate-200'}`}>
              <p className="text-sm font-semibold text-slate-900">{p.code === 'trial' ? 'Free Trial — 3 days' : p.name}</p>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {p.code === 'trial' ? 'Free' : p.priceInr != null ? formatINR(p.priceInr) : <span className="text-sm font-medium text-slate-500">Price to be announced</span>}
              </p>
              <p className="text-xs text-slate-500">{p.code === 'trial' ? 'Once per account' : `One payment for ${DURATION[p.code]}`}</p>
              <ul className="mt-3 space-y-1.5">
                {FEATURES.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-xs text-slate-600"><CheckCircle2 className="h-3.5 w-3.5 mt-0.5 text-emerald-600 shrink-0" />{f}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="px-4 pb-4 text-sm text-slate-600 space-y-1">
          <p className="font-semibold text-slate-800">How to buy or renew</p>
          {anyPrice ? (
            <p>
              Pay by UPI or bank transfer, then email <a className="text-brand-700 hover:underline" href={mailto}>{SUPPORT_EMAIL}</a> from
              {' '}{email} with the plan and the payment reference. We activate the plan after confirming the payment. Renewing
              early adds the new period after your current one. Your records are never changed by a renewal.
            </p>
          ) : (
            <p>
              Prices are not published yet. To buy a plan, email <a className="text-brand-700 hover:underline" href={mailto}>{SUPPORT_EMAIL}</a>.
            </p>
          )}
        </div>
      </div>

      {s.payments.length > 0 && (
        <div className="card overflow-hidden">
          <div className="card-header"><h3 className="card-title">Plan payments</h3></div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Paid on</th><th>Plan</th><th className="text-right">Amount</th><th>From</th><th>Until</th></tr></thead>
              <tbody>
                {s.payments.map((p) => (
                  <tr key={`${p.startsAt}-${p.expiresAt}`}>
                    <td className="whitespace-nowrap">{fmtDay(p.paymentDate)}</td>
                    <td>{planName(s, p.plan)}</td>
                    <td className="text-right">{formatINR(p.amountInr)}</td>
                    <td className="whitespace-nowrap">{fmtDateTime(p.startsAt)}</td>
                    <td className="whitespace-nowrap">{fmtDateTime(p.expiresAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
