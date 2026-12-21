import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.js';
import Button from './Button.js';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/**
 * Arrow-key navigation for radio groups and tab lists (WAI-ARIA pattern):
 * Left/Right (and Up/Down) move the selection, Home/End jump to the ends.
 */
function rovingKeyDown<T>(e: React.KeyboardEvent<HTMLElement>, keys: readonly T[], value: T, onChange: (v: T) => void) {
  const i = keys.indexOf(value);
  let next = -1;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % keys.length;
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + keys.length) % keys.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = keys.length - 1;
  if (next < 0) return;
  e.preventDefault();
  onChange(keys[next]);
  const buttons = e.currentTarget.querySelectorAll<HTMLElement>('[data-roving]');
  buttons[next]?.focus();
}

/* ------------------------------------------------------------------ */
/* Page header                                                         */
/* ------------------------------------------------------------------ */
export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-semibold text-accent-fg">{eyebrow}</p>}
        <h1 className="text-[22px] font-bold leading-tight tracking-[-0.015em] text-on-surface md:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-on-surface-variant">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */
export function Card({
  className = '',
  children,
  as: As = 'section',
  ...rest
}: React.HTMLAttributes<HTMLElement> & { as?: any }) {
  return (
    <As className={cx('ui-card', className)} {...rest}>
      {children}
    </As>
  );
}

export function CourierLogo({
  provider,
  size = 16,
  className = '',
}: {
  provider?: string | null;
  size?: number;
  className?: string;
}) {
  const key = String(provider || '').trim().toLowerCase();
  if (key !== 'pathao' && key !== 'steadfast') return null;
  const src = key === 'pathao' ? '/pathao-logo.png' : '/steadfast-logo.png';
  const label = key === 'pathao' ? 'Pathao' : 'Steadfast';
  return (
    <img
      src={src}
      alt={label}
      style={{ width: size, height: size }}
      className={cx('inline-block shrink-0 bg-transparent object-contain', className)}
    />
  );
}

