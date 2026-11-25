import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.js';
import Button from './Button.js';
import { Modal } from './primitives.js';

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */
export type ToastTone = 'success' | 'error' | 'info' | 'warning';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  title?: string;
}

interface FeedbackContextValue {
  toast: (message: string, tone?: ToastTone, title?: string) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
}

interface ConfirmOptions {
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

/** Infers the tone from legacy message text ("Error: ...") when none is supplied. */
function inferTone(message: string): ToastTone {
  if (/(error|failed|invalid|denied)/i.test(message)) return 'error';
  if (/(please|blocked|no consignment|has no)/i.test(message)) return 'warning';
  return 'success';
}

const TONE_STYLES: Record<ToastTone, { icon: string; iconCls: string; title: string }> = {
  success: { icon: 'check_circle', iconCls: 'text-success bg-success/10', title: 'Done' },
  error: { icon: 'error', iconCls: 'text-error bg-error/10', title: 'Something went wrong' },
  warning: { icon: 'warning', iconCls: 'text-warning bg-warning-dot/12', title: 'Heads up' },
  info: { icon: 'info', iconCls: 'text-primary bg-primary-soft', title: 'Notice' },
};

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const toast = useCallback(
    (message: string, tone?: ToastTone, title?: string) => {
      const id = ++idRef.current;
      const resolved = tone || inferTone(message);
      setToasts((t) => [...t.slice(-3), { id, message, tone: resolved, title }]);
      window.setTimeout(() => dismiss(id), resolved === 'error' ? 7000 : 4500);
    },
    [dismiss]
  );

  // Confirm dialog state
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = useCallback(
    (opts: ConfirmOptions) => new Promise<boolean>((resolve) => setConfirmState({ ...opts, resolve })),
    []
  );
  const closeConfirm = (value: boolean) => {
    confirmState?.resolve(value);
    setConfirmState(null);
  };

  return (
    <FeedbackContext.Provider value={{ toast, confirm }}>
      {children}

      {createPortal(
        <div
          aria-live="polite"
          aria-atomic="false"
          className="pointer-events-none fixed inset-x-3 bottom-20 z-[120] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-6 lg:bottom-6"
        >
          {toasts.map((t) => {
            const s = TONE_STYLES[t.tone];
            return (
              <div
                key={t.id}
                role={t.tone === 'error' ? 'alert' : 'status'}
                className="pointer-events-auto flex w-full animate-toast-in items-start gap-3 rounded-xl border border-outline-variant bg-surface-raised p-3 pr-2 shadow-lg sm:w-[380px]"
              >
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${s.iconCls}`}>
                  <Icon name={s.icon} size={16} />
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="text-[13px] font-semibold text-on-surface">{t.title || s.title}</p>
                  <p className="mt-0.5 break-words text-[13px] leading-snug text-on-surface-variant">{t.message}</p>
                </div>
                <Button variant="ghost" size="xs" iconOnly iconLeft="close" title="Dismiss" onClick={() => dismiss(t.id)} />
              </div>
            );
          })}
        </div>,
        document.body
      )}

      <Modal
        open={!!confirmState}
        onClose={() => closeConfirm(false)}
        size="sm"
        title={confirmState?.title || ''}
        description={confirmState?.description}
        footer={
          <>
            <Button variant="outline" onClick={() => closeConfirm(false)}>
              {confirmState?.cancelLabel || 'Cancel'}
            </Button>
            <Button
              variant={confirmState?.destructive ? 'danger' : 'primary'}
              onClick={() => closeConfirm(true)}
              autoFocus
            >
              {confirmState?.confirmLabel || 'Confirm'}
            </Button>
          </>
        }
      >
        <span className="sr-only">Confirm action</span>
      </Modal>
    </FeedbackContext.Provider>
  );
}

export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback must be used within FeedbackProvider');
  return ctx;
}
