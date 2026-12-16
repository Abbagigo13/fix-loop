import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

function ToastIcon({ type }) {
  if (type === "success") return <CheckCircle2 size={17} />;
  if (type === "error") return <AlertTriangle size={17} />;
  return <Info size={17} />;
}

export default function Toasts({ toasts, onDismiss }) {
  return (
    <div className="toast-region" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast is-${toast.type}`} role="status">
          <span className="toast-icon">
            <ToastIcon type={toast.type} />
          </span>
          <div className="toast-content">
            <div className="toast-title">{toast.title}</div>
            {toast.message ? <div className="toast-message">{toast.message}</div> : null}
          </div>
          <button
            type="button"
            className="toast-close"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
