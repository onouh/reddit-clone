import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/**
 * Accessible modal wrapper with Escape-key dismissal, backdrop click close,
 * body scroll lock, and light/dark Shreddit styling.
 */
export default function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = '528px',
  showCloseButton = true,
  className = '',
  contentClassName = '',
  ariaLabel,
}) {
  const dialogRef = useRef(null);
  const previousActiveRef = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;

    previousActiveRef.current = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    const focusTimer = window.setTimeout(() => {
      if (dialogRef.current && !dialogRef.current.contains(document.activeElement)) {
        dialogRef.current.focus();
      }
    }, 0);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      if (previousActiveRef.current && typeof previousActiveRef.current.focus === 'function') {
        previousActiveRef.current.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose?.();
        }
      }}
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || (typeof title === 'string' ? title : 'Dialog')}
        style={{
          maxWidth,
          backgroundColor: 'var(--bg-modal)',
          color: 'var(--text-default)',
          boxShadow: 'var(--shadow-modal)',
          border: '1px solid var(--border-weak)',
        }}
        className={`relative w-full max-h-[90vh] overflow-y-auto rounded-2xl focus:outline-none ${className}`}
      >
        {(title || showCloseButton) && (
          <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-2">
            <div className="min-w-0">
              {title && (
                <h2 className="text-[20px] font-bold leading-tight text-text-strong truncate">
                  {title}
                </h2>
              )}
            </div>
            {showCloseButton && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bg-pill text-text-strong hover:bg-bg-hover transition-colors"
              >
                <X className="h-4 w-4" strokeWidth={2.25} />
              </button>
            )}
          </div>
        )}
        <div className={contentClassName || 'px-6 pb-6 pt-2'}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}