export function CardHeader({
  title,
  description,
  actions,
  icon,
  className = '',
  divider = true,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
  divider?: boolean;
}) {
  return (
    <div
      className={cx(
        'flex flex-wrap items-center justify-between gap-3 px-5 py-4',
        divider && 'border-b border-outline-variant',
        className
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        {icon && (
          <span
            className={cx(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
              typeof icon === 'string' ? 'bg-primary-soft text-primary' : 'bg-transparent'
            )}
          >
            {typeof icon === 'string' ? <Icon name={icon} size={18} /> : icon}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold leading-snug text-on-surface">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] text-on-surface-variant">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Badge                                                               */
/* ------------------------------------------------------------------ */
export type BadgeTone = 'neutral' | 'primary' | 'accent' | 'success' | 'warning' | 'error' | 'info';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-container text-on-surface-variant ring-outline-variant',
  primary: 'bg-primary-soft text-on-primary-soft ring-primary/20',
  accent: 'bg-accent-soft text-accent-fg ring-accent/20',
  success: 'bg-success/10 text-success ring-success/20',
  warning: 'bg-warning-dot/12 text-warning ring-warning-dot/25',
  error: 'bg-error/10 text-error ring-error/20',
  info: 'bg-info/10 text-info ring-info/20',
};

const DOT_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-on-surface-muted',
  primary: 'bg-primary',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning-dot',
  error: 'bg-error',
  info: 'bg-info',
};

export function Badge({
  tone = 'neutral',
  dot = false,
  children,
  className = '',
  title,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-semibold leading-5 ring-1 ring-inset',
        BADGE_TONES[tone],
        className
      )}
    >
      {dot && <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', DOT_TONES[tone])} aria-hidden="true" />}
      <span className="inline-flex min-w-0 items-center gap-1.5 truncate">{children}</span>
    </span>
  );
}

/** Maps any order / courier / payment status text onto a badge tone. */
export function statusTone(raw?: string | null): BadgeTone {
  const s = String(raw || '').toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (!s || s === 'n/a') return 'neutral';
  if (/(cancel|return|fail|reject|unpaid|lost|error)/.test(s)) return 'error';
  if (/(delivered|paid|success|completed|done)/.test(s) && !/partial/.test(s)) return 'success';
  if (/(on the way|in transit|transit|assigned|hub|sorting|shipped|picked)/.test(s)) return 'info';
  if (/(confirmed|approval)/.test(s)) return 'primary';
  if (/(hold|partial)/.test(s)) return 'accent';
  if (/(pending|not booked|not synced|processing)/.test(s)) return 'warning';
  return 'neutral';
}

export function prettyStatus(raw?: string | null) {
  const s = String(raw || '').replace(/[_-]+/g, ' ').trim();
  if (!s) return 'N/A';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function StatusBadge({ status, className }: { status?: string | null; className?: string }) {
  return (
    <Badge tone={statusTone(status)} dot className={className}>
      {prettyStatus(status)}
    </Badge>
  );
}

/* ------------------------------------------------------------------ */
/* Segmented control (period filters, small option sets)               */
/* ------------------------------------------------------------------ */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  size = 'sm',
  ariaLabel,
  className = '',
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly { key: T; label: React.ReactNode; icon?: string }[];
  size?: 'xs' | 'sm';
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={(e) => rovingKeyDown(e, options.map((o) => o.key), value, onChange)}
      className={cx(
        'no-scrollbar inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-outline-variant bg-surface-container-low p-0.5',
        className
      )}
    >
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <button
            key={opt.key}
            type="button"
            role="radio"
            data-roving
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.key)}
            className={cx(
              'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md font-semibold transition-all duration-150',
              size === 'xs' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-[13px]',
              active
                ? 'bg-surface text-on-surface shadow-sm ring-1 ring-outline-variant dark:bg-surface-container-highest'
                : 'text-on-surface-variant hover:text-on-surface'
            )}
          >
            {opt.icon && <Icon name={opt.icon} size={14} className={active ? 'text-primary' : ''} />}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Underline tabs                                                      */
/* ------------------------------------------------------------------ */
export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
  className = '',
}: {
  value: T;
  onChange: (v: T) => void;
  tabs: readonly { key: T; label: React.ReactNode; icon?: string; count?: number }[];
  className?: string;
}) {
  return (
    <div
      role="tablist"
      onKeyDown={(e) => rovingKeyDown(e, tabs.map((t) => t.key), value, onChange)}
      className={cx('no-scrollbar flex gap-1 overflow-x-auto', className)}
    >
      {tabs.map((t) => {
        const active = t.key === value;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            data-roving
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.key)}
            className={cx(
              'relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap px-3 py-3 text-[13px] font-semibold transition-colors',
              active ? 'text-primary' : 'text-on-surface-variant hover:text-on-surface'
            )}
          >
            {t.icon && <Icon name={t.icon} size={16} />}
            {t.label}
            {typeof t.count === 'number' && (
              <span
                className={cx(
                  'rounded-full px-1.5 text-[11px] font-semibold tabular-nums',
                  active ? 'bg-primary-soft text-on-primary-soft' : 'bg-surface-container text-on-surface-variant'
                )}
              >
                {t.count}
              </span>
            )}
            <span
              aria-hidden="true"
              className={cx(
                'absolute inset-x-2 -bottom-px h-0.5 rounded-full transition-colors',
                active ? 'bg-primary' : 'bg-transparent'
              )}
            />
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Form field                                                          */
/* ------------------------------------------------------------------ */
export function Field({
  label,
  hint,
  children,
  className = '',
  htmlFor,
  required,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  htmlFor?: string;
  required?: boolean;
}) {
  return (
    <div className={className}>
      <label className="ui-label" htmlFor={htmlFor}>
        {label}
        {required && <span className="ml-0.5 text-error" aria-hidden="true">*</span>}
      </label>
      {children}
      {hint && <p className="ui-hint">{hint}</p>}
    </div>
  );
}

/** Search input with leading icon. */
export function SearchInput({
  value,
  onChange,
  placeholder,
  className = '',
  ariaLabel,
  size = 'md',
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div className={cx('relative', className)}>
      <Icon
        name="search"
        size={16}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-muted"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        className={cx('ui-input pl-9', size === 'sm' && 'ui-input-sm pl-9')}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Switch                                                              */
/* ------------------------------------------------------------------ */
export function Switch({
  checked,
  onChange,
  label,
  id,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200',
        checked ? 'bg-brand' : 'bg-surface-container-highest ring-1 ring-inset ring-outline'
      )}
    >
      <span
        className={cx(
          'h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200',
          checked ? 'translate-x-5' : 'translate-x-0'
        )}
      />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Stat card (KPI)                                                     */
/* ------------------------------------------------------------------ */
export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'primary',
  emphasis = false,
  loading = false,
  footer,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: string;
  tone?: BadgeTone;
  emphasis?: boolean;
  loading?: boolean;
  footer?: React.ReactNode;
}) {
  // KPI icons stay quiet: a row of four different colored wells reads as noise.
  // Only the emphasised (hero) card carries the brand purple; `tone` is kept for API compatibility.
  void tone;
  return (
    <div
      className={cx(
        'ui-card relative flex flex-col gap-3 overflow-hidden p-5',
        emphasis && 'border-primary/30 dark:border-primary/25'
      )}
    >
      {emphasis && <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-brand" />}
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-on-surface-variant">{label}</p>
        {icon && (
          <span
            className={cx(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
              emphasis ? 'bg-primary-soft text-primary' : 'bg-surface-container text-on-surface-variant'
            )}
          >
            <Icon name={icon} size={16} />
          </span>
        )}
      </div>
      {loading ? (
        <Skeleton className="h-7 w-32" />
      ) : (
        <p className="text-2xl font-bold leading-none tracking-[-0.02em] tabular-nums text-on-surface">{value}</p>
      )}
      {hint && <div className="text-xs text-on-surface-variant">{hint}</div>}
      {footer}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Skeleton / Empty / Spinner                                          */
/* ------------------------------------------------------------------ */
export function Skeleton({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={cx('block animate-shimmer rounded-md bg-surface-container-highest/70', className)} />;
}

export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r} aria-hidden="true">
          {Array.from({ length: cols }).map((__, c) => (
            <td key={c}>
              <Skeleton className={cx('h-3.5', c === 0 ? 'w-24' : c % 2 ? 'w-32' : 'w-16')} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function EmptyState({
  icon = 'inbox',
  title,
  description,
  action,
  compact = false,
}: {
  icon?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={cx('flex flex-col items-center justify-center text-center', compact ? 'px-4 py-8' : 'px-6 py-14')}>
      <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-brand-peach/35 text-primary dark:bg-primary-soft">
        <Icon name={icon} size={20} />
      </span>
      <p className="text-sm font-semibold text-on-surface">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[13px] text-on-surface-variant">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function InlineAlert({
  tone = 'error',
  title,
  children,
}: {
  tone?: 'error' | 'warning' | 'success' | 'info';
  title?: React.ReactNode;
  children: React.ReactNode;
}) {
  const styles = {
    error: 'bg-error/8 border-error/25 text-error',
    warning: 'bg-warning-dot/10 border-warning-dot/30 text-warning',
    success: 'bg-success/8 border-success/25 text-success',
    info: 'bg-info/8 border-info/25 text-info',
  }[tone];
  const icon = { error: 'error', warning: 'warning', success: 'check_circle', info: 'info' }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cx('flex gap-2.5 rounded-lg border px-3 py-2.5 text-[13px]', styles)}>
      <Icon name={icon} size={16} className="mt-0.5" />
      <div className="min-w-0 text-on-surface">
        {title && <p className="font-semibold">{title}</p>}
        <div className="break-words text-on-surface-variant">{children}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Key / value row                                                     */
/* ------------------------------------------------------------------ */
export function KeyValue({ label, children, className = '' }: { label: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cx('flex items-center justify-between gap-4 py-2 text-[13px]', className)}>
      <span className="text-on-surface-variant">{label}</span>
      <span className="min-w-0 text-right font-medium text-on-surface">{children}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal / dialog — accessible, escape-to-close, bottom sheet on mobile */
/* ------------------------------------------------------------------ */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  as = 'div',
  onSubmit,
  headerExtra,
  bodyClassName = '',
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  as?: 'div' | 'form';
  onSubmit?: (e: React.FormEvent) => void;
  headerExtra?: React.ReactNode;
  bodyClassName?: string;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel || panel.contains(document.activeElement)) return;
      const first = panel.querySelector<HTMLElement>(
        'input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])'
      );
      (first || panel).focus({ preventScroll: true });
    }, 30);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusables = panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  const width = {
    sm: 'sm:max-w-md',
    md: 'sm:max-w-lg',
    lg: 'sm:max-w-2xl',
    xl: 'sm:max-w-4xl',
    '2xl': 'sm:max-w-6xl',
    '3xl': 'sm:max-w-[95vw] xl:max-w-[1340px]',
  }[size];
  const Panel: any = as;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-6">
      <div
        className="absolute inset-0 animate-fade-in bg-[#110D16]/55 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <Panel
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onSubmit={onSubmit}
        className={cx(
          'relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-outline-variant bg-surface shadow-lg outline-none',
          'animate-sheet-in sm:animate-pop-in sm:rounded-3xl',
          width
        )}
      >
        <div className="flex items-start justify-between gap-4 px-5 pb-4 pt-5 sm:px-6">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold leading-snug text-on-surface">
              {title}
            </h2>
            {description && <div className="mt-1 text-[13px] text-on-surface-variant">{description}</div>}
          </div>
          <Button variant="ghost" size="sm" iconOnly iconLeft="close" onClick={onClose} title="Close dialog" className="-mr-1.5 -mt-1" />
        </div>
        {headerExtra}
        <div className={cx('custom-scrollbar flex-1 overflow-y-auto px-5 pb-5 sm:px-6', bodyClassName)}>{children}</div>
        {footer && (
          <div
            className="flex flex-col-reverse gap-2 border-t border-outline-variant bg-surface-container-low px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-6"
            style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}
          >
            {footer}
          </div>
        )}
      </Panel>
    </div>,
    document.body
  );
}

/* ------------------------------------------------------------------ */
/* Avatar (initials)                                                   */
/* ------------------------------------------------------------------ */
export function Avatar({ name, src, size = 36 }: { name?: string; src?: string | null; size?: number }) {
  const [failed, setFailed] = React.useState(false);
  const initials =
    (name || 'Admin')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join('') || 'A';
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className="shrink-0 rounded-full object-cover ring-2 ring-surface"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-full bg-primary-soft font-semibold text-on-primary-soft"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    >
      {initials}
    </span>
  );
}

const THUMB_BOX: Record<'xs' | 'sm' | 'md' | 'lg', { box: string; icon: number }> = {
  xs: { box: 'h-5 w-5 rounded', icon: 12 },
  sm: { box: 'h-8 w-8 rounded-lg', icon: 15 },
  md: { box: 'h-10 w-10 rounded-lg', icon: 18 },
  lg: { box: 'h-14 w-14 rounded-xl', icon: 22 },
};

/** Product thumbnail loaded from `uploads.file_name` with graceful icon fallback. */
export function ProductThumb({
  src,
  alt = '',
  size = 'md',
  className = '',
}: {
  src?: string | null;
  alt?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    setFailed(false);
  }, [src]);
  const spec = THUMB_BOX[size];
  return (
    <span
      className={cx(
        'flex shrink-0 items-center justify-center overflow-hidden border border-outline-variant bg-surface-container-low text-on-surface-muted',
        spec.box,
        className
      )}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <Icon name="inventory_2" size={spec.icon} />
      )}
    </span>
  );
}

export { cx };
