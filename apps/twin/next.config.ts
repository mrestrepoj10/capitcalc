import type { NextConfig } from "next"

// The only origin allowed to frame this app. Set per environment.
const shellOrigin = process.env.SHELL_ORIGIN

const nextConfig: NextConfig = {
  transpilePackages: ["@capitcalc/contract", "@capitcalc/pims-ui", "@capitcalc/backend"],
  allowedDevOrigins: ["127.0.0.4"],
  // The dev badge sits on the selected-tag chip; the panel is judged by screenshots.
  devIndicators: false,
  // The tag data is read from disk by the API routes, never served as a file.
  outputFileTracingIncludes: { "/api/**": ["./data/twin.json", "./data/overlays/*.json"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: `frame-ancestors ${shellOrigin ? new URL(shellOrigin).origin : "'none'"}`,
          },
        ],
      },
    ]
  },
}

export default nextConfig
