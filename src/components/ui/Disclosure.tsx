import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../utils/ui';

/* ==========================================================================
   Tooltip (§14.4, §14.10)
   Short, non-interactive; hover and focus; Escape dismisses.
   ========================================================================== */
export interface TooltipProps {
  content: string;
  children: React.ReactElement<React.HTMLAttributes<HTMLElement>>;
  side?: 'top' | 'bottom';
}

export const Tooltip: React.FC<TooltipProps> = ({ content, children, side = 'top' }) => {
  const [open, setOpen] = useState(false);
  const tooltipId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {React.cloneElement(children, {
        'aria-describedby': open ? tooltipId : children.props['aria-describedby'],
      })}
      {open && (
        <span
          id={tooltipId}
          role="tooltip"
          className={cn(
            'pointer-events-none absolute left-1/2 -translate-x-1/2 z-[var(--z-tooltip)]',
            'px-2.5 py-1.5 rounded-[var(--radius-s)] shadow-[var(--shadow-2)]',
            'bg-[var(--graphite-900)] text-[var(--pearl-0)] border border-[var(--slate-800)]',
            'type-body-s whitespace-nowrap max-w-[240px]',
            side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
          )}
        >
          {content}
        </span>
      )}
    </span>
  );
};

/* ==========================================================================
   Tabs (§14.4)
   Line style with 2px emphasis indicator; arrow-key navigation.
   ========================================================================== */
export interface TabItem {
  id: string;
  label: string;
  count?: number;
  disabled?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
  className?: string;
}

export const Tabs: React.FC<TabsProps> = ({
  items,
  activeId,
  onChange,
  ariaLabel = 'Section tabs',
  className,
}) => {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const enabledIndices = items
      .map((item, i) => (!item.disabled ? i : -1))
      .filter((i) => i !== -1);
    if (enabledIndices.length === 0) return;

    const currentPos = enabledIndices.indexOf(idx);
    let nextIdx: number | null = null;

    if (e.key === 'ArrowRight') {
      nextIdx = enabledIndices[(currentPos + 1) % enabledIndices.length];
    } else if (e.key === 'ArrowLeft') {
      nextIdx = enabledIndices[(currentPos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (e.key === 'Home') {
      nextIdx = enabledIndices[0];
    } else if (e.key === 'End') {
      nextIdx = enabledIndices[enabledIndices.length - 1];
    }

    if (nextIdx !== null) {
      e.preventDefault();
      onChange(items[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'flex items-center gap-1 border-b border-[var(--color-border-subtle)] overflow-x-auto',
        className,
      )}
    >
      {items.map((item, idx) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={item.disabled}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              'relative inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] lg:min-h-[40px]',
              'type-label whitespace-nowrap shrink-0 transition-colors duration-[var(--motion-fast)]',
              'border-b-2 -mb-px',
              isActive
                ? 'border-[var(--color-action-primary)] text-[var(--color-text-primary)] font-semibold'
                : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)]',
              item.disabled && 'opacity-45 cursor-not-allowed',
            )}
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span className="type-mono-s text-[var(--color-text-muted)] tabular-nums-lining">
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

/* ==========================================================================
   SegmentedControl (§14.4)
   2–4 mutually exclusive view modes.
   ========================================================================== */
export interface SegmentedOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
}

export interface SegmentedControlProps {
  options: SegmentedOption[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}

export const SegmentedControl: React.FC<SegmentedControlProps> = ({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
  className,
}) => {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex max-w-full overflow-x-auto items-center p-1 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)]',
        disabled && 'opacity-50 pointer-events-none',
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 px-3 min-h-[36px] lg:min-h-[30px]',
              'rounded-[var(--radius-xs)] type-label whitespace-nowrap shrink-0',
              'transition-colors duration-[var(--motion-fast)]',
              active
                ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-1)] font-semibold'
                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]',
            )}
          >
            {option.icon && (
              <span className="inline-flex shrink-0" aria-hidden="true">
                {option.icon}
              </span>
            )}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
};

