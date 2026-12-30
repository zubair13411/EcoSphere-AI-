import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cn, computeProgressPercent } from '../../utils/ui';
import { Button } from './Button';
import { TextField } from './FormControls';

/* ==========================================================================
   ProgressBar (§14.10, §19)
   ========================================================================== */
export interface ProgressBarProps {
  value?: number;
  max?: number;
  label: string;
  variant?: 'determinate' | 'indeterminate';
  state?: 'default' | 'error';
  className?: string;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  value = 0,
  max = 100,
  label,
  variant = 'determinate',
  state = 'default',
  className,
}) => {
  const percent = computeProgressPercent(value, max);
  const labelId = useId();

  return (
    <div className={cn('w-full flex flex-col gap-1.5', className)}>
      <div className="flex items-center justify-between gap-3">
        <span id={labelId} className="type-body-s text-[var(--color-text-secondary)]">
          {label}
        </span>
        {variant === 'determinate' && (
          <span className="type-mono-s text-[var(--color-text-muted)] tabular-nums-lining">
            {percent}%
          </span>
        )}
      </div>
      <div
        role="progressbar"
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={variant === 'determinate' ? value : undefined}
        className="w-full h-2 rounded-[var(--radius-xs)] bg-[var(--color-bg-sunken)] overflow-hidden border border-[var(--color-border-subtle)]"
      >
        <div
          className={cn(
            'h-full transition-all duration-[var(--motion-base)]',
            state === 'error'
              ? 'bg-[var(--color-error)]'
              : 'bg-[var(--color-action-primary)]',
            variant === 'indeterminate' && 'w-2/5 animate-pulse',
          )}
          style={variant === 'determinate' ? { width: `${percent}%` } : undefined}
        />
      </div>
    </div>
  );
};

/* ==========================================================================
   Dialog (§14.8)
   Max 560px; focus trap; returns focus; Escape closes unless isBusy.
   ========================================================================== */
export interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'full';
  isForm?: boolean;
  isBusy?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const Dialog: React.FC<DialogProps> = ({
  isOpen,
  onClose,
  title,
  description,
  size = 'md',
  isForm = false,
  isBusy = false,
  children,
  footer,
}) => {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const focusFirst = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        panel.focus();
      }
    };
    const raf = requestAnimationFrame(focusFirst);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Tab' && panelRef.current) {
        const focusable = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [isOpen, isBusy, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center p-0 sm:p-4"
      role="presentation"
    >
      <div
        aria-hidden="true"
        onClick={() => !isBusy && onClose()}
        className="fixed inset-0 bg-[var(--color-overlay)]"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={cn(
          'relative z-10 w-full flex flex-col bg-[var(--color-bg-raised)] border border-[var(--color-border-strong)] shadow-[var(--shadow-3)]',
          size === 'full' || isForm
            ? 'h-full sm:h-auto sm:max-h-[90vh] sm:rounded-[var(--radius-l)]'
            : 'max-h-[90vh] rounded-[var(--radius-l)] mx-4 sm:mx-0',
          size === 'sm' ? 'sm:max-w-[420px]' : size === 'full' ? 'sm:max-w-[760px]' : 'sm:max-w-[560px]',
        )}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[var(--color-border-subtle)]">
          <div>
            <h2 id={titleId} className="type-heading-m text-[var(--color-text-primary)]">
              {title}
            </h2>
            {description && (
              <p id={descId} className="type-body-s text-[var(--color-text-secondary)] mt-1">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Close dialog"
            className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-[var(--radius-xs)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] disabled:opacity-45"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1">{children}</div>

        {footer && (
          <div className="px-5 py-4 border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40 flex flex-wrap items-center justify-end gap-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

/* ==========================================================================
   ConfirmDialog (§14.8, §13.9)
   States consequence; safe option focused first; verb labels; optional typed confirmation.
   ========================================================================== */
export interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  consequence: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  requiredText?: string;
  isBusy?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  consequence,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  requiredText,
  isBusy = false,
}) => {
  const [typedValue, setTypedValue] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isOpen) {
      setTypedValue('');
      requestAnimationFrame(() => {
        cancelRef.current?.focus();
      });
    }
  }, [isOpen]);

  const canConfirm = !requiredText || typedValue.trim() === requiredText;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="sm"
      isBusy={isBusy}
      footer={
        <>
          <Button
            ref={cancelRef}
            variant="secondary"
            size="md"
            disabled={isBusy}
            onClick={onClose}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            size="md"
            isLoading={isBusy}
            disabled={!canConfirm}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="type-body-m text-[var(--color-text-secondary)]">{consequence}</p>
        {requiredText && (
          <TextField
            label={`Type ${requiredText} to confirm`}
            value={typedValue}
            onChange={(e) => setTypedValue(e.target.value)}
            placeholder={requiredText}
          />
        )}
      </div>
    </Dialog>
  );
};

