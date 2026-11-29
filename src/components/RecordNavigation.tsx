'use client';

import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState,
  type ComponentProps, type ReactNode,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getKSTDateStr } from '@/lib/dateUtils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogCancel, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type Leave = () => void;
const RecordNavigation = createContext<{
  setDirty: (dirty: boolean) => void;
  blockLeave: (resume: Leave) => boolean;
} | null>(null);

function warnBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

function sameRecordScreen(destination: URL) {
  const current = new URL(window.location.href);
  if (destination.origin !== current.origin || destination.pathname !== current.pathname) return false;
  const today = getKSTDateStr();
  return (destination.searchParams.get('date') || today) === (current.searchParams.get('date') || today);
}

// History traversal is separate from Next Link navigation. Older browsers may lack this API.
type TraversalEvent = Event & {
  navigationType: string;
  destination: { url: string; key: string; sameDocument: boolean };
  info?: unknown;
};
type BrowserNavigation = {
  addEventListener(type: 'navigate', listener: (event: TraversalEvent) => void): void;
  removeEventListener(type: 'navigate', listener: (event: TraversalEvent) => void): void;
  traverseTo(key: string, options: { info: unknown }): { finished: Promise<unknown> };
};

export function RecordNavigationProvider({ children }: { children: ReactNode }) {
  const dirty = useRef(false);
  const [pending, setPending] = useState<Leave | null>(null);
  const stayButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const setDirty = useCallback((next: boolean) => {
    dirty.current = next;
    if (next) window.addEventListener('beforeunload', warnBeforeUnload);
    else {
      window.removeEventListener('beforeunload', warnBeforeUnload);
      setPending(null);
    }
  }, []);

  const blockLeave = useCallback((resume: Leave) => {
    if (!dirty.current) return false;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    returnFocus.current = trigger;
    setPending(previous => previous ?? resume);
    return true;
  }, []);

  useEffect(() => {
    const navigation = (window as Window & { navigation?: BrowserNavigation }).navigation;
    if (!navigation) return;
    const approved = {};
    function onNavigate(event: TraversalEvent) {
      if (event.navigationType !== 'traverse' || !event.destination.sameDocument ||
          !event.cancelable || event.info === approved || sameRecordScreen(new URL(event.destination.url))) return;
      const key = event.destination.key;
      if (blockLeave(() => { void navigation?.traverseTo(key, { info: approved }).finished.catch(() => {}); })) {
        event.preventDefault();
      }
    }
    navigation.addEventListener('navigate', onNavigate);
    return () => navigation.removeEventListener('navigate', onNavigate);
  }, [blockLeave]);

  return (
    <RecordNavigation.Provider value={{ blockLeave, setDirty }}>
      {children}
      <Dialog open={pending !== null} onOpenChange={open => { if (!open) setPending(null); }}>
        <DialogContent initialFocus={stayButton} finalFocus={returnFocus}>
          <DialogHeader showCloseButton={false}>
            <DialogTitle>저장하지 않은 내용이 있어요</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <DialogDescription>지금 나가면 이번에 적거나 고친 내용이 사라져요.</DialogDescription>
          </DialogBody>
          <DialogFooter showCloseButton={false} className="flex-row justify-end max-sm:*:shrink max-sm:*:px-3 max-sm:*:tracking-normal max-sm:*:whitespace-normal max-sm:*:break-keep">
            <DialogCancel ref={stayButton}>계속 작성</DialogCancel>
            <Button type="button" onClick={() => {
              setPending(null);
              pending?.();
            }}>저장하지 않고 나가기</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </RecordNavigation.Provider>
  );
}

export function useRecordNavigation() {
  const guard = useContext(RecordNavigation);
  if (!guard) throw new Error('RecordNavigationProvider is required');
  return guard;
}

export function useUnsavedRecord(changed: boolean) {
  const { setDirty } = useRecordNavigation();
  useLayoutEffect(() => {
    if (!changed) return;
    setDirty(true);
    return () => setDirty(false);
  }, [changed, setDirty]);
}

export function RecordNavigationLink({ href, ...props }: Omit<ComponentProps<typeof Link>, 'href' | 'onNavigate'> & { href: string }) {
  const router = useRouter();
  const { blockLeave } = useRecordNavigation();
  return <Link {...props} href={href} onNavigate={event => {
    if (sameRecordScreen(new URL(href, window.location.href))) return;
    if (blockLeave(() => {
      if (props.replace) router.replace(href, { scroll: props.scroll });
      else router.push(href, { scroll: props.scroll });
    })) event.preventDefault();
  }} />;
}
