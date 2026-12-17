import { unzipSync, type Unzipped } from 'fflate';
import type { ByokProvider } from './types.js';

export type HostIpResolver = (hostname: string) => Promise<string[]>;

export interface SafeUrlOptions {
  allowLocalhost?: boolean;
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxRedirects?: number;
  maxResponseBytes?: number;
  accept?: string;
  userAgent?: string;
  resolveHostIps?: HostIpResolver;
  fetchImpl?: typeof fetch;
}

export interface SafeFetchResult {
  ok: boolean;
  status: number;
  finalUrl: string;
  redirectCount: number;
  contentType?: string;
  text: string;
  truncated?: boolean;
  blockedReason?: string;
  error?: string;
}

export const DEFAULT_USER_AGENT = 'VeriMark/0.4 (+https://github.com/SaiqiangFeng/verimark)';

/**
 * Parses standard dotted-quad as well as decimal (2130706433), hex (0x7f000001),
 * octal (0177.0.0.1), and shorthand (127.1) IPv4 literals into 4 octets.
 */
function parseIpv4Octets(rawHost: string): [number, number, number, number] | null {
  const host = rawHost.trim().toLowerCase();
  if (!host) return null;

  // Single-integer IPv4 encoding (decimal or hex, e.g. 2130706433 or 0x7f000001)
  if (/^(?:0x[0-9a-f]+|\d+)$/.test(host)) {
    const val = host.startsWith('0x') ? Number.parseInt(host.slice(2), 16) : Number.parseInt(host, 10);
    if (!Number.isFinite(val) || val < 0 || val > 0xffffffff) return null;
    return [(val >>> 24) & 255, (val >>> 16) & 255, (val >>> 8) & 255, val & 255];
  }

  const parts = host.split('.');
  if (parts.length < 2 || parts.length > 4) return null;

  const parsePart = (p: string): number | null => {
    if (!p) return null;
    if (/^0x[0-9a-f]+$/.test(p)) return Number.parseInt(p.slice(2), 16);
    if (/^0[0-7]+$/.test(p)) return Number.parseInt(p, 8);
    if (/^\d+$/.test(p)) return Number.parseInt(p, 10);
    return null;
  };

  const nums = parts.map(parsePart);
  if (nums.some((n) => n === null || !Number.isFinite(n) || n < 0)) return null;
  const clean = nums as number[];

  if (clean.length === 4) {
    if (clean.some((n) => n > 255)) return null;
    return [clean[0], clean[1], clean[2], clean[3]];
  }
  if (clean.length === 3) {
    if (clean[0] > 255 || clean[1] > 255 || clean[2] > 0xffff) return null;
    return [clean[0], clean[1], (clean[2] >>> 8) & 255, clean[2] & 255];
  }
  if (clean.length === 2) {
    if (clean[0] > 255 || clean[1] > 0xffffff) return null;
    return [clean[0], (clean[1] >>> 16) & 255, (clean[1] >>> 8) & 255, clean[1] & 255];
  }
  return null;
}

function isPrivateIpv4Octets([a, b, c]: [number, number, number, number]): boolean {
  if (a === 0) return true; // 0.0.0.0/8 ("this network")
  if (a === 10) return true; // 10.0.0.0/8 private
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol assignments
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast + reserved (224.0.0.0 - 255.255.255.255)
  return false;
}

