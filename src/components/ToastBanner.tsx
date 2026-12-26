import { Check, AlertCircle, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  kind: 'success' | 'error';
  text: string;
}

interface ToastBannerProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  if (!toast) return null;

  const isError = toast.kind === 'error';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-5 right-5 z-50 max-w-sm"
    >
      <div
        className={`flex items-center gap-3 px-4 py-3 rounded-xl border shadow-lg text-sm font-medium transition-opacity duration-150 ${
          isError
            ? 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
            : 'bg-[#141413] border-[#262624] text-white'
        }`}
      >
        {isError ? (
          <AlertCircle className="w-4 h-4 shrink-0 text-[#dc2626]" />
        ) : (
          <Check className="w-4 h-4 shrink-0 text-[#93c5fd]" />
        )}
        <span className="leading-snug">{toast.text}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className={`ml-1 p-1 rounded-md transition-colors cursor-pointer ${
            isError ? 'hover:bg-[#fee2e2]' : 'hover:bg-white/10'
          }`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
