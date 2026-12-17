import { strToU8, zipSync } from 'fflate';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_PROFILES,
  computeCountsAndVerdict,
  enrichReportWithByok,
  inspectDocuments,
  inspectImageBytes,
  isPrivateOrReservedIp,
  isSafePublicUrl,
  parseDocxBytes,
  redactSecrets,
  runLiveSourceVerification,
  safeFetchPublic,
  safeUnzipDocx,
  validateByokBaseUrl,
  type InputDocument,
} from '../packages/core/src/index.js';

const REPO_ROOT = path.resolve(__dirname, '..');

describe('V0.4 Stage A — P0 Network, BYOK & File Security (V04-A01)', () => {
  it('blocks private, loopback, link-local, CGNAT, IPv6, decimal, hex, and octal IPs while allowing public URLs', () => {
    // Positive public targets
    expect(isSafePublicUrl('https://api.crossref.org/works/10.1145/3442188.3445922')).toBe(true);
    expect(isSafePublicUrl('https://example.org/article?id=1')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);
    expect(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);

    // Adversarial non-public / SSRF bypass URLs
    const unsafeUrls = [
      'http://localhost:8080/admin',
      'http://sub.localhost/secret',
      'http://127.0.0.1/internal',
      'http://127.1/shorthand',
      'http://2130706433/decimal-loopback',
      'http://0x7f000001/hex-loopback',
      'http://0177.0.0.1/octal-loopback',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1/private',
      'http://172.16.5.9/private',
      'http://192.168.1.1/router',
      'http://100.64.0.1/cgnat',
      'http://[::1]/ipv6-loopback',
      'http://[::ffff:127.0.0.1]/ipv4-mapped-v6',
      'http://[fe80::1]/link-local-v6',
      'http://[fc00::1]/ula-v6',
      'http://redis/single-label',
      'http://metadata.google.internal/computeMetadata/v1/',
      'https://user:pass@example.org/with-creds',
      'file:///etc/passwd',
    ];
    for (const u of unsafeUrls) {
      expect(isSafePublicUrl(u), `Expected SSRF guard to block ${u}`).toBe(false);
    }

    // Raw IP checks including hex-mapped IPv4-in-IPv6
    expect(isPrivateOrReservedIp('::ffff:7f00:1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:a9fe:a9fe')).toBe(true);
    expect(isPrivateOrReservedIp('fd12:3456:789a::1')).toBe(true);
  });

  it('blocks 302 redirect from public URL to internal metadata IP before second request is issued', async () => {
    const calledUrls: string[] = [];
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(url);
      expect(init?.redirect).toBe('manual');
      if (url === 'https://public.example.org/jump') {
        return new Response('', {
          status: 302,
          headers: { location: 'http://169.254.169.254/latest/meta-data/' },
        });
      }
      return new Response('SHOULD NEVER BE REACHED', { status: 200 });
    });

    const result = await safeFetchPublic('https://public.example.org/jump', {
      fetchImpl: mockFetch as unknown as typeof fetch,
      resolveHostIps: async () => ['93.184.216.34'],
    });

    expect(result.ok).toBe(false);
    expect(result.blockedReason).toBe('ssrf_unsafe_url');
    expect(calledUrls).toEqual(['https://public.example.org/jump']);
  });

  it('follows safe public redirects up to maxRedirects and blocks redirect loops', async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === 'https://public.example.org/a') {
        return new Response('', { status: 301, headers: { location: 'https://public.example.org/b' } });
      }
      if (url === 'https://public.example.org/b') {
        return new Response('<html><title>Final Public Page</title></html>', { status: 200 });
      }
      // Infinite loop
      return new Response('', { status: 302, headers: { location: 'https://public.example.org/loop' } });
    });

    const okRes = await safeFetchPublic('https://public.example.org/a', {
      fetchImpl: mockFetch as unknown as typeof fetch,
      resolveHostIps: async () => ['93.184.216.34'],
      maxRedirects: 3,
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.finalUrl).toBe('https://public.example.org/b');
    expect(okRes.redirectCount).toBe(1);
    expect(okRes.text).toContain('Final Public Page');

    const loopRes = await safeFetchPublic('https://public.example.org/loop', {
      fetchImpl: mockFetch as unknown as typeof fetch,
      resolveHostIps: async () => ['93.184.216.34'],
      maxRedirects: 2,
    });
    expect(loopRes.ok).toBe(false);
    expect(loopRes.blockedReason).toBe('too_many_redirects');
  });

  it('blocks DNS rebinding where a public hostname resolves to a private/loopback IP', async () => {
    const mockFetch = vi.fn(async () => new Response('SECRET', { status: 200 }));
    const res = await safeFetchPublic('https://rebind.attacker.example/data', {
      fetchImpl: mockFetch as unknown as typeof fetch,
      resolveHostIps: async () => ['93.184.216.34', '127.0.0.1'],
    });
    expect(res.ok).toBe(false);
    expect(res.blockedReason).toBe('ssrf_private_dns_ip');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('rejects oversized declared response bodies cleanly', async () => {
    const mockFetch = vi.fn(async () => {
      return new Response('x', {
        status: 200,
        headers: { 'content-length': String(100 * 1024 * 1024) },
      });
    });
    const res = await safeFetchPublic('https://public.example.org/huge', {
      fetchImpl: mockFetch as unknown as typeof fetch,
      maxResponseBytes: 1024,
    });
    expect(res.ok).toBe(false);
    expect(res.blockedReason).toBe('response_too_large');
  });

  it('hardens BYOK custom baseUrl validation, Gemini header-based API key, and error secret redaction', async () => {
    expect(validateByokBaseUrl('openai-compatible', 'http://127.0.0.1:8080/v1').ok).toBe(false);
    expect(validateByokBaseUrl('gemini', 'http://169.254.169.254/v1').ok).toBe(false);
    expect(validateByokBaseUrl('ollama', 'http://localhost:11434').ok).toBe(true);
    expect(validateByokBaseUrl('openai-compatible', 'https://api.deepseek.com/v1').ok).toBe(true);

    expect(redactSecrets('failed with key=AIzaSySecretToken123456 and Bearer sk-abcdef123456', ['AIzaSySecretToken123456'])).not.toContain(
      'AIzaSySecretToken123456'
    );
    expect(redactSecrets('Authorization Bearer sk-live-secret-99999 failed', [])).toContain('[REDACTED_KEY]');

    // Verify Gemini passes API key in x-goog-api-key header (NEVER URL query) and scrubs echoed keys on error
    const secretKey = 'AIzaTestSecretKey987654321';
    const doc: InputDocument = { path: 'sample.md', content: '# 报告\n\n2025 年营收增长 80%。' };
    const base = await inspectDocuments([doc], { mode: 'lite', profileId: 'executive-report' });

    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      expect(url).not.toContain(secretKey);
      expect(url).not.toContain('key=');
      const headers = new Headers(init?.headers);
      expect(headers.get('x-goog-api-key')).toBe(secretKey);
      return new Response(`Upstream error echoing ${secretKey}`, { status: 401 });
    });

    vi.stubGlobal('fetch', mockFetch);
    try {
      await expect(
        enrichReportWithByok(base, [doc], {
          provider: 'gemini',
          apiKey: secretKey,
          model: 'gemini-2.5-flash',
        })
      ).rejects.toSatisfy((err: Error) => {
        expect(err.message).toContain('[REDACTED_KEY]');
        expect(err.message).not.toContain(secretKey);
        return true;
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('guards .docx unzipping against path-traversal entries and oversized uncompressed payloads', () => {
    const traversalZip = zipSync({
      '../evil.xml': strToU8('<evil/>'),
      'word/document.xml': strToU8('<w:document><w:body/></w:document>'),
    });
    expect(() => parseDocxBytes(traversalZip)).toThrow(/路径穿越/);

    const bigText = 'A'.repeat(200_000);
    const bombZip = zipSync({
      'word/document.xml': strToU8(`<w:document><w:body><w:p><w:r><w:t>${bigText}</w:t></w:r></w:p></w:body></w:document>`),
    });
    expect(() => safeUnzipDocx(bombZip, { maxUncompressedBytes: 50_000 })).toThrow(/压缩炸弹|上限/);
  });
});

describe('V0.4 Stage A — Evidence State Governance, C2PA Depth & Docs Sync (V04-A02 ~ V04-A07)', () => {
  it('separates cited_unverified (offline URL) from source_exists (L2 live hit) and source_supports (local doc)', async () => {
    const doc: InputDocument = {
      path: 'evidence-states.md',
      content: `# 核验测试

参考外部报道指出 2025 年市场规模达到 120 亿元（https://www.reuters.com/tech/sample-report）。
另见本地基准说明 [docs/README.md](docs/README.md) 记载了 2026 年规范。
`,
    };
    const offline = await inspectDocuments([doc], { mode: 'lite', profileId: 'article-essay' });
    const extAnn = offline.annotations.find((a) => a.evidenceRefs.some((r) => r.target.includes('reuters.com')));
    const localAnn = offline.annotations.find((a) => a.evidenceRefs.some((r) => r.target.includes('docs/README.md')));

    expect(extAnn).toBeDefined();
    expect(extAnn?.sourceState).toBe('cited_unverified');
    expect(extAnn?.citationVerified).toBe(false);
    expect(localAnn?.sourceState).toBe('source_supports');
    expect(localAnn?.citationVerified).toBe(true);

    // Offline external citation MUST NOT inflate groundedClaims!
    expect(offline.scholarSummary.claimGrounding.citedUnverifiedClaims).toBeGreaterThanOrEqual(1);
    expect(offline.counts.citedUnverified).toBeGreaterThanOrEqual(1);

    // After L2 HTTP 200 live probe, external URL upgrades strictly to source_exists (NOT pretending semantic support)
    const mockFetch = vi.fn(async () => new Response('<html><title>Reuters Sample</title></html>', { status: 200 }));
    const live = await runLiveSourceVerification(offline, [doc], {
      fetchImpl: mockFetch as unknown as typeof fetch,
      resolveHostIps: async () => ['93.184.216.34'],
    });
    const upgraded = live.annotations.find((a) => a.evidenceRefs.some((r) => r.target.includes('reuters.com')));
    expect(upgraded?.sourceState).toBe('source_exists');
    expect(upgraded?.title).toContain('请复核内容是否支持原文');
    expect(upgraded?.verificationRecord?.method).toBe('http_probe');
  });

  it('surfaces SSRF redirect block inside live-verifier transparently as unreachable (not fabricated)', async () => {
    const doc: InputDocument = {
      path: 'ssrf-live.md',
      content: '# 链接测试\n\n详情见 https://evil-redirect.example.org/start 的 2025 年报告。',
    };
    const base = await inspectDocuments([doc], { mode: 'lite', profileId: 'article-essay' });
    const mockFetch = vi.fn(async () => {
      return new Response('', { status: 302, headers: { location: 'http://127.0.0.1:9200/' } });
    });
    const live = await runLiveSourceVerification(base, [doc], {
      fetchImpl: mockFetch as unknown as typeof fetch,
      resolveHostIps: async () => ['93.184.216.34'],
    });
    const blockedAnn = live.annotations.find((a) => a.title.includes('安全策略拦截'));
    expect(blockedAnn).toBeDefined();
    expect(blockedAnn?.status).toBe('unknown');
    expect(blockedAnn?.sourceState).toBe('unreachable');
  });

  it('explicitly disclaims universal truthfulness certification on PASS verdict', () => {
    const clean = computeCountsAndVerdict([]);
    expect(clean.verdict).toBe('PASS');
    expect(clean.verdictSummary).toContain('不代表全文获得绝对真实性认证');
  });

  it('distinguishes C2PA verification stages honestly (none vs metadata_declared_only vs jumbf_box_detected_unverified)', () => {
    const makeChunk = (type: string, data: Uint8Array): Uint8Array => {
      const out = new Uint8Array(12 + data.length);
      const dv = new DataView(out.buffer);
      dv.setUint32(0, data.length, false);
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
      out.set(data, 8);
      return out;
    };
    const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const ihdr = new Uint8Array(13);
    new DataView(ihdr.buffer).setUint32(0, 320, false);
    new DataView(ihdr.buffer).setUint32(4, 240, false);

    const buildPng = (extra: Uint8Array[]) => {
      const parts = [sig, makeChunk('IHDR', ihdr), ...extra, makeChunk('IEND', new Uint8Array(0))];
      const buf = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
      let off = 0;
      for (const p of parts) {
        buf.set(p, off);
        off += p.length;
      }
      return buf;
    };

    const plain = inspectImageBytes('plain.png', buildPng([]));
    expect(plain.c2paVerificationStage).toBe('none');

    const xmpOnly = inspectImageBytes(
      'xmp-c2pa.png',
      buildPng([makeChunk('iTXt', new TextEncoder().encode('XML:com.adobe.xmp\0\0\0\0\0<xmp>c2pa manifest</xmp>'))])
    );
    expect(xmpOnly.c2paVerificationStage).toBe('metadata_declared_only');

    const jumbf = inspectImageBytes(
      'jumbf-c2pa.png',
      buildPng([makeChunk('caBX', new TextEncoder().encode('jumbc2pa\0claim_generator="Adobe Firefly"'))])
    );
    expect(jumbf.c2paVerificationStage).toBe('jumbf_box_detected_unverified');
    expect(jumbf.notes.join(' ')).toContain('未执行密码学签名');
  });

  it('keeps all 7 profiles/*.json synced with BUILTIN_PROFILES with zero semantic contradiction', () => {
    for (const [id, expected] of Object.entries(BUILTIN_PROFILES)) {
      const filePath = path.join(REPO_ROOT, 'profiles', `${id}.json`);
      expect(fs.existsSync(filePath), `Missing profiles/${id}.json`).toBe(true);
      const raw = fs.readFileSync(filePath, 'utf-8');
      expect(raw).not.toContain('标记为已实证（Verified）');
      const parsed = JSON.parse(raw);
      expect(parsed).toEqual(expected);
    }
  });

  it('maintains the 7 canonical authority documents and archived historical specs', () => {
    const expectedDocs = [
      'docs/README.md',
      'docs/CHARTER-AND-PRD.md',
      'docs/EVIDENCE-AND-RULES.md',
      'docs/ARCHITECTURE-AND-SECURITY.md',
      'docs/DESIGN-AND-VIZ.md',
      'docs/TRACEABILITY-AND-TESTS.md',
      'docs/CHANGELOG-AND-LIMITATIONS.md',
      'docs/archive/SPEC-v0.1.md',
      'docs/archive/SPEC-v0.2.md',
      'docs/archive/SPEC-v0.3.md',
    ];
    for (const rel of expectedDocs) {
      expect(fs.existsSync(path.join(REPO_ROOT, rel)), `Missing canonical doc ${rel}`).toBe(true);
    }
  });
});
