import React from 'react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'success'
  | 'danger'
  | 'warning'
  | 'info'
  | 'ghost'
  | 'outline'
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
      ...props
    },
    ref
  ) => {
    const isDisabled = disabled || isLoading;

    const baseStyles =
      'inline-flex items-center justify-center font-semibold border transition-all duration-150 ease-in-out cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none disabled:active:scale-100';

    const roundedStyles = iconOnly ? 'rounded-full' : 'rounded-lg';

    const variantMap: Record<ButtonVariant, string> = {
      primary: 'bg-success text-on-success border-transparent hover:bg-success/90 hover:shadow-md shadow-sm',
      secondary: 'bg-surface-container-highest text-on-surface border-outline-variant hover:bg-surface-variant hover:border-outline shadow-sm',
      success: 'bg-success text-on-success border-transparent hover:bg-success/90 hover:shadow-md shadow-sm',
      danger: 'bg-error text-white border-transparent hover:bg-error/90 hover:shadow-md shadow-sm',
      warning: 'bg-amber-600 text-white border-transparent hover:bg-amber-700 hover:shadow-md shadow-sm',
      info: 'bg-blue-600 text-white border-transparent hover:bg-blue-700 hover:shadow-md shadow-sm',
      outline: 'bg-transparent border-outline-variant text-on-surface hover:bg-surface-container-high hover:border-outline',
      ghost: 'bg-transparent border-transparent text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface',
      link: 'bg-transparent border-transparent text-primary hover:underline p-0 h-auto font-normal shadow-none border-none active:scale-100',
    };

    const sizeMap: Record<ButtonSize, string> = {
      xs: iconOnly ? 'w-7 h-7 p-0 text-xs' : 'px-2 py-1 text-xs h-7 gap-1',
      sm: iconOnly ? 'w-8 h-8 p-0 text-xs' : 'px-3 py-1.5 text-xs font-medium h-8 gap-1.5',
      md: iconOnly ? 'w-10 h-10 p-0 text-sm' : 'px-4 py-2 text-sm font-semibold h-10 gap-2',
      lg: iconOnly ? 'w-12 h-12 p-0 text-base' : 'px-6 py-2.5 text-base font-semibold h-12 gap-2.5',
    };

    const widthStyle = fullWidth ? 'w-full' : '';
    const combinedClasses = `${baseStyles} ${roundedStyles} ${variantMap[variant]} ${sizeMap[size]} ${widthStyle} ${className}`.trim();

    const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (isDisabled) {
        e.preventDefault();
        return;
      }
      if (onClick) {
        onClick(e);
      }
    };

    const renderIcon = (icon: string | React.ReactNode) => {
      if (!icon) return null;
      if (typeof icon === 'string') {
        return <span className="material-symbols-outlined shrink-0 text-[18px]">{icon}</span>;
      }
      return icon;
    };

    return (
      <button
        ref={ref}
        disabled={isDisabled}
        aria-busy={isLoading}
        aria-disabled={isDisabled}
        className={combinedClasses}
        onClick={handleClick}
        {...props}
      >
        {isLoading ? (
          <>
            <span className="material-symbols-outlined animate-spin shrink-0 text-[18px]">
              progress_activity
            </span>
            {!iconOnly && (loadingText || children)}
          </>
        ) : (
          <>
            {iconLeft && renderIcon(iconLeft)}
            {children}
            {iconRight && renderIcon(iconRight)}
          </>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';
export default Button;
