import React from 'react';
import Icon from './Icon.js';

export type ButtonVariant =
  | 'primary'      // Shakherhat purple — main action
  | 'accent'       // Shakherhat orange — special CTA / promotion
  | 'secondary'    // neutral filled
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'destructive'  // alias of danger
  | 'success'
  | 'warning'
  | 'info'
  | 'link';

export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  loadingText?: string;
  iconLeft?: string | React.ReactNode;
  iconRight?: string | React.ReactNode;
  iconOnly?: boolean;
  fullWidth?: boolean;
  children?: React.ReactNode;
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-brand text-on-brand border-transparent shadow-xs hover:bg-brand-hover',
  accent:
    'bg-accent text-on-accent border-transparent shadow-xs hover:bg-accent-hover',
  secondary:
    'bg-surface-container text-on-surface border-transparent hover:bg-surface-container-highest',
  outline:
    'bg-surface text-on-surface border-outline shadow-xs hover:bg-surface-hover hover:border-on-surface-muted/50',
  ghost:
    'bg-transparent text-on-surface-variant border-transparent hover:bg-surface-container hover:text-on-surface',
  danger:
    'bg-error text-white border-transparent shadow-xs hover:brightness-95 dark:text-on-error',
  destructive:
    'bg-error text-white border-transparent shadow-xs hover:brightness-95 dark:text-on-error',
  success:
    'bg-success text-on-success border-transparent shadow-xs hover:brightness-95',
  warning:
    'bg-warning-dot text-[#211A27] border-transparent shadow-xs hover:brightness-95',
  info:
    'bg-info text-white border-transparent shadow-xs hover:brightness-95 dark:text-[#0B1A33]',
  link:
    'bg-transparent text-primary border-transparent hover:underline underline-offset-4 !h-auto !px-0',
};

const SIZES: Record<ButtonSize, { base: string; icon: string; iconPx: number }> = {
  xs: { base: 'h-7 px-2.5 text-xs gap-1.5 rounded-md', icon: 'h-7 w-7 rounded-md', iconPx: 14 },
  sm: { base: 'h-8 px-3 text-[13px] gap-1.5 rounded-md', icon: 'h-8 w-8 rounded-md', iconPx: 16 },
  md: { base: 'h-10 px-4 text-sm gap-2 rounded-lg', icon: 'h-10 w-10 rounded-lg', iconPx: 18 },
  lg: { base: 'h-12 px-5 text-[15px] gap-2 rounded-lg', icon: 'h-12 w-12 rounded-lg', iconPx: 20 },
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      isLoading = false,
      loadingText,
      iconLeft,
      iconRight,
      iconOnly = false,
      fullWidth = false,
      disabled,
      className = '',
      children,
      onClick,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const isDisabled = disabled || isLoading;
    const s = SIZES[size];

    const classes = [
      'inline-flex items-center justify-center font-semibold border whitespace-nowrap select-none',
      'transition-[background-color,border-color,color,box-shadow,transform,filter] duration-150 ease-out',
      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
      'active:translate-y-px disabled:opacity-50 disabled:pointer-events-none',
      VARIANTS[variant],
      iconOnly ? s.icon : s.base,
      fullWidth ? 'w-full' : '',
      className,
    ].join(' ');

    const renderIcon = (icon: string | React.ReactNode) => {
      if (!icon) return null;
      if (typeof icon === 'string') return <Icon name={icon} size={s.iconPx} />;
      return icon;
    };

    const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (isDisabled) {
        e.preventDefault();
        return;
      }
      onClick?.(e);
    };

    // Icon-only buttons need an accessible name: fall back to the title attribute.
    const ariaLabel = props['aria-label'] ?? (iconOnly && typeof props.title === 'string' ? props.title : undefined);

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={isLoading || undefined}
        aria-label={ariaLabel}
        className={classes}
        onClick={handleClick}
        {...props}
      >
        {isLoading ? (
          <>
            <Icon name="progress_activity" size={s.iconPx} className="animate-spin" />
            {!iconOnly && (loadingText || children)}
          </>
        ) : (
          <>
            {renderIcon(iconLeft)}
            {children}
            {renderIcon(iconRight)}
          </>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';
export default Button;
