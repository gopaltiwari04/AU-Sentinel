const apiOrigin = (process.env.API_INTERNAL_URL || "")
  .trim()
  .replace(/\/+$/, "");

export default {
  output: process.env.VERCEL ? undefined : "standalone",
  outputFileTracingIncludes: {
    "/api/[...path]": ["./data/demo-snapshot.json.gz"],
  },
  async rewrites() {
    if (apiOrigin) {
      return {
        beforeFiles: [
          {
            source: "/api/:path*",
            destination: `${apiOrigin}/api/:path*`,
          },
        ],
      };
    }
    if (!process.env.VERCEL) {
      return {
        beforeFiles: [
          {
            source: "/api/:path*",
            destination: "http://127.0.0.1:8100/api/:path*",
          },
        ],
      };
    }
    return { beforeFiles: [] };
  },
};