/* ==========================================================================
   Drawer (§14.8, §16)
   400-480px right side on md+; bottom sheet on phones.
   ========================================================================== */
export interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  placement?: 'right' | 'bottom';
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const Drawer: React.FC<DrawerProps> = ({
  isOpen,
  onClose,
  title,
  description,
  placement = 'right',
  children,
  footer,
}) => {
  const titleId = useId();
  const drawerRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const raf = requestAnimationFrame(() => {
      const closeBtn = drawerRef.current?.querySelector<HTMLElement>('button');
      closeBtn?.focus();
    });

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', handleKey);
      previousFocusRef.current?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[var(--z-drawer)] flex" role="presentation">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-[var(--color-overlay)]"
      />
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          'relative z-10 bg-[var(--color-bg-raised)] border-[var(--color-border-strong)] shadow-[var(--shadow-3)] flex flex-col',
          placement === 'bottom'
            ? 'mt-auto w-full max-h-[85dvh] rounded-t-[var(--radius-l)] border-t'
            : 'mt-auto md:mt-0 md:ml-auto w-full md:w-[440px] max-h-[85dvh] md:max-h-none md:h-full rounded-t-[var(--radius-l)] md:rounded-none border-t md:border-t-0 md:border-l',
        )}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[var(--color-border-subtle)]">
          <div>
            <h2 id={titleId} className="type-heading-m text-[var(--color-text-primary)]">
              {title}
            </h2>
            {description && (
              <p className="type-body-s text-[var(--color-text-secondary)] mt-0.5">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-[var(--radius-xs)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1">{children}</div>

        {footer && (
          <div className="px-5 py-4 border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40 flex items-center justify-end gap-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

/* ==========================================================================
   Toast (§14.8)
   Max 3 visible; 6s auto-dismiss for success/info; errors persist.
   ========================================================================== */
export interface ToastItem {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  message: string;
  action?: { label: string; onClick: () => void };
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const useToast = (): ToastContextValue => {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
      if (toast.tone !== 'error') {
        window.setTimeout(() => {
          dismissToast(id);
        }, 6000);
      }
    },
    [dismissToast],
  );

  const toneIcon = (tone: ToastItem['tone']) => {
    switch (tone) {
      case 'success':
        return <CheckCircle2 className="h-4 w-4 text-[var(--color-success)] shrink-0" />;
      case 'warning':
        return <AlertTriangle className="h-4 w-4 text-[var(--color-warning)] shrink-0" />;
      case 'error':
        return <XCircle className="h-4 w-4 text-[var(--color-error)] shrink-0" />;
      case 'info':
      default:
        return <Info className="h-4 w-4 text-[var(--color-info)] shrink-0" />;
    }
  };

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        aria-relevant="additions"
        className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-[380px] z-[var(--z-toast)] flex flex-col gap-2 pointer-events-none"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex items-start gap-3 p-3.5 rounded-[var(--radius-m)] bg-[var(--color-bg-raised)] border border-[var(--color-border-strong)] shadow-[var(--shadow-2)]"
          >
            <span className="mt-0.5" aria-hidden="true">
              {toneIcon(toast.tone)}
            </span>
            <div className="flex-1 min-w-0">
              <p className="type-body-s text-[var(--color-text-primary)]">{toast.message}</p>
              {toast.action && (
                <button
                  type="button"
                  onClick={() => {
                    toast.action?.onClick();
                    dismissToast(toast.id);
                  }}
                  className="mt-1 type-label text-[var(--color-link)] underline underline-offset-4"
                >
                  {toast.action.label}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="inline-flex items-center justify-center min-w-[32px] min-h-[32px] rounded-[var(--radius-xs)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};
