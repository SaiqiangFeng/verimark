import dns from 'node:dns/promises';
import type { HostIpResolver } from '@verimark/core';

/**
 * Node.js DNS resolver for SSRF protection: resolves both IPv4 (A) and IPv6 (AAAA)
 * records so every resolved IP is verified against private/reserved ranges before
 * any outbound HTTP request or redirect hop is executed.
 */
export const nodeResolveHostIps: HostIpResolver = async (hostname: string): Promise<string[]> => {
  const clean = hostname.trim().replace(/^\[|\]$/g, '');
  const records = await dns.lookup(clean, { all: true, verbatim: true });
  return records.map((r) => r.address);
};
