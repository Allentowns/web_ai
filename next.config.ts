import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Turbopack 配置（Next.js 16 默认使用）
  turbopack: {},
  
  // Webpack 配置（作为备用）
  webpack: (config, { isServer }) => {
    // 仅在服务器端处理 pdf-parse
    if (isServer) {
      config.externals = [...(config.externals || []), 'canvas', 'jsdom'];
    }
    
    // 处理 pdf-parse 的依赖
    config.resolve.fallback = {
      ...config.resolve.fallback,
      fs: false,
      path: false,
      crypto: false,
    };

    return config;
  },
};

export default nextConfig;