/**
 * Checks whether an IPv4 or IPv6 literal (with or without brackets / zone ID)
 * belongs to loopback, private, link-local, CGNAT, multicast, or reserved ranges.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/%.*$/, '');
  if (!ip) return true;

  // Check IPv4 (including decimal/hex/octal/shorthand)
  const v4 = parseIpv4Octets(ip);
  if (v4) {
    return isPrivateIpv4Octets(v4);
  }

  // Check IPv6
  if (ip.includes(':')) {
    if (ip === '::' || ip === '::1') return true;
    // IPv4-mapped IPv6: ::ffff:127.0.0.1 or ::ffff:7f00:1 or 0:0:0:0:0:ffff:...
    const mappedDotted = ip.match(/^(?:(?:0*:){0,5}ffff:)(\d+\.\d+\.\d+\.\d+)$/i);
    if (mappedDotted) {
      const mapped = parseIpv4Octets(mappedDotted[1]);
      return mapped ? isPrivateIpv4Octets(mapped) : true;
    }
    const mappedHex = ip.match(/^(?:(?:0*:){0,5}ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1], 16);
      const lo = Number.parseInt(mappedHex[2], 16);
      return isPrivateIpv4Octets([(hi >>> 8) & 255, hi & 255, (lo >>> 8) & 255, lo & 255]);
    }
    // 6to4 (2002::/16) embedding private IPv4
    const sixToFour = ip.match(/^2002:([0-9a-f]{1,4}):([0-9a-f]{1,4})(?::|$)/i);
    if (sixToFour) {
      const hi = Number.parseInt(sixToFour[1], 16);
      const lo = Number.parseInt(sixToFour[2], 16);
      if (isPrivateIpv4Octets([(hi >>> 8) & 255, hi & 255, (lo >>> 8) & 255, lo & 255])) {
        return true;
      }
    }
    // Unique Local Addresses (fc00::/7 -> fc.. or fd..)
    if (/^f[cd][0-9a-f]{2}:/.test(ip)) return true;
    // Link-Local (fe80::/10 -> fe80..febf)
    if (/^fe[89ab][0-9a-f]:/.test(ip)) return true;
    // Multicast (ff00::/8)
    if (/^ff[0-9a-f]{2}:/.test(ip)) return true;
    // Discard / unspecified / documentation (::/128, 100::/64, 2001:db8::/32)
    if (/^(?:0+:){7}0*1?$/.test(ip) || /^100:/.test(ip) || /^2001:db8:/.test(ip)) return true;
  }

  return false;
}

/**
 * Validates that a URL is a clean public http(s) endpoint without credentials,
 * localhost names, internal TLDs, or private/reserved IPv4/IPv6 literals.
 */
export function isSafePublicUrl(raw: string, options: SafeUrlOptions = {}): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;

    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (!host) return false;

    const isLoopbackName =
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '127.0.0.1' ||
      host === '[::1]' ||
      host === '::1';

    if (options.allowLocalhost && isLoopbackName) {
      return true;
    }

    if (
      isLoopbackName ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localdomain') ||
      host.endsWith('.home.arpa') ||
      host === 'metadata.google.internal'
    ) {
      return false;
    }

    // Reject single-label hostnames without dots unless IPv6 (prevents internal Docker/K8s service names like http://redis/)
    if (!host.includes('.') && !host.includes(':')) {
      return false;
    }

    if (isPrivateOrReservedIp(host)) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

async function readLimitedResponseText(
  res: Response,
  maxBytes: number
): Promise<{ text: string; truncated: boolean; exceededHardLimit: boolean }> {
  const declaredLen = Number(res.headers?.get?.('content-length') ?? '0');
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes * 4) {
    // Cancel body immediately on huge declared payloads
    try {
      await res.body?.cancel();
    } catch {
      // ignore
    }
    return { text: '', truncated: true, exceededHardLimit: true };
  }

  if (!res.body || typeof res.body.getReader !== 'function') {
    const raw =
      typeof res.text === 'function'
        ? await res.text()
        : typeof res.json === 'function'
          ? JSON.stringify(await res.json())
          : '';
    const bytes = new TextEncoder().encode(raw);
    if (bytes.length > maxBytes) {
      return {
        text: new TextDecoder().decode(bytes.subarray(0, maxBytes)),
        truncated: true,
        exceededHardLimit: false,
      };
    }
    return { text: raw, truncated: false, exceededHardLimit: false };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > maxBytes) {
        const remaining = Math.max(0, maxBytes - total);
        if (remaining > 0) chunks.push(value.subarray(0, remaining));
        total += remaining;
        truncated = true;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return { text: new TextDecoder('utf-8', { fatal: false }).decode(merged), truncated, exceededHardLimit: false };
}

