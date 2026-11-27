import type { SuperbrowserApi } from '../preload/ui.ts';
import { isSharePicker, isTabsPosition } from '../core/settings.ts';

declare global {
  interface Window { superbrowser: SuperbrowserApi }
}

/** The Settings window: each change applies at once (no OK button), and the radios follow main's state. */
const sb = window.superbrowser;
const radios = (name: string) => Array.from(document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`));
const positions = radios('tabsPosition');
const pickers = radios('sharePicker');

for (const r of positions) {
  r.addEventListener('change', () => { if (r.checked && isTabsPosition(r.value)) sb.send({ type: 'setTabsPosition', position: r.value }); });
}
for (const r of pickers) {
  r.addEventListener('change', () => { if (r.checked && isSharePicker(r.value)) sb.send({ type: 'setSharePicker', picker: r.value }); });
}

sb.onState((s) => {
  for (const r of positions) r.checked = r.value === s.settings.tabsPosition;
  for (const r of pickers) r.checked = r.value === s.settings.sharePicker;
});
