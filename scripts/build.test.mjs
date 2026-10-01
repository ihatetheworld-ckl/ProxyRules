import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { buildOpenClash, buildV2rayNG, parseShadowrocketRules } from "./build.mjs";

const source = await readFile(new URL("../config/ProxyRules.conf", import.meta.url), "utf8");
const rules = parseShadowrocketRules(source);
const fakeVless = (name) => ({
  name, type: "vless", tls: true, network: "tcp", server: "example.org", port: 443,
  uuid: "00000000-0000-0000-0000-000000000001", flow: "xtls-rprx-vision",
  servername: "example.org", "client-fingerprint": "chrome",
  "reality-opts": { "public-key": "fake-test-public-key", "short-id": "aabbccdd" },
});
const base = {
  proxies: [
    fakeVless("vless-ihatetheworld"),
    { name: "hysteria2", type: "hysteria2" },
    ...[2, 1, 3, 4].map((n) => fakeVless(`🇹🇼 台湾🦄${n}`)),
  ],
  "proxy-groups": [
    { name: "Bybit-台湾", type: "select", proxies: ["🇹🇼 台湾🦄2"] },
    { name: "🚀 节点选择", type: "select", proxies: ["vless-ihatetheworld"] },
  ],
  dns: { "nameserver-policy": {} },
  rules: [
    "GEOSITE,private,DIRECT",
    "RULE-SET,lancidr,DIRECT,no-resolve",
    "DOMAIN-SUFFIX,bybit.com,Bybit-台湾",
    "GEOSITE,category-ads-all,REJECT",
    "DOMAIN-SUFFIX,steamcontent.com,DIRECT",
    "GEOSITE,cn,DIRECT",
    "RULE-SET,cncidr,DIRECT,no-resolve",
    "MATCH,🚀 节点选择",
  ],
};

test("canonical Shadowrocket source contains the expected policy groups", () => {
  assert.equal(rules.bybit.length, 21);
  assert.ok(rules.direct.length >= 70);
  assert.ok(rules.foreign.length >= 35);
});

test("OpenClash keeps LAN and base rules, with Bybit before domestic and ads", () => {
  const built = buildOpenClash(base, rules);
  const bybit = built.rules.indexOf("DOMAIN-SUFFIX,bybit.com,Bybit-台湾");
  const domestic = built.rules.indexOf("DOMAIN-SUFFIX,douyin.com,DIRECT");
  const ads = built.rules.indexOf("GEOSITE,category-ads-all,REJECT");
  const cn = built.rules.indexOf("DOMAIN-SUFFIX,cn,DIRECT");
  assert.deepEqual(built.rules.slice(0, 2), base.rules.slice(0, 2));
  assert.ok(bybit < domestic && domestic < ads && ads < cn);
  assert.equal(built.rules.filter((rule) => rule === "DOMAIN-SUFFIX,bybit.com,Bybit-台湾").length, 1);
  assert.ok(built.rules.includes("DOMAIN-SUFFIX,steamcontent.com,DIRECT"));
  assert.deepEqual(built.dns["nameserver-policy"]["+.bybit.com"], ["https://1.1.1.1/dns-query#Bybit-台湾"]);
  assert.deepEqual(base.dns["nameserver-policy"], {});
});

test("v2rayNG custom JSON has independent Taiwan route and direct China route", () => {
  const built = buildV2rayNG(base, rules);
  const bybit = built.routing.rules.find((rule) => rule.domain?.includes("domain:bybit.com"));
  const h64 = built.routing.rules.find((rule) => rule.domain?.includes("full:h64.online-metrix.net"));
  const cn = built.routing.rules.find((rule) => rule.domain?.includes("domain:cn"));
  assert.equal(bybit.outboundTag, "tw-bybit");
  assert.equal(h64.outboundTag, "tw-bybit");
  assert.equal(cn.outboundTag, "direct");
  assert.equal(built.outbounds[0].tag, "us-vless");
  assert.equal(built.dns.disableFallbackIfMatch, true);
});

test("missing Taiwan node fails closed", () => {
  const missing = { ...base, proxies: base.proxies.filter((node) => node.name !== "🇹🇼 台湾🦄2") };
  assert.throws(() => buildOpenClash(missing, rules), /lacks required node/);
  assert.throws(() => buildV2rayNG(missing, rules), /Unsupported or missing/);
});
