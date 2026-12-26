/**
 * Synchronizes native :user-invalid validation state with ARIA attributes
 * (aria-invalid, dynamic aria-describedby via data-error, and a single polite live region)
 * plus a WeakMap fallback for browsers without :user-invalid support.
 */

type ValidatableField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

let sharedAnnouncer: HTMLDivElement | null = null;
let announceTimer: number | undefined;
let announcedField: Element | null = null;

function getAnnouncer(): HTMLDivElement {
  if (sharedAnnouncer && document.body.contains(sharedAnnouncer)) {
    return sharedAnnouncer;
  }
  const el = document.createElement('div');
  el.setAttribute('aria-live', 'polite');
  el.className = 'visually-hidden';
  el.dataset.role = 'validation-announcer';
  document.body.appendChild(el);
  sharedAnnouncer = el;
  return el;
}

function isValidatableField(target: EventTarget | null): target is ValidatableField {
  return (
    target instanceof HTMLElement &&
    target.matches('input, select, textarea') &&
    typeof (target as HTMLInputElement).checkValidity === 'function'
  );
}

function spokenText(node: HTMLElement): string {
  const copy = node.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => {
    n.replaceWith(`${n.getAttribute('aria-label')}: `);
  });
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function linkError(el: ValidatableField, shown: boolean): void {
  const errorId = el.dataset.error;
  if (!errorId) return;
  const ids = (el.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter((id) => id && id !== errorId);
  if (shown) {
    ids.push(errorId);
  }
  if (ids.length > 0) {
    el.setAttribute('aria-describedby', ids.join(' '));
  } else {
    el.removeAttribute('aria-describedby');
  }
}

function announceError(el: ValidatableField): void {
  const errorId = el.dataset.error;
  if (!errorId) return;
  const errorEl = document.getElementById(errorId);
  if (!errorEl) return;

  const labelEl = 'labels' in el && el.labels?.[0] ? el.labels[0] : null;
  const labelPrefix = labelEl ? `${spokenText(labelEl)}: ` : '';
  const announcer = getAnnouncer();

  window.clearTimeout(announceTimer);
  announcer.textContent = '';
  announcedField = el;
  announceTimer = window.setTimeout(() => {
    announcer.textContent = labelPrefix + spokenText(errorEl);
  }, 500);
}

function supportsUserInvalidSelector(): boolean {
  try {
    return typeof CSS !== 'undefined' && CSS.supports('selector(:user-invalid)');
  } catch {
    return false;
  }
}

export function attachAccessibleValidation(form: HTMLFormElement): () => void {
  const hasNativeUserInvalid = supportsUserInvalidSelector();
  const flagged = new WeakSet<Element>();
  const announced = new WeakSet<Element>();
  const dirtyState = new WeakMap<Element, { hasInteracted: boolean; hasCommitted: boolean }>();

  const isFieldUserInvalid = (el: ValidatableField): boolean => {
    let nativeMatch = false;
    if (hasNativeUserInvalid) {
      try {
        nativeMatch = el.matches(':user-invalid');
      } catch {
        nativeMatch = false;
      }
    }
    if (nativeMatch) return true;
    const state = dirtyState.get(el);
    return Boolean(state?.hasCommitted && !el.validity.valid);
  };

  const syncAria = (el: ValidatableField, shouldAnnounce: boolean = false): void => {
    const invalid = isFieldUserInvalid(el);

    const state = dirtyState.get(el);
    const committed = Boolean(state?.hasCommitted);
    if (!hasNativeUserInvalid || (committed && !el.validity.valid)) {
      el.classList.toggle('user-invalid-fallback', invalid);
      el.classList.toggle('user-valid-fallback', committed && el.validity.valid);
    } else {
      el.classList.remove('user-invalid-fallback', 'user-valid-fallback');
    }

    if (invalid) {
      if (shouldAnnounce && !announced.has(el)) {
        announceError(el);
        announced.add(el);
      }
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el && sharedAnnouncer) {
        window.clearTimeout(announceTimer);
        sharedAnnouncer.textContent = '';
      }
    }
  };

  // Initialize every field with aria-invalid="false" so screen readers do not announce premature errors
  form.querySelectorAll<ValidatableField>('input, select, textarea').forEach((el) => {
    el.setAttribute('aria-invalid', 'false');
    linkError(el, false);
  });

  const onBlur = (event: Event): void => {
    if (!isValidatableField(event.target)) return;
    const state = dirtyState.get(event.target) ?? { hasInteracted: false, hasCommitted: false };
    if (state.hasInteracted) {
      state.hasCommitted = true;
    }
    dirtyState.set(event.target, state);
    syncAria(event.target, true);
  };

  const onInput = (event: Event): void => {
    if (!isValidatableField(event.target)) return;
    const state = dirtyState.get(event.target) ?? { hasInteracted: false, hasCommitted: false };
    state.hasInteracted = true;
    dirtyState.set(event.target, state);
    if (event.target.hasAttribute('aria-invalid')) {
      syncAria(event.target, false);
    }
  };

  const onChange = (event: Event): void => {
    if (!isValidatableField(event.target)) return;
    const state = dirtyState.get(event.target) ?? { hasInteracted: false, hasCommitted: false };
    state.hasInteracted = true;
    state.hasCommitted = true;
    dirtyState.set(event.target, state);
    syncAria(event.target, true);
  };

  const onInvalid = (event: Event): void => {
    if (!isValidatableField(event.target)) return;
    dirtyState.set(event.target, { hasInteracted: true, hasCommitted: true });
    announced.add(event.target);
    syncAria(event.target, false);
  };

  const onReset = (): void => {
    window.setTimeout(() => {
      form.querySelectorAll<ValidatableField>('input, select, textarea').forEach((el) => {
        dirtyState.delete(el);
        el.classList.remove('user-invalid-fallback', 'user-valid-fallback');
        flagged.delete(el);
        announced.delete(el);
        el.setAttribute('aria-invalid', 'false');
        linkError(el, false);
      });
    }, 0);
  };

  form.addEventListener('blur', onBlur, true);
  form.addEventListener('input', onInput);
  form.addEventListener('change', onChange, true);
  form.addEventListener('invalid', onInvalid, true);
  form.addEventListener('reset', onReset);

  return () => {
    form.removeEventListener('blur', onBlur, true);
    form.removeEventListener('input', onInput);
    form.removeEventListener('change', onChange, true);
    form.removeEventListener('invalid', onInvalid, true);
    form.removeEventListener('reset', onReset);
  };
}