/**
 * SSRF-hardened HTTP GET fetch:
 * 1. Validates initial URL via isSafePublicUrl().
 * 2. When resolveHostIps is supplied (Node/CLI), checks EVERY DNS-resolved IP against private/reserved ranges.
 * 3. Uses redirect: 'manual' and re-validates EVERY 3xx redirect hop (URL + DNS IPs) up to maxRedirects.
 * 4. Caps response body size and request timeout to prevent OOM / slow-loris attacks.
 */
export async function safeFetchPublic(
  rawUrl: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxRedirects = options.maxRedirects ?? 4;
  const maxResponseBytes = options.maxResponseBytes ?? 1_500_000;
  const accept = options.accept ?? 'text/html,application/xhtml+xml,application/json,*/*;q=0.8';
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const doFetch = options.fetchImpl ?? fetch;

  let currentUrl = rawUrl.trim();
  let redirectCount = 0;

  while (true) {
    if (!isSafePublicUrl(currentUrl)) {
      return {
        ok: false,
        status: 0,
        finalUrl: currentUrl,
        redirectCount,
        text: '',
        blockedReason: 'ssrf_unsafe_url',
        error: `目标地址未通过公开网络安全校验（已拦截非公网/内网/保留地址）：${currentUrl}`,
      };
    }

    if (options.resolveHostIps) {
      const hostname = new URL(currentUrl).hostname.replace(/^\[|\]$/g, '');
      try {
        const ips = await options.resolveHostIps(hostname);
        if (ips.length === 0) {
          return {
            ok: false,
            status: 0,
            finalUrl: currentUrl,
            redirectCount,
            text: '',
            blockedReason: 'dns_empty',
            error: `域名 ${hostname} 未解析出任何可用 IP 地址。`,
          };
        }
        const unsafeIp = ips.find((ip) => isPrivateOrReservedIp(ip));
        if (unsafeIp) {
          return {
            ok: false,
            status: 0,
            finalUrl: currentUrl,
            redirectCount,
            text: '',
            blockedReason: 'ssrf_private_dns_ip',
            error: `域名 ${hostname} DNS 解析命中非公网/内网 IP（${unsafeIp}），已由防 SSRF 策略拦截。`,
          };
        }
      } catch (err) {
        return {
          ok: false,
          status: 0,
          finalUrl: currentUrl,
          redirectCount,
          text: '',
          blockedReason: 'dns_resolution_failed',
          error: `域名 ${hostname} 解析失败：${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    let res: Response;
    try {
      res = await doFetch(currentUrl, {
        method: 'GET',
        headers: {
          'User-Agent': userAgent,
          Accept: accept,
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      return {
        ok: false,
        status: 0,
        finalUrl: currentUrl,
        redirectCount,
        text: '',
        error: `网络请求超时或失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }

    // Handle 3xx redirects manually so EVERY hop is re-validated before following
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers?.get?.('location') ?? null;
      try {
        await res.body?.cancel();
      } catch {
        // ignore
      }
      if (!location) {
        return {
          ok: false,
          status: res.status,
          finalUrl: currentUrl,
          redirectCount,
          text: '',
          error: `服务器返回 HTTP ${res.status} 重定向但缺少 Location 响应头。`,
        };
      }
      if (redirectCount >= maxRedirects) {
        return {
          ok: false,
          status: res.status,
          finalUrl: currentUrl,
          redirectCount,
          text: '',
          blockedReason: 'too_many_redirects',
          error: `重定向次数超过安全上限（最多 ${maxRedirects} 跳），已中止请求。`,
        };
      }
      try {
        currentUrl = new URL(location, currentUrl).toString();
      } catch {
        return {
          ok: false,
          status: res.status,
          finalUrl: currentUrl,
          redirectCount,
          text: '',
          blockedReason: 'invalid_redirect_url',
          error: `重定向目标地址格式非法：${location}`,
        };
      }
      redirectCount++;
      continue;
    }

    const { text, truncated, exceededHardLimit } = await readLimitedResponseText(res, maxResponseBytes);
    if (exceededHardLimit) {
      return {
        ok: false,
        status: res.status,
        finalUrl: currentUrl,
        redirectCount,
        text: '',
        blockedReason: 'response_too_large',
        error: `响应体积超过安全上限（${Math.round(maxResponseBytes / 1024)} KB），已拒绝读取。`,
      };
    }

    return {
      ok: res.ok,
      status: res.status,
      finalUrl: currentUrl,
      redirectCount,
      contentType: res.headers?.get?.('content-type') ?? undefined,
      text,
      truncated,
    };
  }
}

/**
 * Validates custom BYOK endpoint URLs.
 * Allows localhost/127.0.0.1 ONLY for local Ollama provider; all remote providers must use safe public URLs.
 */
export function validateByokBaseUrl(provider: ByokProvider, baseUrl?: string): { ok: boolean; error?: string } {
  if (!baseUrl || !baseUrl.trim()) return { ok: true };
  const allowLocalhost = provider === 'ollama';
  if (!isSafePublicUrl(baseUrl, { allowLocalhost })) {
    return {
      ok: false,
      error: allowLocalhost
        ? 'Ollama Base URL 仅允许指向 http(s) 本地回环地址或公开地址。'
        : `自定义 ${provider} Base URL 未通过网络安全校验（仅允许公开 http(s) 地址，已拦截内网或保留地址）。`,
    };
  }
  return { ok: true };
}

/**
 * Scrubs any accidental API key echo or credential token from error messages before surfacing them.
 */
export function redactSecrets(message: string, secrets: Array<string | undefined>): string {
  let out = message;
  for (const s of secrets) {
    if (s && s.trim().length >= 6) {
      out = out.split(s).join('[REDACTED_KEY]');
    }
  }
  return out
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED_KEY]')
    .replace(/(Bearer\s+)[A-Za-z0-9._\-+/=]{8,}/gi, '$1[REDACTED_KEY]');
}