/* ==========================================================================
   Accordion (§14.4)
   Headings are buttons with aria-expanded.
   ========================================================================== */
export interface AccordionItem {
  id: string;
  title: string;
  summary?: string;
  content: React.ReactNode;
}

export interface AccordionProps {
  items: AccordionItem[];
  allowMultiple?: boolean;
  defaultOpenIds?: string[];
  className?: string;
}

export const Accordion: React.FC<AccordionProps> = ({
  items,
  allowMultiple = false,
  defaultOpenIds = [],
  className,
}) => {
  const [openIds, setOpenIds] = useState<string[]>(defaultOpenIds);
  const baseId = useId();

  const toggleItem = (id: string) => {
    setOpenIds((prev) => {
      const isOpen = prev.includes(id);
      if (isOpen) {
        return prev.filter((item) => item !== id);
      }
      return allowMultiple ? [...prev, id] : [id];
    });
  };

  return (
    <div
      className={cn(
        'divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] bg-[var(--color-bg-surface)]',
        className,
      )}
    >
      {items.map((item) => {
        const isOpen = openIds.includes(item.id);
        const panelId = `${baseId}-${item.id}-panel`;
        const triggerId = `${baseId}-${item.id}-trigger`;
        return (
          <div key={item.id}>
            <h3 className="m-0">
              <button
                id={triggerId}
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => toggleItem(item.id)}
                className="w-full flex items-center justify-between gap-4 px-5 py-4 min-h-[48px] text-left hover:bg-[var(--color-bg-sunken)]/50 transition-colors duration-[var(--motion-fast)]"
              >
                <span className="flex flex-col gap-0.5">
                  <span className="type-heading-s text-[var(--color-text-primary)]">
                    {item.title}
                  </span>
                  {item.summary && !isOpen && (
                    <span className="type-body-s text-[var(--color-text-muted)]">
                      {item.summary}
                    </span>
                  )}
                </span>
                <ChevronDown
                  className={cn(
                    'h-4 w-4 shrink-0 text-[var(--color-text-secondary)] transition-transform duration-[var(--motion-fast)]',
                    isOpen && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </button>
            </h3>
            {isOpen && (
              <div
                id={panelId}
                role="region"
                aria-labelledby={triggerId}
                className="px-5 pb-5 pt-1 type-body-m text-[var(--color-text-secondary)]"
              >
                {item.content}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

/* ==========================================================================
   Breadcrumbs (§8.4, §14.4)
   Current item is not a link. Supports full and back-only (mobile) variants.
   ========================================================================== */
export interface BreadcrumbItem {
  label: string;
  href?: string;
  onClick?: () => void;
}

export interface BreadcrumbsProps {
  items: BreadcrumbItem[];
  variant?: 'full' | 'back-only';
  className?: string;
}

export const Breadcrumbs: React.FC<BreadcrumbsProps> = ({
  items,
  variant = 'full',
  className,
}) => {
  if (items.length === 0) return null;

  if (variant === 'back-only' && items.length >= 2) {
    const parent = items[items.length - 2];
    return (
      <nav aria-label="Breadcrumb" className={className}>
        {parent.href ? (
          <a
            href={parent.href}
            onClick={(e) => {
              if (parent.onClick) {
                e.preventDefault();
                parent.onClick();
              }
            }}
            className="inline-flex items-center gap-1 type-label text-[var(--color-link)] hover:underline underline-offset-4 min-h-[44px]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>{parent.label}</span>
          </a>
        ) : (
          <button
            type="button"
            onClick={parent.onClick}
            className="inline-flex items-center gap-1 type-label text-[var(--color-link)] hover:underline underline-offset-4 min-h-[44px]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>{parent.label}</span>
          </button>
        )}
      </nav>
    );
  }

  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className="flex flex-wrap items-center gap-1.5 type-body-s text-[var(--color-text-muted)]">
        {items.map((item, idx) => {
          const isCurrent = idx === items.length - 1;
          return (
            <li key={`${item.label}-${idx}`} className="inline-flex items-center gap-1.5">
              {idx > 0 && (
                <ChevronRight
                  className="h-3.5 w-3.5 text-[var(--color-text-muted)] shrink-0"
                  aria-hidden="true"
                />
              )}
              {isCurrent ? (
                <span
                  aria-current="page"
                  className="text-[var(--color-text-primary)] font-medium"
                >
                  {item.label}
                </span>
              ) : item.href ? (
                <a
                  href={item.href}
                  onClick={(e) => {
                    if (item.onClick) {
                      e.preventDefault();
                      item.onClick();
                    }
                  }}
                  className="text-[var(--color-text-secondary)] hover:text-[var(--color-link)] hover:underline underline-offset-4"
                >
                  {item.label}
                </a>
              ) : (
                <button
                  type="button"
                  onClick={item.onClick}
                  className="text-[var(--color-text-secondary)] hover:text-[var(--color-link)] hover:underline underline-offset-4"
                >
                  {item.label}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

/* ==========================================================================
   DropdownMenu (§14.4)
   Actions only; arrow-key navigation; Escape closes.
   ========================================================================== */
export interface DropdownMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  onSelect: () => void;
}

export interface DropdownMenuProps {
  triggerLabel: string;
  triggerIcon?: React.ReactNode;
  items: DropdownMenuItem[];
  align?: 'left' | 'right';
  className?: string;
}

export const DropdownMenu: React.FC<DropdownMenuProps> = ({
  triggerLabel,
  triggerIcon,
  items,
  align = 'right',
  className,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const handleMenuKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const enabled = items
      .map((item, i) => (!item.disabled ? i : -1))
      .filter((i) => i !== -1);
    if (enabled.length === 0) return;

    const pos = enabled.indexOf(idx);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      itemRefs.current[enabled[(pos + 1) % enabled.length]]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      itemRefs.current[enabled[(pos - 1 + enabled.length) % enabled.length]]?.focus();
    }
  };

  return (
    <div ref={containerRef} className={cn('relative inline-block', className)}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) {
            requestAnimationFrame(() => {
              const firstEnabled = items.findIndex((i) => !i.disabled);
              if (firstEnabled >= 0) {
                itemRefs.current[firstEnabled]?.focus();
              }
            });
          }
        }}
        className="inline-flex items-center gap-2 px-3.5 min-h-[44px] lg:min-h-[40px] rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] type-label whitespace-nowrap hover:bg-[var(--color-bg-sunken)] transition-colors duration-[var(--motion-fast)]"
      >
        {triggerIcon && (
          <span className="inline-flex shrink-0" aria-hidden="true">
            {triggerIcon}
          </span>
        )}
        <span>{triggerLabel}</span>
        <ChevronDown
          className={cn(
            'h-4 w-4 text-[var(--color-text-secondary)] transition-transform duration-[var(--motion-fast)]',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          className={cn(
            'absolute mt-1.5 min-w-[200px] z-[var(--z-drawer)] py-1',
            'rounded-[var(--radius-m)] border border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] shadow-[var(--shadow-2)]',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {items.map((item, idx) => (
            <button
              key={item.id}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onKeyDown={(e) => handleMenuKeyDown(e, idx)}
              onClick={() => {
                item.onSelect();
                setOpen(false);
              }}
              className={cn(
                'w-full flex items-center gap-2.5 px-3.5 py-2.5 min-h-[40px] text-left type-body-s transition-colors',
                item.tone === 'danger'
                  ? 'text-[var(--color-error)] hover:bg-[var(--color-bg-error)]'
                  : 'text-[var(--color-text-primary)] hover:bg-[var(--color-bg-sunken)]',
                item.disabled && 'opacity-45 cursor-not-allowed',
              )}
            >
              {item.icon && (
                <span className="inline-flex shrink-0" aria-hidden="true">
                  {item.icon}
                </span>
              )}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
