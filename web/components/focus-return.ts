"use client";
import { useRef } from "react";

type FocusEventLike = { preventDefault: () => void };

/**
 * A dialog opened from state (no Radix trigger) closes onto `<body>`: Radix returns focus to its trigger, and there is
 * none. This remembers what had focus when the dialog opened and hands it back on close — unless that element is
 * gone (a menu item that unmounted), when Radix's default stands.
 */
type Focusable = Element & { focus?: () => void; isConnected?: boolean };

/** A menu item unmounts with its menu, so a dialog opened from one returns to the menu's trigger (Radix labels the
 * menu by it); anything else is its own opener. */
function openerOf(el: Element | null): Focusable | null {
  const menu = el && typeof el.closest === "function" ? el.closest('[role="menu"]') : null;
  const triggerId = menu?.getAttribute("aria-labelledby");
  return (triggerId && el?.ownerDocument?.getElementById(triggerId)) || el;
}

export function openerFocus() {
  let opener: Focusable | null = null;
  return {
    remember(el: Element | null) { opener = openerOf(el); },
    restore(e: FocusEventLike) {
      // Gone (unmounted) or disabled by now (a delete still running): Radix's default stands.
      const usable = opener?.isConnected && typeof opener.focus === "function" && !(typeof opener.matches === "function" && opener.matches(":disabled"));
      if (usable) { e.preventDefault(); opener!.focus!(); }
      opener = null;
    },
  };
}

/** The `onOpenAutoFocus` / `onCloseAutoFocus` pair for a dialog's content. At open, the dialog has not moved focus
 * yet, so `document.activeElement` is still the opener — provided no field inside takes `autoFocus`: React focuses it
 * first, Radix then sees focus already inside and fires no open event. Let Radix focus the first field instead. */
export function useOpenerFocus() {
  const ref = useRef(openerFocus());
  return {
    onOpenAutoFocus: () => ref.current.remember(typeof document === "undefined" ? null : document.activeElement),
    onCloseAutoFocus: (e: FocusEventLike) => ref.current.restore(e),
  };
}
