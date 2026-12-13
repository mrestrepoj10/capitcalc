import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  transpilePackages: ["@capitcalc/contract"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        ],
      },
    ]
  },
}

export default nextConfig
