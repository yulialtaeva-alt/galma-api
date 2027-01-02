const UPSTREAM = "https://xglxikkyjmbtyctybvfq.supabase.co";
const UPSTREAM_HOST = new URL(UPSTREAM).host;

const ALLOWED_ORIGINS = new Set([
  "https://galma-club.ru",
  "https://www.galma-club.ru",
  "https://galma-next-navigation.vercel.app"
]);

const REQUEST_HEADERS = [
  "accept",
  "accept-profile",
  "apikey",
  "authorization",
  "cache-control",
  "content-profile",
  "content-type",
  "prefer",
  "range",
  "x-client-info",
  "x-supabase-api-version",
  "x-upsert"
];

const RESPONSE_HEADERS = [
  "accept-ranges",
  "cache-control",
  "content-disposition",
  "content-range",
  "content-type",
  "etag",
  "last-modified",
  "location",
  "preference-applied",
  "range",
  "retry-after"
];

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD");
  res.setHeader(
    "Access-Control-Allow-Headers",
    req.headers["access-control-request-headers"] ||
      "Accept, Accept-Profile, Apikey, Authorization, Cache-Control, Content-Profile, Content-Type, Prefer, Range, X-Client-Info, X-Supabase-Api-Version, X-Upsert"
  );
  res.setHeader("Access-Control-Max-Age", "86400");
}

function getForwardPath(req) {
  const queryPath = req.query && req.query.path;
  if (Array.isArray(queryPath)) return queryPath.join("/");
  if (typeof queryPath === "string" && queryPath) return queryPath.replace(/^\/+/, "");

  const pathname = new URL(req.url, "https://galma-api.vercel.app").pathname;
  const directPrefix = "/api/proxy/";
  if (pathname.startsWith(directPrefix)) {
    return pathname.slice(directPrefix.length).replace(/^\/+/, "");
  }
  return pathname.replace(/^\/+/, "");
}

module.exports = async function handler(req, res) {
  applyCors(req, res);

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  const incomingUrl = new URL(req.url, "https://galma-api.vercel.app");
  const forwardPath = getForwardPath(req);
  const encodedPath = forwardPath
    .split("/")
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join("/");
  const target = new URL(UPSTREAM);
  target.pathname = "/" + encodedPath;

  // The rewrite route is carried in the "path" query parameter; it is not
  // part of the Supabase query string. All other query parameters are kept.
  for (const [key, value] of incomingUrl.searchParams) {
    if (key !== "path") target.searchParams.append(key, value);
  }

  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = req.headers[name];
    if (value !== undefined) {
      headers.set(name, Array.isArray(value) ? value.join(",") : value);
    }
  }
  headers.set("host", UPSTREAM_HOST);
  if (req.headers.origin) headers.set("origin", req.headers.origin);

  const init = { method: req.method, headers, redirect: "manual" };

  if (!["GET", "HEAD"].includes(req.method)) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (chunks.length) init.body = Buffer.concat(chunks);
  }

  try {
    const upstream = await fetch(target, init);
    res.statusCode = upstream.status;

    for (const name of RESPONSE_HEADERS) {
      const value = upstream.headers.get(name);
      if (value !== null) res.setHeader(name, value);
    }

    if (req.method === "HEAD" || upstream.status === 204 || upstream.status === 304) {
      return res.end();
    }

    const body = Buffer.from(await upstream.arrayBuffer());
    return res.end(body);
  } catch (error) {
    console.error("Supabase proxy request failed:", error);
    return res.status(502).json({
      error: "upstream_unavailable",
      message: "Supabase connection failed"
    });
  }
};

module.exports.config = {
  api: { bodyParser: false }
};
