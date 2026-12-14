import type { NextConfig } from "next"

// The only origin allowed to frame this app. Set per environment.
const shellOrigin = process.env.SHELL_ORIGIN

const nextConfig: NextConfig = {
  transpilePackages: ["@capitcalc/contract", "@capitcalc/pims-ui", "@capitcalc/backend"],
  allowedDevOrigins: ["127.0.0.7"],
  // The dev badge sits on the run strip; the panel is judged by screenshots.
  devIndicators: false,
  // The validation run is read from disk by the server, never served as a file.
  outputFileTracingIncludes: { "/**": ["./data/run.json", "./data/tags.json", "./data/inputs.json.gz"] },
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
