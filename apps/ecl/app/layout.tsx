import type { Metadata } from "next"

import "./globals.css"

export const metadata: Metadata = { title: "ECL · Engineering Class Library" }

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="antialiased">
      <body>{children}</body>
    </html>
  )
}
