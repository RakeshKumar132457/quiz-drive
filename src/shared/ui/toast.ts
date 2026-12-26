export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

let toastContainer: HTMLElement | null = null;

function ensureToastContainer(): HTMLElement {
  if (toastContainer && document.body.contains(toastContainer)) {
    return toastContainer;
  }
  const el = document.createElement('div');
  el.className = 'qd-toast-stack';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  document.body.appendChild(el);
  toastContainer = el;
  return el;
}

export function showToast(message: string, tone: ToastTone = 'info', durationMs: number = 3200): void {
  const stack = ensureToastContainer();
  const toast = document.createElement('div');
  toast.className = `qd-toast qd-toast--${tone}`;
  toast.textContent = message;
  stack.appendChild(toast);

  window.setTimeout(() => {
    toast.classList.add('qd-toast--exit');
    window.setTimeout(() => {
      toast.remove();
    }, 260);
  }, durationMs);
}
