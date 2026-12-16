"use client"

import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip"
import type { ReactElement, ReactNode } from "react"

/** The shell's tooltip, the kit's, on an element that has its own text: the tip describes it. `shown` makes it the caller's to open and close. */
export function Tip({ label, side = "bottom", shown, children }: { label: ReactNode; side?: "bottom" | "right"; shown?: { open: boolean; onOpenChange: (open: boolean) => void }; children: ReactElement }) {
  if (!label) return children
  return (
    <Tooltip delay={400} {...shown}>
      <TooltipTrigger render={children} />
      <TooltipContent className="tip" side={side} sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
