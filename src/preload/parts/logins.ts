import { ipcRenderer } from 'electron';
import { fieldRole, findLoginFields, findUsernameOnly, type FieldInfo } from '../../core/loginForm.ts';
import { isPrimaryClick, isSubmitControl, isTextEntry, isVisibleBox, submittedUsername, type ControlInfo } from '../../core/loginWatch.ts';
import { SPA_SUCCESS_MS } from '../../core/pendingSave.ts';
import { PAGE_IPC } from '../../shared/types.ts';

/*
 * Login watcher, in the frame preload's isolated world. It reports login forms to main (form seen, submitted,
 * SPA success, a login field clicked) and fills the clicked form when main asks. It never submits a form and
 * gives the page nothing: no contextBridge, and its state lives only in this module (no expandos or data- attributes).
 * Main validates every payload and ignores frames that aren't http(s).
 */

const FORM_SEEN_DELAY_MS = 300;
const POLL_MS = 250;
const MAX_FORM_DEPTH = 10;
const SUBMIT_CANDIDATE = 'button, input[type=submit], input[type=image], [role=button]';
const CONTROL = 'button, input, [role=button]';

type Form = { inputs: HTMLInputElement[]; fields: FieldInfo[] };

let formSeenSent = false;
let usernameFirst: string | null = null; // this document's username-first step value
let clickedForm: WeakRef<Element> | null = null; // the form of the last clicked login field, for fillLogin
let stopPoll: (() => void) | null = null;

// Not offsetParent: it is null for position: fixed, and login modals often are.
function visible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return isVisibleBox({ boxes: el.getClientRects().length, width: r.width, height: r.height, visibility: getComputedStyle(el).visibility });
}

function controlInfo(control: Element): ControlInfo {
  return {
    tag: control.tagName,
    type: control instanceof HTMLButtonElement || control instanceof HTMLInputElement ? control.type : '',
    role: control.getAttribute('role') ?? '',
    label: [control instanceof HTMLInputElement ? control.value : (control.textContent ?? '').slice(0, 200),
      control.getAttribute('aria-label'), control.getAttribute('title')].filter(Boolean).join(' ').slice(0, 200),
  };
}

/** Up to MAX_FORM_DEPTH ancestors of `el`, nearest first, ending at document.body. */
function ancestors(el: Element): Element[] {
  const list: Element[] = [];
  for (let up = el.parentElement; up && list.length < MAX_FORM_DEPTH; up = up.parentElement) {
    list.push(up);
    if (up === document.body) break;
  }
  return list;
}

/**
 * The <form> around a field. Without one: the nearest ancestor holding a real submit control (an eye toggle beside
 * the password doesn't count, so the password still groups with the username above it), else the nearest holding
 * another visible text or password input, else the field's parent.
 */
function formOf(field: HTMLInputElement): Element | null {
  const form = field.closest('form');
  if (form) return form;
  const up = ancestors(field);
  const hasSubmit = (el: Element) => Array.from(el.querySelectorAll(SUBMIT_CANDIDATE)).some((c) => isSubmitControl(controlInfo(c)));
  const hasOtherEntry = (el: Element) =>
    Array.from(el.querySelectorAll('input')).some((input) => input !== field && isTextEntry(input.type) && visible(input));
  return up.find(hasSubmit) ?? up.find(hasOtherEntry) ?? field.parentElement;
}

/**
 * The form a clicked submit-like control belongs to: its <form>, else the nearest of its MAX_FORM_DEPTH ancestors
 * holding a visible password input. Without one, the nearest holding any input, which can then only be a
 * username-first step (no visible password in reach, so nothing typed into a password field elsewhere is sent).
 */
function formOfControl(control: Element): Element | null {
  const form = control.closest('form');
  if (form) return form;
  const up = ancestors(control);
  const hasPassword = (el: Element) =>
    Array.from(el.querySelectorAll('input[type=password]')).some((input) => input instanceof HTMLInputElement && visible(input));
  return up.find(hasPassword) ?? up.find((el) => el.querySelector('input') !== null) ?? null;
}

function readForm(container: Element): Form {
  const inputs = Array.from(container.querySelectorAll('input'));
  const fields = inputs.map((input) => ({
    type: input.type, name: input.name, id: input.id,
    autocomplete: input.getAttribute('autocomplete') ?? '', visible: visible(input),
  }));
  return { inputs, fields };
}

/** The element the event really started on (inside an open shadow root too). */
function origin(e: Event): Element | null {
  const first = e.composedPath()[0];
  return first instanceof Element ? first : null;
}

function guarded<E extends Event>(handler: (e: E) => void): (e: E) => void {
  return (e) => {
    try {
      if (e.isTrusted) handler(e);
    } catch {
      // A page must not break the preload's other duties.
    }
  };
}

function pollForSuccess(password: HTMLInputElement): void {
  stopPoll?.();
  const started = Date.now();
  const timer = setInterval(() => {
    try {
      if (!password.isConnected || !visible(password)) {
        stop();
        ipcRenderer.send(PAGE_IPC.loginSucceeded);
      } else if (Date.now() - started >= SPA_SUCCESS_MS) {
        stop();
      }
    } catch {
      stop();
    }
  }, POLL_MS);
  const stop = () => {
    clearInterval(timer);
    if (stopPoll === stop) stopPoll = null;
  };
  stopPoll = stop;
}

/** A login form was submitted (submit event, Enter, or a submit-like click). Does nothing for other forms. */
function submitted(container: Element): void {
  const form = readForm(container);
  const found = findLoginFields(form.fields, 'save');
  if (found) {
    const password = form.inputs[found.password];
    if (password.value === '') return;
    const field = found.username === null ? null : form.inputs[found.username].value;
    ipcRenderer.send(PAGE_IPC.loginSubmitted, { username: submittedUsername(field, usernameFirst), password: password.value });
    pollForSuccess(password);
    return;
  }
  const only = findUsernameOnly(form.fields);
  if (only !== null && form.inputs[only].value !== '') usernameFirst = form.inputs[only].value;
}

