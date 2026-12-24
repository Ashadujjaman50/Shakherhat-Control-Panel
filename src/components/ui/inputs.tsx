import React from 'react';
import Icon from './Icon.js';

/** Number input with a leading ৳ (BDT) symbol. */
export function MoneyField({
  id,
  label,
  labelAction,
  value,
  onChange,
  required,
  min,
  step = 'any',
}: {
  id: string;
  label: string;
  labelAction?: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  min?: string;
  step?: string;
}) {
  return (
    <div>
      {label && (
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label className="ui-label !mb-0" htmlFor={id}>
            {label}
          </label>
          {labelAction}
        </div>
      )}
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-on-surface-muted">৳</span>
        <input
          id={id}
          type="number"
          inputMode="decimal"
          step={step}
          required={required}
          min={min}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="ui-input pl-7 tabular-nums"
        />
      </div>
    </div>
  );
}

/** Compact − qty + stepper. */
export function QtyStepper({
  value,
  onDec,
  onInc,
  label,
  max,
  disabled,
}: {
  value: number;
  onDec: () => void;
  onInc: () => void;
  label: string;
  max?: number;
  disabled?: boolean;
}) {
  const atMax = disabled || (max !== undefined && value >= max);
  return (
    <div className="inline-flex h-8 shrink-0 items-center overflow-hidden rounded-md border border-outline bg-surface">
      <button
        type="button"
        onClick={onDec}
        disabled={disabled}
        aria-label={`Decrease quantity of ${label}`}
        className="flex h-full w-8 items-center justify-center text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Icon name="minus" size={14} />
      </button>
      <span className="min-w-8 px-1 text-center text-[13px] font-semibold tabular-nums text-on-surface">{value}</span>
      <button
        type="button"
        onClick={onInc}
        disabled={atMax}
        aria-label={`Increase quantity of ${label}`}
        className="flex h-full w-8 items-center justify-center text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface disabled:opacity-40"
      >
        <Icon name="add" size={14} />
      </button>
    </div>
  );
}
