import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idCounterRef = useRef(0);
  const timersRef = useRef(new Map());

  const dismissToast = useCallback((id) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message, variant = 'info', duration = 3500) => {
      if (!message) return;
      idCounterRef.current += 1;
      const id = idCounterRef.current;

      setToasts((prev) => [...prev.slice(-3), { id, message: String(message), variant }]);

      const timer = window.setTimeout(() => {
        dismissToast(id);
      }, duration);
      timersRef.current.set(id, timer);
    },
    [dismissToast],
  );

  const value = useMemo(
    () => ({
      showToast,
      dismissToast,
      toast: {
        success: (msg, duration) => showToast(msg, 'success', duration),
        error: (msg, duration) => showToast(msg, 'error', duration),
        info: (msg, duration) => showToast(msg, 'info', duration),
      },
    }),
    [showToast, dismissToast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed bottom-5 left-1/2 z-[70] flex -translate-x-1/2 flex-col items-center gap-2 px-4 w-full max-w-[420px]"
      >
        {toasts.map((t) => {
          const Icon =
            t.variant === 'success'
              ? CheckCircle2
              : t.variant === 'error'
                ? AlertCircle
                : Info;
          const accentColor =
            t.variant === 'success'
              ? 'var(--mod-green)'
              : t.variant === 'error'
                ? 'var(--brand-orange)'
                : 'var(--link-blue)';

          return (
            <div
              key={t.id}
              role="status"
              style={{
                backgroundColor: 'var(--btn-primary-bg)',
                color: 'var(--btn-primary-text)',
                boxShadow: 'var(--shadow-popover)',
              }}
              className="shreddit-toast-in pointer-events-auto flex w-full items-center gap-2.5 rounded-full px-4 py-2.5 text-[13px] font-medium"
            >
              <Icon className="h-4 w-4 shrink-0" style={{ color: accentColor }} />
              <span className="flex-1 min-w-0 truncate">{t.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss notification"
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full opacity-75 hover:opacity-100 transition-opacity"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      showToast: () => {},
      dismissToast: () => {},
      toast: { success: () => {}, error: () => {}, info: () => {} },
    };
  }
  return ctx;
}

export default ToastProvider;
