"use client"

import { createToaster, Toast, ToastAction, ToastRegion, ToastTitle } from "@ui-sdk/react/toast"

/** The shell's one toast queue: a stage change says what it did, with Undo. */
export const toast = createToaster()

/** Bottom centre, above the drawer bar. Timers pause while the pointer or focus is on a toast. */
export function Toasts() {
  return (
    <ToastRegion toaster={toast} side="bottom" align="center" className="toasts" maxVisible={1}>
      {(item) => (
        <Toast className="toast" data-testid="toast">
          <ToastTitle className="toast-title" />
          {item.action && <ToastAction className="toast-action pressable" data-testid="toast-undo" />}
        </Toast>
      )}
    </ToastRegion>
  )
}
