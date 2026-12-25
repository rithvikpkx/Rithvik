/** Which global key presses the agent may act on. Esc and Cmd/Ctrl+K are document-wide shortcuts, but the Artboard
 *  (Excalidraw), the floating windows and dialogs own their keys while focus is inside them. */

/** Places that handle their own Esc (and, for the Artboard, Cmd+K: its link shortcut). */
const OWNERS = ".excalidraw, .win, dialog, [role='dialog'], [aria-modal='true']";

/** True when a keystroke goes into a form field or editor, where global shortcuts must stay out of the way. */
export function isTyping(t: EventTarget | null): boolean {
  // The Artboard (Excalidraw) owns its keys: / and ? are its own shortcuts.
  return t instanceof HTMLElement && (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable || !!t.closest(".excalidraw"));
}

/** True when a global Esc must be left alone: something already handled it (a window calls preventDefault), or focus is
 *  in a window, the Artboard, a dialog or another field. Focus inside the dock itself (`dock`) always counts as ours. */
export function escElsewhere(e: KeyboardEvent, dock: Element | null): boolean {
  if (e.defaultPrevented) return true;
  const t = e.target instanceof Element ? e.target : null;
  if (!t || (dock && dock.contains(t))) return false;
  return !!t.closest(OWNERS) || isTyping(t);
}

/** True when Cmd/Ctrl+K belongs to someone else: already handled, or pressed in the Artboard or a rich-text editor. */
export function cmdKElsewhere(e: KeyboardEvent): boolean {
  if (e.defaultPrevented) return true;
  const t = e.target instanceof HTMLElement ? e.target : null;
  return !!t && (t.isContentEditable || !!t.closest(".excalidraw"));
}
