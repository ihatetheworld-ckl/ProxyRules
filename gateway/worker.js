// Private, read-only configuration download gateway for Cloudflare Workers.
// Bind a private Workers KV namespace as CONFIG_KV and set three token secrets.
const ROUTES = {
  shadowrocket: {
    filename: "ProxyRules.conf",
    objectKey: "current/ProxyRules.conf",
    secretName: "TOKEN_SHADOWROCKET",
    contentType: "text/plain; charset=utf-8",
  },
  openclash: {
    filename: "openclash.yaml",
    objectKey: "current/openclash.yaml",
    secretName: "TOKEN_OPENCLASH",
    contentType: "application/yaml; charset=utf-8",
  },
  v2rayng: {
    filename: "v2rayng.json",
    objectKey: "current/v2rayng.json",
    secretName: "TOKEN_V2RAYNG",
    contentType: "application/json; charset=utf-8",
  },
};

function equalHexToken(actual, expected) {
  if (!/^[a-f0-9]{64}$/.test(actual) || !/^[a-f0-9]{64}$/.test(expected)) {
    return false;
  }
  let difference = 0;
  for (let index = 0; index < 64; index += 1) {
    difference |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function hidden() {
  return new Response("Not found", {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
}

export default {
  async fetch(request, env) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return hidden();
    }
    const parts = new URL(request.url).pathname.split("/");
    if (parts.length !== 4 || parts[0] !== "") {
      return hidden();
    }
    const [, client, token, filename] = parts;
    const route = ROUTES[client];
    if (!route || filename !== route.filename || !equalHexToken(token, env[route.secretName])) {
      return hidden();
    }
    if (!env.CONFIG_KV) {
      return new Response("Unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    const value = await env.CONFIG_KV.get(route.objectKey, "text");
    if (value === null) {
      return hidden();
    }
    return new Response(request.method === "HEAD" ? null : value, {
      status: 200,
      headers: {
        "Content-Type": route.contentType,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
};
