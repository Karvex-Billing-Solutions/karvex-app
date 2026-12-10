import { useSubscription } from '@/lib/queries';
import { useNow } from '@/lib/hooks';
import { useBusiness } from '@/store/session';
import { SUPPORT_EMAIL } from '@/lib/config';
import { daysLeft, describeLeft, fmtDateTime, msLeft } from '@/lib/license';

/** One quiet line above the page: trial time left, a plan ending soon, or why records are read-only. */
export default function LicenseNotice({ onPlans }: { onPlans: () => void }) {
  const { userId, businessId, isOwner } = useBusiness();
  const q = useSubscription(userId, businessId);
  const now = useNow();
  const s = q.data;
  if (!s) return null;

  const link = <button type="button" onClick={onPlans} className="font-medium underline underline-offset-2">View plans</button>;
  const bar = (tone: 'info' | 'warn', body: React.ReactNode) => (
    <div role="status" className={`no-print mb-4 rounded-md border px-3 py-2 text-sm flex flex-wrap items-center gap-x-2 gap-y-1 ${
      tone === 'warn' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-sky-50 border-sky-200 text-sky-900'}`}>
      {body}
    </div>
  );

  const biz = s.businessState;
  if (biz === 'suspended') {
    return bar('warn', <span>This account is suspended, so records cannot be changed. You can still view and export them. Contact {SUPPORT_EMAIL}.</span>);
  }
  if (biz && biz !== 'pro' && biz !== 'trial') {
    return bar('warn', isOwner
      ? <><span>Your KARVEX plan has ended. Your records are safe and you can still view, print and export them. Renew to create or change records.</span>{link}</>
      : <span>The owner's KARVEX plan for this business has ended, so records cannot be changed. You can still view, print and export them.</span>);
  }
  if (s.state === 'trial') {
    return bar('info', <><span>Free trial: {describeLeft(msLeft(s.trialEndsAt, s.serverTime, q.dataUpdatedAt, now))} (ends {fmtDateTime(s.trialEndsAt!)}).</span>{link}</>);
  }
  if (s.state === 'pro') {
    const left = msLeft(s.paidUntil, s.serverTime, q.dataUpdatedAt, now);
    if (daysLeft(left) < 30) return bar('info', <><span>Your Pro plan ends on {fmtDateTime(s.paidUntil!)}. Renew to continue without a break.</span>{link}</>);
  }
  return null;
}
