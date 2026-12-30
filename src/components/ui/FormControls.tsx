import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Loader2,
  Minus,
  Search,
  X,
} from 'lucide-react';
import { cn, formatCharCount } from '../../utils/ui';

/* ==========================================================================
   TextField (§14.3)
   Visible label, (optional) marker, hint, error with icon, 40px desktop / 48px mobile.
   ========================================================================== */
export interface TextFieldProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label: string;
  isOptional?: boolean;
  hint?: string;
  error?: string;
}

export const TextField = React.forwardRef<HTMLInputElement, TextFieldProps>(
  (
    {
      label,
      isOptional = false,
      hint,
      error,
      type = 'text',
      id,
      className,
      disabled,
      ...rest
    },
    ref,
  ) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const hintId = `${inputId}-hint`;
    const errorId = `${inputId}-error`;
    const [showPassword, setShowPassword] = useState(false);

    const isPassword = type === 'password';
    const resolvedType = isPassword && showPassword ? 'text' : type;

    const describedBy = [hint ? hintId : null, error ? errorId : null]
      .filter(Boolean)
      .join(' ');

    return (
      <div className={cn('flex flex-col gap-1.5 w-full', className)}>
        <label htmlFor={inputId} className="type-label text-[var(--color-text-primary)]">
          {label}
          {isOptional && (
            <>
              {' '}
              <span className="font-normal text-[var(--color-text-muted)]">(optional)</span>
            </>
          )}
        </label>

        {hint && (
          <p id={hintId} className="type-body-s text-[var(--color-text-muted)]">
            {hint}
          </p>
        )}

        <div className="relative flex items-center">
          <input
            ref={ref}
            id={inputId}
            type={resolvedType}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy || undefined}
            className={cn(
              'w-full min-h-[48px] md:min-h-[40px] px-3 rounded-[var(--radius-s)]',
              'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)]',
              'text-[16px] md:text-[15px] leading-[1.4]',
              'border transition-colors duration-[var(--motion-fast)]',
              error
                ? 'border-[var(--color-error)]'
                : 'border-[var(--color-border-control)] hover:border-[var(--color-text-primary)]',
              'disabled:opacity-55 disabled:bg-[var(--color-bg-sunken)] disabled:cursor-not-allowed',
              isPassword && 'pr-11',
            )}
            {...rest}
          />
          {isPassword && (
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-0.5 inline-flex items-center justify-center min-w-[44px] min-h-[44px] lg:min-w-[36px] lg:min-h-[36px] rounded-[var(--radius-xs)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}
        </div>

        {error && (
          <p
            id={errorId}
            role="alert"
            className="inline-flex items-start gap-1.5 type-body-s text-[var(--color-error)]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
      </div>
    );
  },
);
TextField.displayName = 'TextField';

/* ==========================================================================
   TextArea (§14.3)
   Auto-grow up to 10 lines, character count.
   ========================================================================== */
export interface TextAreaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  isOptional?: boolean;
  hint?: string;
  error?: string;
  maxLength?: number;
  value: string;
}

export const TextArea: React.FC<TextAreaProps> = ({
  label,
  isOptional = false,
  hint,
  error,
  maxLength = 2000,
  value,
  onChange,
  id,
  className,
  disabled,
  ...rest
}) => {
  const generatedId = useId();
  const textareaId = id ?? generatedId;
  const hintId = `${textareaId}-hint`;
  const errorId = `${textareaId}-error`;
  const innerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const maxHeightPx = 24 * 10 + 24;
    el.style.height = `${Math.min(el.scrollHeight, maxHeightPx)}px`;
  }, [value]);

  const countInfo = formatCharCount(value.length, maxLength);
  const describedBy = [hint ? hintId : null, error ? errorId : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={cn('flex flex-col gap-1.5 w-full', className)}>
      <label htmlFor={textareaId} className="type-label text-[var(--color-text-primary)]">
        {label}
        {isOptional && (
          <>
            {' '}
            <span className="font-normal text-[var(--color-text-muted)]">(optional)</span>
          </>
        )}
      </label>

      {hint && (
        <p id={hintId} className="type-body-s text-[var(--color-text-muted)]">
          {hint}
        </p>
      )}

      <textarea
        ref={innerRef}
        id={textareaId}
        value={value}
        onChange={onChange}
        disabled={disabled}
        rows={3}
        aria-invalid={error || countInfo.isOverLimit ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={cn(
          'w-full min-h-[96px] p-3 rounded-[var(--radius-s)] resize-y',
          'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)]',
          'text-[16px] md:text-[15px] leading-[1.5]',
          'border transition-colors duration-[var(--motion-fast)]',
          error || countInfo.isOverLimit
            ? 'border-[var(--color-error)]'
            : 'border-[var(--color-border-control)] hover:border-[var(--color-text-primary)]',
          'disabled:opacity-55 disabled:bg-[var(--color-bg-sunken)] disabled:cursor-not-allowed',
        )}
        {...rest}
      />

      <div className="flex items-start justify-between gap-3">
        <div>
          {error && (
            <p
              id={errorId}
              role="alert"
              className="inline-flex items-start gap-1.5 type-body-s text-[var(--color-error)]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}
        </div>
        <span
          className={cn(
            'type-mono-s tabular-nums-lining shrink-0',
            countInfo.isOverLimit
              ? 'text-[var(--color-error)] font-medium'
              : 'text-[var(--color-text-muted)]',
          )}
        >
          {countInfo.text}
        </span>
      </div>
    </div>
  );
};

/* ==========================================================================
   Select (§14.3)
   ========================================================================== */
export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label: string;
  options: SelectOption[];
  placeholder?: string;
  isOptional?: boolean;
  hint?: string;
  error?: string;
}

export const Select: React.FC<SelectProps> = ({
  label,
  options,
  placeholder,
  isOptional = false,
  hint,
  error,
  id,
  className,
  disabled,
  ...rest
}) => {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const hintId = `${selectId}-hint`;
  const errorId = `${selectId}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={cn('flex flex-col gap-1.5 w-full', className)}>
      <label htmlFor={selectId} className="type-label text-[var(--color-text-primary)]">
        {label}
        {isOptional && (
          <>
            {' '}
            <span className="font-normal text-[var(--color-text-muted)]">(optional)</span>
          </>
        )}
      </label>

      {hint && (
        <p id={hintId} className="type-body-s text-[var(--color-text-muted)]">
          {hint}
        </p>
      )}

      <div className="relative">
        <select
          id={selectId}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={cn(
            'w-full appearance-none min-h-[48px] md:min-h-[40px] pl-3 pr-10 rounded-[var(--radius-s)]',
            'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)]',
            'text-[16px] md:text-[15px] leading-[1.4]',
            'border transition-colors duration-[var(--motion-fast)]',
            error
              ? 'border-[var(--color-error)]'
              : 'border-[var(--color-border-control)] hover:border-[var(--color-text-primary)]',
            'disabled:opacity-55 disabled:bg-[var(--color-bg-sunken)] disabled:cursor-not-allowed',
          )}
          {...rest}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-secondary)]"
          aria-hidden="true"
        />
      </div>

      {error && (
        <p
          id={errorId}
          role="alert"
          className="inline-flex items-start gap-1.5 type-body-s text-[var(--color-error)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
};

/* ==========================================================================
   SearchField (§14.3, §20.5)
   300ms debounce callback, clear button, busy state.
   ========================================================================== */
export interface SearchFieldProps {
  label?: string;
  showLabel?: boolean;
  value: string;
  onChange: (value: string) => void;
  onDebouncedChange?: (value: string) => void;
  debounceMs?: number;
  placeholder?: string;
  size?: 'sm' | 'lg';
  isBusy?: boolean;
  className?: string;
}

export const SearchField: React.FC<SearchFieldProps> = ({
  label = 'Search',
  showLabel = false,
  value,
  onChange,
  onDebouncedChange,
  debounceMs = 300,
  placeholder = 'Search stations, locations, or records',
  size = 'sm',
  isBusy = false,
  className,
}) => {
  const inputId = useId();

  useEffect(() => {
    if (!onDebouncedChange) return;
    const timer = window.setTimeout(() => {
      onDebouncedChange(value);
    }, debounceMs);
    return () => window.clearTimeout(timer);
  }, [value, debounceMs, onDebouncedChange]);

  return (
    <div className={cn('flex flex-col gap-1.5 w-full', className)}>
      <label
        htmlFor={inputId}
        className={showLabel ? 'type-label text-[var(--color-text-primary)]' : 'sr-only'}
      >
        {label}
      </label>
      <div className="relative flex items-center w-full">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]"
          aria-hidden="true"
        />
        <input
          id={inputId}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={cn(
            'w-full pl-9 pr-10 rounded-[var(--radius-s)]',
            'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)]',
            'border border-[var(--color-border-control)] hover:border-[var(--color-text-primary)]',
            'text-[16px] md:text-[15px]',
            size === 'lg' ? 'min-h-[48px]' : 'min-h-[44px] md:min-h-[40px]',
          )}
        />
        <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {isBusy && (
            <Loader2
              className="h-4 w-4 animate-spin text-[var(--color-text-muted)] mr-1"
              aria-label="Searching"
            />
          )}
          {value.length > 0 && (
            <button
              type="button"
              onClick={() => onChange('')}
              aria-label="Clear search"
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] lg:min-w-[34px] lg:min-h-[34px] rounded-[var(--radius-xs)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

/* ==========================================================================
   Checkbox (§14.3)
   Supports checked, unchecked, and indeterminate (mixed).
   ========================================================================== */
export interface CheckboxProps {
  label: string;
  description?: string;
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  error?: string;
  className?: string;
}

export const Checkbox: React.FC<CheckboxProps> = ({
  label,
  description,
  checked,
  indeterminate = false,
  onChange,
  disabled = false,
  error,
  className,
}) => {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label
        htmlFor={inputId}
        className={cn(
          'inline-flex items-start gap-3 cursor-pointer select-none min-h-[44px] py-1.5',
          disabled && 'opacity-50 cursor-not-allowed',
        )}
      >
        <span className="relative flex items-center justify-center mt-0.5 w-5 h-5 shrink-0">
          <input
            ref={inputRef}
            id={inputId}
            type="checkbox"
            checked={checked}
            disabled={disabled}
            aria-checked={indeterminate ? 'mixed' : checked}
            onChange={(e) => onChange(e.target.checked)}
            className="peer absolute inset-0 w-5 h-5 opacity-0 cursor-pointer disabled:cursor-not-allowed m-0 z-10"
          />
          <span
            aria-hidden="true"
            className={cn(
              'pointer-events-none w-5 h-5 rounded-[var(--radius-xs)] border flex items-center justify-center transition-colors duration-[var(--motion-fast)]',
              'peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--color-focus)] peer-focus-visible:outline-offset-2',
              checked || indeterminate
                ? 'bg-[var(--color-action-primary)] border-[var(--color-action-primary)] text-[var(--color-action-primary-text)]'
                : 'bg-[var(--color-bg-surface)] border-[var(--color-border-control)]',
            )}
          >
            {indeterminate ? (
              <Minus className="h-3.5 w-3.5 stroke-[2.5]" />
            ) : checked ? (
              <Check className="h-3.5 w-3.5 stroke-[2.5]" />
            ) : null}
          </span>
        </span>

        <span className="flex flex-col gap-0.5">
          <span className="type-body-m text-[var(--color-text-primary)]">{label}</span>
          {description && (
            <span className="type-body-s text-[var(--color-text-muted)]">{description}</span>
          )}
        </span>
      </label>

      {error && (
        <p role="alert" className="inline-flex items-center gap-1.5 type-body-s text-[var(--color-error)]">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
};

/* ==========================================================================
   RadioGroup (§14.3)
   ========================================================================== */
export interface RadioOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface RadioGroupProps {
  label: string;
  name: string;
  options: RadioOption[];
  value: string;
  onChange: (value: string) => void;
  orientation?: 'list' | 'inline';
  error?: string;
  className?: string;
}

export const RadioGroup: React.FC<RadioGroupProps> = ({
  label,
  name,
  options,
  value,
  onChange,
  orientation = 'list',
  error,
  className,
}) => {
  return (
    <fieldset className={cn('border-0 p-0 m-0 flex flex-col gap-2', className)}>
      <legend className="type-label text-[var(--color-text-primary)] mb-1">{label}</legend>
      <div
        className={cn(
          'flex gap-3',
          orientation === 'list' ? 'flex-col' : 'flex-row flex-wrap gap-5',
        )}
      >
        {options.map((opt) => {
          const isChecked = opt.value === value;
          return (
            <label
              key={opt.value}
              className={cn(
                'inline-flex items-start gap-2.5 cursor-pointer select-none min-h-[44px] py-1',
                opt.disabled && 'opacity-50 cursor-not-allowed',
              )}
            >
              <span className="relative flex items-center justify-center mt-0.5 w-5 h-5 shrink-0">
                <input
                  type="radio"
                  name={name}
                  value={opt.value}
                  checked={isChecked}
                  disabled={opt.disabled}
                  onChange={() => onChange(opt.value)}
                  className="peer absolute inset-0 w-5 h-5 opacity-0 cursor-pointer disabled:cursor-not-allowed m-0 z-10"
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none w-5 h-5 rounded-[var(--radius-full)] border flex items-center justify-center transition-colors duration-[var(--motion-fast)]',
                    'peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--color-focus)] peer-focus-visible:outline-offset-2',
                    isChecked
                      ? 'border-[var(--color-action-primary)] bg-[var(--color-bg-surface)]'
                      : 'border-[var(--color-border-control)] bg-[var(--color-bg-surface)]',
                  )}
                >
                  {isChecked && (
                    <span className="w-2.5 h-2.5 rounded-[var(--radius-full)] bg-[var(--color-action-primary)]" />
                  )}
                </span>
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="type-body-m text-[var(--color-text-primary)]">{opt.label}</span>
                {opt.description && (
                  <span className="type-body-s text-[var(--color-text-muted)]">
                    {opt.description}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="inline-flex items-center gap-1.5 type-body-s text-[var(--color-error)]">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </fieldset>
  );
};

/* ==========================================================================
   Toggle (§5.6, §14.3)
   Immediate settings only; radius-full allowed for toggles.
   ========================================================================== */
export interface ToggleProps {
  label: string;
  description?: string;
  isOn: boolean;
  onChange: (next: boolean) => void;
  isSaving?: boolean;
  disabled?: boolean;
  className?: string;
}

export const Toggle: React.FC<ToggleProps> = ({
  label,
  description,
  isOn,
  onChange,
  isSaving = false,
  disabled = false,
  className,
}) => {
  const id = useId();
  return (
    <div className={cn('flex items-start justify-between gap-4 py-2', className)}>
      <div className="flex flex-col gap-0.5">
        <label htmlFor={id} className="type-label text-[var(--color-text-primary)] cursor-pointer">
          {label}
        </label>
        {description && (
          <p className="type-body-s text-[var(--color-text-muted)]">{description}</p>
        )}
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={isOn}
        aria-busy={isSaving || undefined}
        disabled={disabled || isSaving}
        onClick={() => onChange(!isOn)}
        className={cn(
          'relative inline-flex items-center shrink-0 w-11 h-6 rounded-[var(--radius-full)] border transition-colors duration-[var(--motion-fast)]',
          'before:content-[""] before:absolute before:-inset-y-2.5 before:inset-x-0',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          isOn
            ? 'bg-[var(--color-action-primary)] border-[var(--color-action-primary)]'
            : 'bg-[var(--color-bg-sunken)] border-[var(--color-border-control)]',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex items-center justify-center w-4 h-4 rounded-[var(--radius-full)] transition-transform duration-[var(--motion-fast)]',
            isOn
              ? 'translate-x-6 bg-[var(--color-action-primary-text)]'
              : 'translate-x-1 bg-[var(--color-text-secondary)]',
          )}
        />
      </button>
    </div>
  );
};

/* ==========================================================================
   ChoiceTiles (§14.3)
   Radio group presented as visual tiles with icon and example.
   ========================================================================== */
export interface ChoiceTileOption {
  value: string;
  title: string;
  example: string;
  icon: React.ReactNode;
}

export interface ChoiceTilesProps {
  label: string;
  name: string;
  options: ChoiceTileOption[];
  value: string;
  onChange: (value: string) => void;
  columns?: 2 | 3;
  className?: string;
}

export const ChoiceTiles: React.FC<ChoiceTilesProps> = ({
  label,
  name,
  options,
  value,
  onChange,
  columns = 3,
  className,
}) => {
  return (
    <fieldset className={cn('border-0 p-0 m-0 flex flex-col gap-3', className)}>
      <legend className="type-label text-[var(--color-text-primary)]">{label}</legend>
      <div
        className={cn(
          'grid grid-cols-1 gap-3',
          columns === 2 ? 'md:grid-cols-2' : 'md:grid-cols-3',
        )}
      >
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <label
              key={opt.value}
              className={cn(
                'relative flex flex-col gap-2 p-4 rounded-[var(--radius-m)] border cursor-pointer transition-colors duration-[var(--motion-fast)]',
                selected
                  ? 'border-2 border-[var(--color-action-primary)] bg-[var(--color-bg-selected)]'
                  : 'border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] hover:border-[var(--color-border-control)]',
              )}
            >
              <input
                type="radio"
                name={name}
                value={opt.value}
                checked={selected}
                onChange={() => onChange(opt.value)}
                className="sr-only"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--color-text-primary)]" aria-hidden="true">
                  {opt.icon}
                </span>
                {selected && (
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-[var(--radius-xs)] bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)]">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                )}
              </div>
              <span className="type-heading-s text-[var(--color-text-primary)]">{opt.title}</span>
              <span className="type-body-s text-[var(--color-text-secondary)]">{opt.example}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
};

/* ==========================================================================
   Stepper (§14.3)
   Numbered steps; completed steps clickable. Side and compact variants.
   ========================================================================== */
export interface StepItem {
  id: string;
  label: string;
  description?: string;
  hasError?: boolean;
}

export interface StepperProps {
  steps: StepItem[];
  currentIndex: number;
  onStepSelect?: (index: number) => void;
  variant?: 'side' | 'compact';
  className?: string;
}

export const Stepper: React.FC<StepperProps> = ({
  steps,
  currentIndex,
  onStepSelect,
  variant = 'side',
  className,
}) => {
  if (variant === 'compact') {
    const active = steps[currentIndex];
    return (
      <div className={cn('flex flex-col gap-2', className)}>
        <div className="flex items-center justify-between gap-2">
          <span className="type-eyebrow text-[var(--color-text-accent)]">
            Step {currentIndex + 1} of {steps.length}
          </span>
          <span className="type-label text-[var(--color-text-primary)]">{active?.label}</span>
        </div>
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, 1fr)` }}>
          {steps.map((step, idx) => {
            const isComplete = idx < currentIndex;
            const isCurrent = idx === currentIndex;
            return (
              <div
                key={step.id}
                aria-hidden="true"
                className={cn(
                  'h-1.5 rounded-[var(--radius-xs)]',
                  step.hasError
                    ? 'bg-[var(--color-error)]'
                    : isCurrent || isComplete
                      ? 'bg-[var(--color-action-primary)]'
                      : 'bg-[var(--color-border-subtle)]',
                )}
              />
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <nav aria-label="Form steps" className={className}>
      <ol className="flex flex-col gap-1">
        {steps.map((step, idx) => {
          const isComplete = idx < currentIndex;
          const isCurrent = idx === currentIndex;
          const isClickable = Boolean(onStepSelect && isComplete);

          const content = (
            <span className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex items-center justify-center w-6 h-6 rounded-[var(--radius-xs)] type-mono-s shrink-0 mt-0.5 border',
                  step.hasError
                    ? 'border-[var(--color-error)] bg-[var(--color-bg-error)] text-[var(--color-error)]'
                    : isCurrent
                      ? 'border-[var(--color-action-primary)] bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)]'
                      : isComplete
                        ? 'border-[var(--color-success)] bg-[var(--color-bg-success)] text-[var(--color-success)]'
                        : 'border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] text-[var(--color-text-muted)]',
                )}
              >
                {isComplete && !step.hasError ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  idx + 1
                )}
              </span>
              <span className="flex flex-col text-left">
                <span
                  className={cn(
                    'type-label',
                    isCurrent
                      ? 'text-[var(--color-text-primary)] font-semibold'
                      : isComplete
                        ? 'text-[var(--color-text-primary)]'
                        : 'text-[var(--color-text-muted)]',
                  )}
                >
                  {step.label}
                </span>
                {step.description && (
                  <span className="type-body-s text-[var(--color-text-muted)]">
                    {step.description}
                  </span>
                )}
              </span>
            </span>
          );

          return (
            <li key={step.id}>
              {isClickable ? (
                <button
                  type="button"
                  onClick={() => onStepSelect?.(idx)}
                  className="w-full px-3 py-2.5 rounded-[var(--radius-s)] hover:bg-[var(--color-bg-sunken)] transition-colors text-left"
                >
                  {content}
                </button>
              ) : (
                <div
                  aria-current={isCurrent ? 'step' : undefined}
                  className={cn(
                    'px-3 py-2.5 rounded-[var(--radius-s)]',
                    isCurrent && 'bg-[var(--color-bg-selected)]',
                  )}
                >
                  {content}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
