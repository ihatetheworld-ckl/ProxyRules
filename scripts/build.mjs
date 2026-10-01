import { readFile, mkdir, writeFile } from "node:fs/promises";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

const BYBIT = "Bybit-台湾";
const FOREIGN = "国外流量";
const FOREIGN_CLASH = "🚀 节点选择";

function requireNonempty(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`Missing ${label}`);
  return value;
}

export function parseShadowrocketRules(source) {
  const section = source.split(/\r?\n\[Rule\]\r?\n/)[1]?.split(/\r?\n\[/)[0];
  if (!section) throw new Error("Shadowrocket [Rule] section is missing");
  const result = { bybit: [], direct: [], foreign: [] };
  for (const raw of section.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [type, value, target] = line.split(",");
    if (type !== "DOMAIN" && type !== "DOMAIN-SUFFIX") continue;
    if (!/^[a-z0-9.-]+$/i.test(value) || value.startsWith(".") || value.endsWith(".")) {
      throw new Error(`Invalid domain in Shadowrocket rule: ${line}`);
    }
    const rule = { type, value: value.toLowerCase() };
    if (target === BYBIT) result.bybit.push(rule);
    else if (target === "DIRECT") result.direct.push(rule);
    else if (target === FOREIGN) result.foreign.push(rule);
  }
  if (result.bybit.length < 20 || !result.bybit.some((r) => r.value === "bybit.com")) {
    throw new Error("Bybit rule set is unexpectedly incomplete");
  }
  if (!result.direct.some((r) => r.value === "cn")) throw new Error("Missing .cn direct rule");
  if (!result.foreign.some((r) => r.value === "google.com")) throw new Error("Missing foreign rule set");
  return result;
}

function clashRule(rule, target) {
  return `${rule.type},${rule.value},${target}`;
}

function xrayDomain(rule) {
  return `${rule.type === "DOMAIN" ? "full" : "domain"}:${rule.value}`;
}

function vlessOutbound(node, tag) {
  if (!node || node.type !== "vless" || node.tls !== true || node.network !== "tcp") {
    throw new Error(`Unsupported or missing VLESS/REALITY node for ${tag}`);
  }
  const reality = node["reality-opts"];
  const uuid = requireNonempty(node.uuid, `${tag} UUID`);
  const publicKey = requireNonempty(reality?.["public-key"], `${tag} REALITY public key`);
  const shortId = reality?.["short-id"];
  if (typeof shortId !== "string" || !/^(?:[a-f0-9]{2}){0,8}$/i.test(shortId)) {
    throw new Error(`Invalid ${tag} REALITY short ID`);
  }
  const port = Number(node.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid ${tag} port`);
  return {
    tag,
    protocol: "vless",
    settings: {
      vnext: [{
        address: requireNonempty(node.server, `${tag} server`),
        port,
        users: [{ id: uuid, encryption: "none", flow: requireNonempty(node.flow, `${tag} flow`) }],
      }],
    },
    streamSettings: {
      network: "tcp",
      security: "reality",
      realitySettings: {
        fingerprint: requireNonempty(node["client-fingerprint"], `${tag} fingerprint`),
        serverName: requireNonempty(node.servername, `${tag} SNI`),
        publicKey,
        shortId,
      },
    },
  };
}

export function buildOpenClash(base, rules) {
  const config = structuredClone(base);
  const nodes = new Set((config.proxies || []).map((node) => node.name));
  for (const name of ["vless-ihatetheworld", "hysteria2", "🇹🇼 台湾🦄2", "🇹🇼 台湾🦄1", "🇹🇼 台湾🦄3", "🇹🇼 台湾🦄4"]) {
    if (!nodes.has(name)) throw new Error(`OpenClash source lacks required node: ${name}`);
  }
  const groups = new Set((config["proxy-groups"] || []).map((group) => group.name));
  for (const name of [BYBIT, FOREIGN_CLASH]) if (!groups.has(name)) throw new Error(`Missing OpenClash group: ${name}`);
  const existing = config.rules || [];
  const lan = existing.filter((rule) => rule.startsWith("GEOSITE,private,") || rule.startsWith("RULE-SET,lancidr,"));
  const sourceDomainKeys = new Set([...rules.bybit, ...rules.direct, ...rules.foreign].map((rule) => `${rule.type},${rule.value}`));
  const rest = existing.filter((rule) => {
    if (lan.includes(rule)) return false;
    const [type, value] = rule.split(",");
    return !sourceDomainKeys.has(`${type},${value}`);
  });
  const bybit = rules.bybit.map((rule) => clashRule(rule, BYBIT));
  const direct = rules.direct.filter((rule) => rule.value !== "cn").map((rule) => clashRule(rule, "DIRECT"));
  const foreign = rules.foreign.map((rule) => clashRule(rule, FOREIGN_CLASH));
  const cn = "DOMAIN-SUFFIX,cn,DIRECT";
  const cnIndex = rest.findIndex((rule) => rule === "GEOSITE,cn,DIRECT");
  if (cnIndex < 0 || !rest.some((rule) => rule.startsWith("MATCH,"))) throw new Error("OpenClash source rule skeleton changed");
  rest.splice(cnIndex, 0, cn);
  config.rules = [...lan, ...bybit, ...direct, ...foreign, ...rest];
  const policy = config.dns?.["nameserver-policy"];
  if (!policy) throw new Error("OpenClash source lacks DNS policy");
  const bybitDns = ["https://1.1.1.1/dns-query#Bybit-台湾"];
  for (const rule of rules.bybit) policy[rule.type === "DOMAIN" ? rule.value : `+.${rule.value}`] = bybitDns;
  return config;
}

export function buildV2rayNG(base, rules) {
  const nodes = base.proxies || [];
  const us = vlessOutbound(nodes.find((node) => node.name === "vless-ihatetheworld"), "us-vless");
  const tw = vlessOutbound(nodes.find((node) => node.name === "🇹🇼 台湾🦄2"), "tw-bybit");
  const bybitDomains = rules.bybit.map(xrayDomain);
  const domesticDomains = rules.direct.filter((rule) => rule.value !== "cn").map(xrayDomain);
  const foreignDomains = rules.foreign.map(xrayDomain);
  return {
    remarks: "ProxyRules - US VLESS / Bybit Taiwan",
    log: { loglevel: "warning" },
    dns: {
      queryStrategy: "UseIPv4",
      disableFallbackIfMatch: true,
      servers: [
        { address: "https://1.1.1.1/dns-query", domains: bybitDomains, skipFallback: true, tag: "dns-bybit" },
        { address: "https+local://dns.alidns.com/dns-query", domains: [...domesticDomains, "geosite:cn"], skipFallback: true },
        { address: "https://1.1.1.1/dns-query", tag: "dns-foreign" },
      ],
    },
    inbounds: [
      { tag: "socks", listen: "127.0.0.1", port: 10808, protocol: "socks", settings: { auth: "noauth", udp: true }, sniffing: { enabled: true, destOverride: ["http", "tls"], routeOnly: true } },
      { tag: "http", listen: "127.0.0.1", port: 10809, protocol: "http", sniffing: { enabled: true, destOverride: ["http", "tls"], routeOnly: true } },
    ],
    outbounds: [
      us,
      tw,
      { tag: "direct", protocol: "freedom", settings: { domainStrategy: "UseIPv4" } },
      { tag: "block", protocol: "blackhole" },
      { tag: "dns-out", protocol: "dns" },
    ],
    routing: {
      domainStrategy: "AsIs",
      rules: [
        { type: "field", ip: ["geoip:private"], outboundTag: "direct" },
        { type: "field", port: "53", network: "udp,tcp", outboundTag: "dns-out" },
        { type: "field", inboundTag: ["dns-bybit"], outboundTag: "tw-bybit" },
        { type: "field", inboundTag: ["dns-foreign"], outboundTag: "us-vless" },
        { type: "field", domain: bybitDomains, outboundTag: "tw-bybit" },
        { type: "field", domain: domesticDomains, outboundTag: "direct" },
        { type: "field", domain: foreignDomains, outboundTag: "us-vless" },
        { type: "field", domain: ["geosite:category-ads-all"], outboundTag: "block" },
        { type: "field", domain: ["domain:cn", "geosite:cn"], outboundTag: "direct" },
        { type: "field", ip: ["geoip:cn"], outboundTag: "direct" },
      ],
    },
  };
}

export async function buildFiles(shadowrocketPath, sourcePath, outputDirectory) {
  const shadowrocket = await readFile(shadowrocketPath, "utf8");
  // Some subscriptions emit an unquoted all-digit REALITY short-id. YAML would
  // coerce it to a number and can lose leading zeroes or exponent-like text.
  const sourceYaml = (await readFile(sourcePath, "utf8")).replace(
    /^(\s*short-id:\s*)([^\s#'"\r\n]+)(\s*(?:#.*)?)$/gm,
    (_line, prefix, value, suffix) => `${prefix}${JSON.stringify(value)}${suffix}`,
  );
  const source = parseYaml(sourceYaml);
  if (!source || typeof source !== "object") throw new Error("Invalid OpenClash source YAML");
  const rules = parseShadowrocketRules(shadowrocket);
  const openclash = buildOpenClash(source, rules);
  const v2rayng = buildV2rayNG(source, rules);
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(`${outputDirectory}/ProxyRules.conf`, shadowrocket);
  await writeFile(`${outputDirectory}/openclash.yaml`, stringifyYaml(openclash));
  await writeFile(`${outputDirectory}/v2rayng.json`, `${JSON.stringify(v2rayng, null, 2)}\n`);
  return { bybit: rules.bybit.length, direct: rules.direct.length, foreign: rules.foreign.length };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const [, , sourcePath, outputDirectory = "dist"] = process.argv;
  if (!sourcePath) throw new Error("Usage: node scripts/build.mjs <private-openclash-source.yaml> [output-directory]");
  const counts = await buildFiles("config/ProxyRules.conf", sourcePath, outputDirectory);
  process.stdout.write(`Built three clients; rule counts: ${JSON.stringify(counts)}\n`);
}
