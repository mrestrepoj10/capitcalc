"use client"

import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip"
import type { ReactElement, ReactNode } from "react"

/** The shell's tooltip, the kit's, on an element that has its own text: the tip describes it. */
export function Tip({ label, children }: { label: ReactNode; children: ReactElement }) {
  if (!label) return children
  return (
    <Tooltip delay={400}>
      <TooltipTrigger render={children} />
      <TooltipContent className="tip" side="bottom" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
