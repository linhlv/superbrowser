// Decisions the frame preload's login watcher makes beyond loginForm.ts. Pure; no imports (bundled into the page preload).

/** A clicked control: lowercase or uppercase tag, its `type` and `role` attributes, and its visible text, aria-label or title. */
export type ControlInfo = { tag: string; type: string; role: string; label: string };

// Controls beside a login form that never submit it: a password eye toggle, Back, Cancel, Forgot password.
const NOT_SUBMIT = /\b(show|hide|reveal|toggle|cancel|back|close|forgot)\b|visib/i;

/** Does a click on this control submit the login form it sits in? (A `<form>`'s own submit event is caught separately.) */
export function isSubmitControl(control: ControlInfo): boolean {
  const tag = control.tag.toLowerCase();
  const type = control.type.toLowerCase();
  if (tag === 'input') return type === 'submit' || type === 'image';
  if (NOT_SUBMIT.test(control.label)) return false;
  if (tag === 'button') return type !== 'reset';
  return control.role.toLowerCase() === 'button';
}

/** The username sent with a submitted password: the form's username field, else the earlier username-first step's, else ''. */
export function submittedUsername(fieldValue: string | null, remembered: string | null): string {
  return fieldValue || remembered || '';
}
