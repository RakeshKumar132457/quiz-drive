/**
 * Utilities for native <dialog> modals following modern-web-guidance:
 * - Uses native showModal() and closedby="any" for light dismiss
 * - Adds pointerdown/pointerup outside-rect fallback when closedBy is unsupported (e.g., Safari)
 * - Resets dialog.returnValue to '' after reading it on close so stale values never leak
 */

function isOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

export interface DialogHandle {
  open: () => void;
  close: (returnValue?: string) => void;
  destroy: () => void;
}

export function enhanceModalDialog(
  dialog: HTMLDialogElement,
  onClose?: (returnValue: string) => void
): DialogHandle {
  const supportsClosedBy =
    typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;

  let pressedOutside = false;

  const handlePointerDown = (event: PointerEvent): void => {
    pressedOutside = isOutsideDialog(event, dialog);
  };

  const handlePointerUp = (event: PointerEvent): void => {
    if (pressedOutside && isOutsideDialog(event, dialog) && dialog.open) {
      dialog.close('');
    }
    pressedOutside = false;
  };

  const shouldAttachLightDismissFallback =
    !supportsClosedBy && dialog.getAttribute('closedby') === 'any';

  if (shouldAttachLightDismissFallback) {
    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);
  }

  const handleClose = (): void => {
    const value = dialog.returnValue;
    dialog.returnValue = '';
    onClose?.(value);
  };

  dialog.addEventListener('close', handleClose);

  return {
    open: () => {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    },
    close: (returnValue: string = '') => {
      if (dialog.open) {
        if (typeof dialog.close === 'function') {
          dialog.close(returnValue);
        } else {
          dialog.removeAttribute('open');
          onClose?.(returnValue);
        }
      }
    },
    destroy: () => {
      dialog.removeEventListener('close', handleClose);
      if (shouldAttachLightDismissFallback) {
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointerup', handlePointerUp);
      }
    },
  };
}
