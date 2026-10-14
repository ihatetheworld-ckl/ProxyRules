import { readFile, mkdir, writeFile } from "node:fs/promises";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

const FOREIGN = "国外流量";
const FOREIGN_CLASH = "🚀 节点选择";

function requireNonempty(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`Missing ${label}`);
  return value;
}

export function parseShadowrocketRules(source) {
  const section = source.split(/\r?\n\[Rule\]\r?\n/)[1]?.split(/\r?\n\[/)[0];
  if (!section) throw new Error("Shadowrocket [Rule] section is missing");
  const result = { direct: [], foreign: [] };
  for (const raw of section.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [type, value, target] = line.split(",");
    if (type !== "DOMAIN" && type !== "DOMAIN-SUFFIX") continue;
    if (!/^[a-z0-9.-]+$/i.test(value) || value.startsWith(".") || value.endsWith(".")) {
      throw new Error(`Invalid domain in Shadowrocket rule: ${line}`);
    }
    const rule = { type, value: value.toLowerCase() };
    if (target === "DIRECT") result.direct.push(rule);
    else if (target === FOREIGN) result.foreign.push(rule);
  }
  if (!result.foreign.some((r) => r.value === "bybit.com")) throw new Error("Missing Bybit foreign rule");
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
  for (const name of ["vless-ihatetheworld", "hysteria2"]) {
    if (!nodes.has(name)) throw new Error(`OpenClash source lacks required node: ${name}`);
  }
  const groups = config["proxy-groups"] || [];
  const foreignGroup = groups.find((group) => group.name === FOREIGN_CLASH);
  if (!foreignGroup) throw new Error(`Missing OpenClash group: ${FOREIGN_CLASH}`);
  config["proxy-groups"] = groups.filter((group) => !["Bybit-台湾", "♻️ 自动选择"].includes(group.name));
  foreignGroup.type = "select";
  foreignGroup.proxies = ["vless-ihatetheworld", "hysteria2"];
  delete foreignGroup.url;
  delete foreignGroup.interval;
  delete foreignGroup.tolerance;
  delete foreignGroup.lazy;
  const existing = config.rules || [];
  const lan = existing.filter((rule) => rule.startsWith("GEOSITE,private,") || rule.startsWith("RULE-SET,lancidr,"));
  const sourceDomainKeys = new Set([...rules.direct, ...rules.foreign].map((rule) => `${rule.type},${rule.value}`));
  const rest = existing.filter((rule) => {
    if (lan.includes(rule)) return false;
    const [type, value] = rule.split(",");
    return !sourceDomainKeys.has(`${type},${value}`) && !rule.includes(",Bybit-台湾") && !rule.includes(",♻️ 自动选择");
  });
  const direct = rules.direct.filter((rule) => rule.value !== "cn").map((rule) => clashRule(rule, "DIRECT"));
  const foreign = rules.foreign.map((rule) => clashRule(rule, FOREIGN_CLASH));
  const cn = "DOMAIN-SUFFIX,cn,DIRECT";
  const cnIndex = rest.findIndex((rule) => rule === "GEOSITE,cn,DIRECT");
  if (cnIndex < 0 || !rest.some((rule) => rule.startsWith("MATCH,"))) throw new Error("OpenClash source rule skeleton changed");
  rest.splice(cnIndex, 0, cn);
  config.rules = [...lan, ...direct, ...foreign, ...rest];
  const policy = config.dns?.["nameserver-policy"];
  if (!policy) throw new Error("OpenClash source lacks DNS policy");
  for (const [domain, servers] of Object.entries(policy)) {
    if (Array.isArray(servers) && servers.some((server) => server.includes("#Bybit-台湾"))) {
      policy[domain] = [`https://1.1.1.1/dns-query#${FOREIGN_CLASH}`];
    }
    else if (Array.isArray(servers)) policy[domain] = servers.map((server) => server.replaceAll("#♻️ 自动选择", `#${FOREIGN_CLASH}`));
  }
  for (const serverList of [config.dns.nameserver, config.dns.fallback, config.dns["default-nameserver"]]) {
    if (Array.isArray(serverList)) for (let i = 0; i < serverList.length; i++) serverList[i] = serverList[i].replaceAll("#♻️ 自动选择", `#${FOREIGN_CLASH}`);
  }
  for (const rule of rules.foreign) {
    if (rule.value === "bybit.com" || rule.value === "h64.online-metrix.net") {
      policy[rule.type === "DOMAIN" ? rule.value : `+.${rule.value}`] = [`https://1.1.1.1/dns-query#${FOREIGN_CLASH}`];
    }
  }
  // Keep Feishu's China CDN on domestic DoH even if geosite classification changes.
  for (const rule of rules.direct) {
    if (["feishu.cn", "feishucdn.com"].includes(rule.value)) {
      policy[rule.type === "DOMAIN" ? rule.value : `+.${rule.value}`] = ["https://dns.alidns.com/dns-query"];
    }
  }
  return config;
}

export function buildV2rayNG(base, rules) {
  const nodes = base.proxies || [];
  const us = vlessOutbound(nodes.find((node) => node.name === "vless-ihatetheworld"), "us-vless");
  const domesticDomains = rules.direct.filter((rule) => rule.value !== "cn").map(xrayDomain);
  const foreignDomains = rules.foreign.map(xrayDomain);
  return {
    remarks: "ProxyRules - US VLESS default",
    log: { loglevel: "warning" },
    dns: {
      queryStrategy: "UseIPv4",
      disableFallbackIfMatch: true,
      servers: [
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
      { tag: "direct", protocol: "freedom", settings: { domainStrategy: "UseIPv4" } },
      { tag: "block", protocol: "blackhole" },
      { tag: "dns-out", protocol: "dns" },
    ],
    routing: {
      domainStrategy: "AsIs",
      rules: [
        { type: "field", ip: ["geoip:private"], outboundTag: "direct" },
        { type: "field", port: "53", network: "udp,tcp", outboundTag: "dns-out" },
        { type: "field", inboundTag: ["dns-foreign"], outboundTag: "us-vless" },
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
  return { direct: rules.direct.length, foreign: rules.foreign.length };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const [, , sourcePath, outputDirectory = "dist"] = process.argv;
  if (!sourcePath) throw new Error("Usage: node scripts/build.mjs <private-openclash-source.yaml> [output-directory]");
  const counts = await buildFiles("config/ProxyRules.conf", sourcePath, outputDirectory);
  process.stdout.write(`Built three clients; rule counts: ${JSON.stringify(counts)}\n`);
}
