import type { Metadata } from "next"
import { Geist, Geist_Mono } from "next/font/google"

import "./globals.css"

// A derived panel wears the workspace's own look (design/principles.md): Geist, white, hairlines.
const sans = Geist({ subsets: ["latin"], variable: "--font-geist" })
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" })

export const metadata: Metadata = { title: "Material tracking" }

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`antialiased ${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  )
}
