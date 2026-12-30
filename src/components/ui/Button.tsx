import React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../utils/ui';
import { Tooltip } from './Disclosure';

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'danger' | 'onDark';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  disabledReason?: string;
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  fullWidth?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)] border border-transparent hover:bg-[var(--color-action-primary-hover)] active:translate-y-[0.5px]',
  secondary:
    'bg-transparent text-[var(--color-text-primary)] border border-[var(--color-border-control)] hover:bg-[var(--color-bg-sunken)] active:translate-y-[0.5px]',
  tertiary:
    'bg-transparent text-[var(--color-link)] border border-transparent hover:underline underline-offset-4 px-2',
  danger:
    'bg-[var(--color-error)] text-[var(--pearl-0)] border border-transparent hover:opacity-90 active:translate-y-[0.5px]',
  onDark:
    'bg-[#F4F4F2] text-[#0A0A0B] border border-transparent hover:bg-white active:translate-y-[0.5px]',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-[44px] lg:min-h-[32px] lg:h-[32px] px-3 text-[13px] gap-1.5',
  md: 'min-h-[44px] lg:min-h-[40px] lg:h-[40px] px-4 text-[13px] lg:text-[13px] gap-2',
  lg: 'min-h-[48px] h-[48px] px-5 text-[14px] gap-2',
};

/**
 * Primary action primitive (§14.2).
 * Radius: radius-s (4px), zero pills. Holds label & width when loading.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      isLoading = false,
      disabled = false,
      disabledReason,
      leadingIcon,
      trailingIcon,
      fullWidth = false,
      className,
      children,
      type = 'button',
      ...rest
    },
    ref,
  ) => {
    const reasonId = React.useId();
    const isBlocked = disabled || isLoading;

    return (
      <div className={cn('inline-flex flex-col items-start gap-1', fullWidth && 'w-full')}>
        <button
          ref={ref}
          type={type}
          disabled={isBlocked}
          aria-busy={isLoading || undefined}
          aria-describedby={disabled && disabledReason ? reasonId : rest['aria-describedby']}
          className={cn(
            'inline-flex items-center justify-center font-medium whitespace-nowrap shrink-0 select-none',
            'rounded-[var(--radius-s)] transition-colors duration-[var(--motion-fast)] ease-[var(--ease-standard)]',
            'disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none',
            variantClasses[variant],
            sizeClasses[size],
            fullWidth && 'w-full',
            className,
          )}
          {...rest}
        >
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
          ) : (
            leadingIcon && <span className="inline-flex shrink-0" aria-hidden="true">{leadingIcon}</span>
          )}
          <span>{children}</span>
          {!isLoading && trailingIcon && (
            <span className="inline-flex shrink-0" aria-hidden="true">{trailingIcon}</span>
          )}
        </button>
        {disabled && disabledReason && (
          <p id={reasonId} className="type-body-s text-[var(--color-text-muted)]">
            {disabledReason}
          </p>
        )}
      </div>
    );
  },
);
Button.displayName = 'Button';

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon: React.ReactNode;
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  showTooltip?: boolean;
}

const iconSizeClasses: Record<ButtonSize, string> = {
  sm: 'min-w-[44px] min-h-[44px] lg:min-w-[32px] lg:min-h-[32px] lg:w-[32px] lg:h-[32px]',
  md: 'min-w-[44px] min-h-[44px] lg:min-w-[40px] lg:min-h-[40px] lg:w-[40px] lg:h-[40px]',
  lg: 'w-[48px] h-[48px]',
};

/**
 * Icon-only button primitive (§5.7, §14.2).
 * Requires an accessible name and shows a tooltip on hover/focus.
 */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      icon,
      label,
      variant = 'secondary',
      size = 'md',
      showTooltip = true,
      className,
      type = 'button',
      disabled,
      ...rest
    },
    ref,
  ) => {
    const buttonEl = (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        disabled={disabled}
        className={cn(
          'inline-flex items-center justify-center shrink-0 rounded-[var(--radius-s)]',
          'transition-colors duration-[var(--motion-fast)] ease-[var(--ease-standard)]',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          variantClasses[variant],
          iconSizeClasses[size],
          className,
        )}
        {...rest}
      >
        <span className="inline-flex" aria-hidden="true">
          {icon}
        </span>
      </button>
    );

    if (!showTooltip || disabled) {
      return buttonEl;
    }

    return <Tooltip content={label}>{buttonEl}</Tooltip>;
  },
);
IconButton.displayName = 'IconButton';
