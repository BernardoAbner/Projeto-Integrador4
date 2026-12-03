const rawBackend = (process.env.BACKEND_URL || "http://127.0.0.1:8000").trim().replace(/\/+$/, "");
const backend = /^https?:\/\//i.test(rawBackend)
  ? rawBackend
  : rawBackend.includes("localhost") || rawBackend.startsWith("127.") || rawBackend.includes(":")
    ? `http://${rawBackend}`
    : `https://${rawBackend}`;

export default {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};
