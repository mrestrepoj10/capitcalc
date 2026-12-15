import type { Metadata } from "next"
import { Geist, Geist_Mono } from "next/font/google"

import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { cn } from "@/lib/utils"

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" })

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
})

export const metadata: Metadata = { title: "capitcalc" }

/**
 * The command bar's keycap names the key this machine has. Set on <html> before the first paint, as
 * the server cannot know it; CSS then shows one of the two labels, so React renders the same markup
 * on both sides and nothing flashes or moves.
 */
const MARK_MAC = `if(/Mac|iPhone|iPad/.test(navigator.platform))document.documentElement.dataset.mac=""`

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        "antialiased",
        fontMono.variable,
        "font-sans",
        geist.variable
      )}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: MARK_MAC }} />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  )
}
