'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { activityActions, type ActivityAction, type ActivityKind } from '@leek/contracts';

export function ListingActivity({ kind, listingId, className, children, enabled = true }: {
 kind: ActivityKind;
 listingId: string;
 className: string;
 children: ReactNode;
 enabled?: boolean;
}) {
 const lastView = useRef<string | null>(null);

 useEffect(() => {
  if (!enabled) return;
  const key = `${kind}:${listingId}`;
  function view() {
   if (document.visibilityState !== 'visible' || lastView.current === key) return;
   lastView.current = key;
   send(kind, listingId, 'view');
  }
  view();
  document.addEventListener('visibilitychange', view);
  return () => document.removeEventListener('visibilitychange', view);
 }, [kind, listingId, enabled]);

 function record(target: EventTarget, attribute: 'data-activity' | 'data-activity-change') {
  if (!enabled || !(target instanceof Element)) return;
  const action = target.closest(`[${attribute}]`)?.getAttribute(attribute) as ActivityAction | undefined;
  if (action && (activityActions[kind] as readonly ActivityAction[]).includes(action)) send(kind, listingId, action);
 }

 return <div className={className}
  onClickCapture={event => record(event.target, 'data-activity')}
  onAuxClickCapture={event => { if (event.button === 1) record(event.target, 'data-activity'); }}
  onChange={event => record(event.target, 'data-activity-change')}>
  {children}
 </div>;
}

function send(kind: ActivityKind, listingId: string, action: ActivityAction) {
 void fetch('/api/listing-activity', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, listingId, action }),
  keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer',
 }).catch(() => {});
}
