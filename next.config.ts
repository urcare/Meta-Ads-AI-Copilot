import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native / WASM server-only packages must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite", "@electric-sql/pglite-pgvector", "@huggingface/transformers", "onnxruntime-node", "pg", "unpdf", "mammoth"],
  // Keep serverless bundles small (Vercel limit 250 MB): only the Linux x64 ONNX runtime is needed there,
  // and local data / model caches must never be traced into a deployment.
  // transformers.js loads onnxruntime-node with createRequire, which file tracing cannot follow.
  outputFileTracingIncludes: {
    "**": [
      "./node_modules/onnxruntime-node/package.json",
      "./node_modules/onnxruntime-node/dist/**/*",
      "./node_modules/onnxruntime-node/bin/napi-v6/linux/x64/**/*",
      "./node_modules/onnxruntime-common/**/*",
    ],
  },
  outputFileTracingExcludes: {
    "**": [
      "./node_modules/onnxruntime-node/bin/napi-v*/darwin/**/*",
      "./node_modules/onnxruntime-node/bin/napi-v*/win32/**/*",
      "./node_modules/onnxruntime-node/bin/napi-v*/linux/arm64/**/*",
      "./.data/**/*",
      "./.models-cache/**/*",
    ],
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          // Screen capture is only allowed for this origin.
          { key: "Permissions-Policy", value: "display-capture=(self), camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