/**
 * A trusted left mousedown or ArrowDown on a login field: remember its form and tell main where the field is and
 * whether a one-click fill may happen (the form is still empty and the field plainly shown).
 */
function fieldClicked(input: HTMLInputElement): void {
  const container = formOf(input);
  if (!container) return;
  const form = readForm(container);
  if (fieldRole(form.fields, form.inputs.indexOf(input)) === null) return;
  clickedForm = new WeakRef(container);
  const r = input.getBoundingClientRect();
  const quick = fillTargetsEmpty(form) && plainlyShown(input);
  ipcRenderer.send(PAGE_IPC.loginFieldClicked, { x: r.x, y: r.y, width: r.width, height: r.height, quick });
}

/** Below this combined opacity a field doesn't count as plainly shown (it may sit faded out under a decoy button). */
const MIN_OPACITY = 0.5;

/** Whether `el` is drawn mostly opaque: its own and its ancestors' opacity (through shadow roots) multiplied. */
function plainlyShown(el: Element): boolean {
  let opacity = 1;
  for (let at: Element | null = el, steps = 0; at && steps < 64; steps++) {
    opacity *= Number.parseFloat(getComputedStyle(at).opacity) || 0;
    const root: Node | null = at.parentNode;
    at = at.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
  }
  return opacity >= MIN_OPACITY;
}

/** Whether every field a fill would write in `form` is still empty (then one saved login fills at once). */
function fillTargetsEmpty(form: Form): boolean {
  const found = findLoginFields(form.fields, 'fill');
  const targets = found ? [found.username, found.password] : [findUsernameOnly(form.fields)];
  return targets.every((i) => i === null || form.inputs[i].value === '');
}

function setValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function fill(raw: unknown): void {
  if (typeof raw !== 'object' || raw === null) return;
  const { username, password } = raw as Record<string, unknown>;
  if (typeof username !== 'string' || typeof password !== 'string') return;
  const container = clickedForm?.deref();
  if (!container || !container.isConnected) return;
  const form = readForm(container);
  const found = findLoginFields(form.fields, 'fill');
  if (found) {
    if (found.username !== null) setValue(form.inputs[found.username], username);
    setValue(form.inputs[found.password], password);
    return;
  }
  const only = findUsernameOnly(form.fields); // a username-first step: fill what is there
  if (only !== null) setValue(form.inputs[only], username);
}

function loginFormOnPage(): boolean {
  for (const password of Array.from(document.querySelectorAll('input[type=password]'))) {
    if (!(password instanceof HTMLInputElement) || !visible(password)) continue;
    const container = formOf(password);
    if (container && findLoginFields(readForm(container).fields, 'fill') !== null) return true;
  }
  return false;
}

function sendFormSeen(): void {
  formSeenSent = true;
  ipcRenderer.send(PAGE_IPC.loginFormSeen);
}

/** loginFormSeen once per document: at DOMContentLoaded, else after the first DOM additions that bring one. */
function watchFormSeen(): void {
  try {
    if (loginFormOnPage()) return sendFormSeen();
  } catch {
    return;
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  const observer = new MutationObserver((records) => {
    if (formSeenSent || timer !== null) return;
    if (!records.some((r) => Array.from(r.addedNodes).some((n) => n.nodeType === Node.ELEMENT_NODE))) return;
    timer = setTimeout(() => {
      timer = null;
      try {
        if (formSeenSent) return observer.disconnect();
        if (loginFormOnPage()) {
          observer.disconnect();
          sendFormSeen();
        }
      } catch {
        observer.disconnect();
      }
    }, FORM_SEEN_DELAY_MS);
  });
  observer.observe(document, { childList: true, subtree: true });
}

export function watchLogins(): void {
  const capture = { capture: true };

  window.addEventListener('submit', guarded((e: SubmitEvent) => {
    const form = origin(e);
    if (form) submitted(form);
  }), capture);

  window.addEventListener('click', guarded((e: MouseEvent) => {
    const control = origin(e)?.closest(CONTROL);
    if (!control) return;
    if (!isSubmitControl(controlInfo(control))) return;
    const container = formOfControl(control);
    if (container) submitted(container);
  }), capture);

  window.addEventListener('mousedown', guarded((e: MouseEvent) => {
    const input = origin(e);
    if (input instanceof HTMLInputElement && isPrimaryClick(e)) fieldClicked(input);
  }), capture);

  // The context menu's Fill Login fills clickedForm: point it at the form under the menu (no picker), or at nothing.
  window.addEventListener('contextmenu', guarded((e: MouseEvent) => {
    clickedForm = null; // cleared first, so a throw below can't leave a stale form
    const input = origin(e);
    const container = input instanceof HTMLInputElement ? formOf(input) : null;
    if (container) clickedForm = new WeakRef(container);
  }), capture);

  window.addEventListener('keydown', guarded((e: KeyboardEvent) => {
    const input = origin(e);
    if (!(input instanceof HTMLInputElement) || e.isComposing) return;
    if (e.key === 'ArrowDown' && input.value === '') return fieldClicked(input);
    if (e.key !== 'Enter') return;
    const container = formOf(input);
    if (container) submitted(container);
  }), capture);

  ipcRenderer.on(PAGE_IPC.fillLogin, (_event, payload: unknown) => {
    try {
      fill(payload);
    } catch {
      // Never let a page's DOM break the preload.
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => watchFormSeen(), { once: true, capture: true });
  } else {
    watchFormSeen();
  }
}