export interface SafeUnzipOptions {
  maxCompressedBytes?: number;
  maxUncompressedBytes?: number;
  maxEntries?: number;
}

/**
 * Safely unzips OOXML (.docx) ZIP containers while guarding against:
 * - ZIP bombs (total decompressed byte cap + per-entry cap)
 * - Path traversal entry names (`../`, leading `/`, null bytes)
 * - Excessive archive entry counts
 */
export function safeUnzipDocx(bytes: Uint8Array, options: SafeUnzipOptions = {}): Unzipped {
  const maxCompressedBytes = options.maxCompressedBytes ?? 20 * 1024 * 1024; // 20 MB
  const maxUncompressedBytes = options.maxUncompressedBytes ?? 50 * 1024 * 1024; // 50 MB
  const maxEntries = options.maxEntries ?? 600;

  if (bytes.byteLength > maxCompressedBytes) {
    throw new Error(
      `文件体积超过安全上限（${Math.round(bytes.byteLength / 1024 / 1024)} MB > ${Math.round(maxCompressedBytes / 1024 / 1024)} MB）。`
    );
  }

  let entryCount = 0;
  let declaredTotal = 0;

  const archive = unzipSync(bytes, {
    filter(file) {
      entryCount++;
      if (entryCount > maxEntries) {
        throw new Error(`压缩包条目数超过安全上限（>${maxEntries}），已拒绝解压以防异常文件攻击。`);
      }
      const name = file.name;
      if (name.includes('..') || name.startsWith('/') || name.startsWith('\\') || name.includes('\0')) {
        throw new Error(`检测到非法压缩包路径条目（${name}），已拦截路径穿越风险。`);
      }
      declaredTotal += file.originalSize;
      if (declaredTotal > maxUncompressedBytes) {
        throw new Error(
          `解压后总体积超过安全上限（>${Math.round(maxUncompressedBytes / 1024 / 1024)} MB），疑似压缩炸弹，已拒绝解析。`
        );
      }
      return true;
    },
  });

  // Double-check actual decompressed byte sum (guards against spoofed ZIP header sizes)
  let actualTotal = 0;
  for (const data of Object.values(archive)) {
    actualTotal += data.byteLength;
    if (actualTotal > maxUncompressedBytes) {
      throw new Error(
        `实际解压体积超过安全上限（>${Math.round(maxUncompressedBytes / 1024 / 1024)} MB），已拒绝解析。`
      );
    }
  }

  return archive;
}
