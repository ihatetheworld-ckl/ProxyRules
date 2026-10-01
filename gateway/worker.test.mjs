import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const source = await readFile(new URL("./worker.js", import.meta.url), "utf8");
const { default: worker } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
const tokens = {
  TOKEN_SHADOWROCKET: "a".repeat(64),
  TOKEN_OPENCLASH: "b".repeat(64),
  TOKEN_V2RAYNG: "c".repeat(64),
};
const objects = new Map([
  ["current/ProxyRules.conf", "[General]\n"],
  ["current/openclash.yaml", "proxies: []\n"],
  ["current/v2rayng.json", "{}\n"],
]);
const env = {
  ...tokens,
  CONFIG_KV: {
    async get(key) {
      const value = objects.get(key);
      return value === undefined ? null : value;
    },
  },
};
const base = "https://example.workers.dev";

test("each client gets only its own file", async () => {
  for (const [client, token, filename] of [
    ["shadowrocket", tokens.TOKEN_SHADOWROCKET, "ProxyRules.conf"],
    ["openclash", tokens.TOKEN_OPENCLASH, "openclash.yaml"],
    ["v2rayng", tokens.TOKEN_V2RAYNG, "v2rayng.json"],
  ]) {
    const response = await worker.fetch(new Request(`${base}/${client}/${token}/${filename}`), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.ok((await response.text()).length > 0);
  }
});

test("wrong, swapped, or malformed tokens reveal no file", async () => {
  for (const path of [
    `/shadowrocket/${tokens.TOKEN_OPENCLASH}/ProxyRules.conf`,
    `/openclash/${"d".repeat(64)}/openclash.yaml`,
    `/v2rayng/${"../"}/v2rayng.json`,
    `/shadowrocket/${tokens.TOKEN_SHADOWROCKET}/openclash.yaml`,
  ]) {
    const response = await worker.fetch(new Request(`${base}${path}`), env);
    assert.equal(response.status, 404);
  }
});

test("HEAD is supported and other methods are refused", async () => {
  const url = `${base}/shadowrocket/${tokens.TOKEN_SHADOWROCKET}/ProxyRules.conf`;
  const head = await worker.fetch(new Request(url, { method: "HEAD" }), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const post = await worker.fetch(new Request(url, { method: "POST" }), env);
  assert.equal(post.status, 404);
});

test("missing object fails closed", async () => {
  const missing = { ...env, CONFIG_KV: { async get() { return null; } } };
  const response = await worker.fetch(
    new Request(`${base}/openclash/${tokens.TOKEN_OPENCLASH}/openclash.yaml`),
    missing,
  );
  assert.equal(response.status, 404);
});
