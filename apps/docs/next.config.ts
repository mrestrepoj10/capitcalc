import type { NextConfig } from "next"

// The only origin allowed to frame this app. Set per environment.
const shellOrigin = process.env.SHELL_ORIGIN

const nextConfig: NextConfig = {
  transpilePackages: ["@capitcalc/contract", "@capitcalc/pims-ui", "@capitcalc/backend"],
  allowedDevOrigins: ["127.0.0.2"],
  // Preview pages are served only through the session-checked route, never from public/.
  outputFileTracingIncludes: { "/api/preview/[number]/[page]": ["./previews/**"] },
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
