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
  dns: {
    nameserver: ["https://1.1.1.1/dns-query#♻️ 自动选择"],
    "nameserver-policy": {
      "+.bybit.biz": ["https://1.1.1.1/dns-query#Bybit-台湾"],
      "geosite:geolocation-!cn": ["https://1.1.1.1/dns-query#♻️ 自动选择"],
    },
  },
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

test("canonical Shadowrocket source routes Bybit with ordinary foreign traffic", () => {
  assert.ok(!source.includes("Bybit-台湾"));
  assert.ok(!source.includes("美国-自动测速"));
  assert.ok(!source.includes("美国-故障切换"));
  assert.ok(rules.foreign.some((rule) => rule.value === "bybit.com"));
  assert.ok(rules.direct.length >= 70);
  assert.ok(rules.foreign.length >= 55);
});

test("OpenClash keeps LAN and base rules, with Bybit on the common manual selector", () => {
  const built = buildOpenClash(base, rules);
  const bybit = built.rules.indexOf("DOMAIN-SUFFIX,bybit.com,🚀 节点选择");
  const domestic = built.rules.indexOf("DOMAIN-SUFFIX,douyin.com,DIRECT");
  const ads = built.rules.indexOf("GEOSITE,category-ads-all,REJECT");
  const cn = built.rules.indexOf("DOMAIN-SUFFIX,cn,DIRECT");
  assert.deepEqual(built.rules.slice(0, 2), base.rules.slice(0, 2));
  assert.ok(domestic < bybit && bybit < ads && ads < cn);
  assert.equal(built.rules.filter((rule) => rule === "DOMAIN-SUFFIX,bybit.com,🚀 节点选择").length, 1);
  assert.ok(built.rules.includes("DOMAIN-SUFFIX,steamcontent.com,DIRECT"));
  assert.deepEqual(built.dns["nameserver-policy"]["+.bybit.com"], ["https://1.1.1.1/dns-query#🚀 节点选择"]);
  assert.deepEqual(built.dns["nameserver-policy"]["+.bybit.biz"], ["https://1.1.1.1/dns-query#🚀 节点选择"]);
  assert.deepEqual(built.dns.nameserver, ["https://1.1.1.1/dns-query#🚀 节点选择"]);
  assert.ok(!built["proxy-groups"].some((group) => ["Bybit-台湾", "♻️ 自动选择"].includes(group.name)));
  assert.deepEqual(built["proxy-groups"].find((group) => group.name === "🚀 节点选择").proxies, ["vless-ihatetheworld", "hysteria2"]);
  assert.deepEqual(base.dns["nameserver-policy"]["+.bybit.biz"], ["https://1.1.1.1/dns-query#Bybit-台湾"]);
});

test("v2rayNG custom JSON routes Bybit and DNS through US VLESS, China direct", () => {
  const built = buildV2rayNG(base, rules);
  const bybit = built.routing.rules.find((rule) => rule.domain?.includes("domain:bybit.com"));
  const h64 = built.routing.rules.find((rule) => rule.domain?.includes("full:h64.online-metrix.net"));
  const cn = built.routing.rules.find((rule) => rule.domain?.includes("domain:cn"));
  assert.equal(bybit.outboundTag, "us-vless");
  assert.equal(h64.outboundTag, "us-vless");
  assert.equal(cn.outboundTag, "direct");
  assert.equal(built.outbounds[0].tag, "us-vless");
  assert.ok(!built.outbounds.some((outbound) => outbound.tag === "tw-bybit"));
  assert.equal(built.dns.disableFallbackIfMatch, true);
});

test("Taiwan nodes are optional, but US default node is required", () => {
  const noTaiwan = { ...base, proxies: base.proxies.filter((node) => !node.name.includes("台湾")) };
  assert.doesNotThrow(() => buildOpenClash(noTaiwan, rules));
  assert.doesNotThrow(() => buildV2rayNG(noTaiwan, rules));
  const missing = { ...base, proxies: base.proxies.filter((node) => node.name !== "vless-ihatetheworld") };
  assert.throws(() => buildOpenClash(missing, rules), /lacks required node/);
  assert.throws(() => buildV2rayNG(missing, rules), /Unsupported or missing/);
});

test("Feishu main and backup script hosts use direct routing and domestic DNS across clients", () => {
  const domains = ["feishu.cn", "feishucdn.com"];
  const hosts = ["my.feishu.cn", "lf-package-cn.feishucdn.com", "lf-package-cn-bk.feishucdn.com"];
  const clash = buildOpenClash(base, rules);
  const xray = buildV2rayNG(base, rules);
  for (const domain of domains) {
    assert.ok(rules.direct.some((rule) => rule.type === "DOMAIN-SUFFIX" && rule.value === domain));
    assert.ok(source.indexOf(`DOMAIN-SUFFIX,${domain},DIRECT`) < source.indexOf("AdvertisingLite"));
    assert.ok(source.includes(`*.${domain} = server:https://dns.alidns.com/dns-query`));
    assert.deepEqual(clash.dns["nameserver-policy"][ `+.${domain}` ], ["https://dns.alidns.com/dns-query"]);
    assert.ok(xray.dns.servers[0].domains.includes(`domain:${domain}`));
  }
  for (const host of hosts) {
    const hit = clash.rules.find((line) => {
      const [type, domain] = line.split(",");
      return type === "DOMAIN" ? host === domain : type === "DOMAIN-SUFFIX" && (host === domain || host.endsWith(`.${domain}`));
    });
    assert.equal(hit?.split(",")[2], "DIRECT");
    assert.ok(clash.rules.indexOf(hit) < clash.rules.indexOf("GEOSITE,category-ads-all,REJECT"));
    const matchedXray = xray.routing.rules.find((rule) => rule.domain?.some((value) => {
      const [kind, domain] = value.split(":");
      return kind === "full" ? host === domain : kind === "domain" && (host === domain || host.endsWith(`.${domain}`));
    }));
    assert.equal(matchedXray?.outboundTag, "direct");
  }
  assert.ok(!rules.direct.some((rule) => rule.value === "larksuite.com"));
});
