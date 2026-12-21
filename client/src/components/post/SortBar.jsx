import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Flame,
  Clock,
  Trophy,
  Sparkles,
  Check,
  Rows3,
  LayoutList,
} from 'lucide-react';

export const FEED_SORT_OPTIONS = [
  { value: 'hot', label: 'Hot', icon: Flame },
  { value: 'new', label: 'New', icon: Clock },
  { value: 'top', label: 'Top', icon: Trophy },
];

export const COMMENT_SORT_OPTIONS = [
  { value: 'best', label: 'Best', icon: Sparkles },
  { value: 'top', label: 'Top', icon: Trophy },
  { value: 'new', label: 'New', icon: Clock },
];

/**
 * Shreddit sort bar supporting dropdown mode (default) or pill-tabs mode.
 */
export default function SortBar({
  value = 'hot',
  onChange,
  options = FEED_SORT_OPTIONS,
  label = '',
  variant = 'dropdown', // 'dropdown' | 'pills'
  viewMode,
  onViewModeChange,
  className = '',
  showDivider = true,
}) {
  const [open, setOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const menuRef = useRef(null);
  const viewMenuRef = useRef(null);

  useEffect(() => {
    if (!open && !viewOpen) return undefined;
    const onPointerDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setOpen(false);
      }
      if (viewMenuRef.current && !viewMenuRef.current.contains(e.target)) {
        setViewOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setViewOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, viewOpen]);

  const active = options.find((opt) => opt.value === value) || options[0];

  if (variant === 'pills') {
    return (
      <div
        className={`flex flex-wrap items-center gap-2 ${
          showDivider ? 'pb-3 border-b border-border-weak' : ''
        } ${className}`}
        role="tablist"
        aria-label={label || 'Sort order'}
      >
        {label && (
          <span className="mr-1 text-[12px] font-semibold text-text-weak">{label}</span>
        )}
        {options.map((opt) => {
          const Icon = opt.icon;
          const isSelected = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => onChange?.(opt.value)}
              className="shreddit-pill h-8 px-3 text-[12px]"
              style={{
                backgroundColor: isSelected ? 'var(--bg-selected)' : 'transparent',
                color: isSelected ? 'var(--text-strong)' : 'var(--text-weak)',
              }}
            >
              {Icon && <Icon className="h-3.5 w-3.5" />}
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={`flex items-center justify-between gap-2 ${
        showDivider ? 'pb-2 border-b border-border-weak' : ''
      } ${className}`}
    >
      <div ref={menuRef} className="relative inline-flex items-center gap-2">
        {label && (
          <span className="text-[12px] font-medium text-text-weak">{label}</span>
        )}
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-haspopup="listbox"
          aria-expanded={open}
          className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold transition-colors hover:bg-bg-hover"
          style={{
            color: 'var(--text-weak)',
            backgroundColor: open ? 'var(--bg-hover)' : 'transparent',
          }}
        >
          <span>{active?.label}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>

        {open && (
          <div
            role="listbox"
            aria-label="Sort by"
            className="absolute left-0 top-9 z-30 min-w-[148px] overflow-hidden rounded-xl py-1.5"
            style={{
              backgroundColor: 'var(--bg-modal)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-text-weak">
              Sort by
            </div>
            {options.map((opt) => {
              const Icon = opt.icon;
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange?.(opt.value);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] font-medium transition-colors hover:bg-bg-hover"
                  style={{
                    color: isSelected ? 'var(--text-strong)' : 'var(--text-default)',
                    backgroundColor: isSelected ? 'var(--bg-weak)' : 'transparent',
                  }}
                >
                  <span className="inline-flex items-center gap-2">
                    {Icon && <Icon className="h-4 w-4 text-text-weak" />}
                    <span>{opt.label}</span>
                  </span>
                  {isSelected && <Check className="h-3.5 w-3.5 text-link-blue" />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {onViewModeChange && (
        <div ref={viewMenuRef} className="relative inline-flex items-center">
          <button
            type="button"
            onClick={() => setViewOpen((prev) => !prev)}
            aria-haspopup="listbox"
            aria-expanded={viewOpen}
            aria-label="Change feed view"
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold transition-colors hover:bg-bg-hover"
            style={{
              color: 'var(--text-weak)',
              backgroundColor: viewOpen ? 'var(--bg-hover)' : 'transparent',
            }}
          >
            {viewMode === 'compact' ? (
              <LayoutList className="h-3.5 w-3.5" />
            ) : (
              <Rows3 className="h-3.5 w-3.5" />
            )}
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${viewOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {viewOpen && (
            <div
              role="listbox"
              aria-label="Feed view"
              className="absolute right-0 top-9 z-30 min-w-[144px] overflow-hidden rounded-xl py-1.5"
              style={{
                backgroundColor: 'var(--bg-modal)',
                border: '1px solid var(--border-default)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-text-weak">
                View
              </div>
              {[
                { value: 'card', label: 'Card', icon: Rows3 },
                { value: 'compact', label: 'Compact', icon: LayoutList },
              ].map((opt) => {
                const OptIcon = opt.icon;
                const isSelected = (viewMode || 'card') === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onViewModeChange(opt.value);
                      setViewOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] font-medium transition-colors hover:bg-bg-hover"
                    style={{
                      color: isSelected ? 'var(--text-strong)' : 'var(--text-default)',
                      backgroundColor: isSelected ? 'var(--bg-weak)' : 'transparent',
                    }}
                  >
                    <span className="inline-flex items-center gap-2">
                      <OptIcon className="h-4 w-4 text-text-weak" />
                      <span>{opt.label}</span>
                    </span>
                    {isSelected && <Check className="h-3.5 w-3.5 text-link-blue" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
