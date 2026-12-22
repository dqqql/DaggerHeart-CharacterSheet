import { hopeDefines } from "./scripts/hope-fear.mjs"

/** @type {import('next').NextConfig} */

const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  output: 'export',
  compiler: {
    removeConsole: process.env.NODE_ENV === 'production'
      ? { exclude: ['error', 'warn'] }
      : false,
  },
  images: {
    unoptimized: true,
  },
  webpack: (config, { webpack }) => {
    config.plugins.push(new webpack.DefinePlugin(hopeDefines))
    config.module.rules.push({
      test: /\.pbres$/,
      type: "asset",
      parser: { dataUrlCondition: () => true },
      generator: { dataUrl: { mimetype: "application/vnd.pbdh.resource-package+zip" } },
    })
    config.module.rules.push({
      test: /\.md$/,
      use: 'raw-loader',
    })
    return config
  },
};

export default nextConfig;
