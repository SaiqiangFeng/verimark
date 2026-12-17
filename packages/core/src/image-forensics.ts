import type { ImageForensicResult } from './types.js';

/**
 * Pure TypeScript, zero-native-dependency binary image metadata & provenance inspector.
 * Works identically in Node.js and modern browsers on Uint8Array buffers.
 *
 * Supported formats & real forensic signals:
 * - PNG: IHDR dimensions + tEXt / iTXt / zTXt chunks (A1111 Stable Diffusion parameters,
 *   ComfyUI prompt/workflow JSON, NovelAI, Midjourney, DALL-E, C2PA caBX/XMP).
 * - JPEG: SOF0/SOF2 dimensions + APP1 EXIF TIFF IFD tags (Make, Model, Software, DateTime,
 *   ImageDescription) + APP1 XMP + APP11 JUMBF/C2PA boxes.
 * - WebP: RIFF VP8/VP8L/VP8X dimensions + EXIF / XMP chunks.
 *
 * Honesty contract:
 * Never invents fake AI percentages when binary metadata is absent or stripped.
 */

const textDecoderUtf8 = new TextDecoder('utf-8', { fatal: false });
const textDecoderLatin1 = new TextDecoder('latin1');

function readUint16BE(buf: Uint8Array, off: number): number {
  return (buf[off] << 8) | buf[off + 1];
}

function readUint16LE(buf: Uint8Array, off: number): number {
  return buf[off] | (buf[off + 1] << 8);
}

function readUint32BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
}

function readUint32LE(buf: Uint8Array, off: number): number {
  return (buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | (buf[off + 3] << 24)) >>> 0;
}

function asciiAt(buf: Uint8Array, off: number, len: number): string {
  if (off < 0 || off + len > buf.length) return '';
  return textDecoderLatin1.decode(buf.subarray(off, off + len));
}

function detectFormat(bytes: Uint8Array): ImageForensicResult['format'] {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (bytes.length >= 12 && asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WEBP') {
    return 'webp';
  }
  return 'unknown';
}

function parseStableDiffusionParameters(raw: string): {
  prompt?: string;
  negativePrompt?: string;
  model?: string;
} {
  const negIdx = raw.indexOf('Negative prompt:');
  const stepsIdx = raw.indexOf('Steps:');
  let prompt = raw;
  let negativePrompt: string | undefined;

  if (negIdx >= 0) {
    prompt = raw.slice(0, negIdx).trim();
    const negEnd = stepsIdx > negIdx ? stepsIdx : raw.length;
    negativePrompt = raw.slice(negIdx + 'Negative prompt:'.length, negEnd).trim();
  } else if (stepsIdx >= 0) {
    prompt = raw.slice(0, stepsIdx).trim();
  }

  const modelMatch = raw.match(/Model:\s*([^,\n]+)/i);
  return {
    prompt: prompt || undefined,
    negativePrompt: negativePrompt || undefined,
    model: modelMatch?.[1]?.trim(),
  };
}

function parseComfyPromptJson(raw: string): { prompt?: string; model?: string } {
  try {
    const obj = JSON.parse(raw) as Record<string, { class_type?: string; inputs?: Record<string, unknown> }>;
    const texts: string[] = [];
    let model: string | undefined;
    for (const node of Object.values(obj)) {
      if (!node || typeof node !== 'object') continue;
      if (node.inputs && typeof node.inputs.text === 'string' && node.inputs.text.trim()) {
        texts.push(node.inputs.text.trim());
      }
      if (node.inputs && typeof node.inputs.ckpt_name === 'string') {
        model = node.inputs.ckpt_name;
      }
    }
    return {
      prompt: texts.length > 0 ? texts.join(' | ') : undefined,
      model,
    };
  } catch {
    return {};
  }
}

function parseTiffExif(tiff: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  if (tiff.length < 8) return out;
  const endian = asciiAt(tiff, 0, 2);
  const little = endian === 'II';
  if (!little && endian !== 'MM') return out;

  const u16 = (o: number) => (little ? readUint16LE(tiff, o) : readUint16BE(tiff, o));
  const u32 = (o: number) => (little ? readUint32LE(tiff, o) : readUint32BE(tiff, o));

  if (u16(2) !== 42) return out;
  const ifdOffset = u32(4);
  if (ifdOffset + 2 > tiff.length) return out;

  const tagNames: Record<number, string> = {
    0x010e: 'ImageDescription',
    0x010f: 'Make',
    0x0110: 'Model',
    0x0131: 'Software',
    0x0132: 'DateTime',
    0x013b: 'Artist',
    0x8298: 'Copyright',
  };

  const count = u16(ifdOffset);
  for (let i = 0; i < count; i++) {
    const entryOff = ifdOffset + 2 + i * 12;
    if (entryOff + 12 > tiff.length) break;
    const tag = u16(entryOff);
    const type = u16(entryOff + 2);
    const num = u32(entryOff + 4);
    const name = tagNames[tag];
    if (!name || type !== 2 || num === 0) continue; // ASCII strings
    const valOffset = num <= 4 ? entryOff + 8 : u32(entryOff + 8);
    if (valOffset + num > tiff.length) continue;
    const str = textDecoderUtf8
      .decode(tiff.subarray(valOffset, valOffset + num))
      .replace(/\0+$/, '')
      .trim();
    if (str) out[name] = str;
  }
  return out;
}

function extractC2paClaimGenerator(boxBytes: Uint8Array): string | undefined {
  const text = textDecoderLatin1.decode(boxBytes.subarray(0, Math.min(boxBytes.length, 32768)));
  const m =
    text.match(/claim_generator[\x00-\x20"'=:]{1,8}([A-Za-z0-9_.\-\/ ]{3,64})/) ??
    text.match(/(Adobe Photoshop[^"\x00]{0,32}|Adobe Firefly[^"\x00]{0,32}|OpenAI[^"\x00]{0,32}|Google[^"\x00]{0,32}|Leica[^"\x00]{0,32}|Sony[^"\x00]{0,32}|Truepic[^"\x00]{0,32}|c2pa-rs[^"\x00]{0,24})/i);
  return m?.[1]?.trim();
}

function inspectXmpText(xmp: string, result: ImageForensicResult): void {
  result.rawMetadata['XMP'] = xmp.slice(0, 1200);

  // IPTC DigitalSourceType standard (cv.iptc.org/newscodes/digitalsourcetype/...)
  const dstMatch = xmp.match(
    /(?:DigitalSourceType[^>]*>|digitalsourcetype\/)(trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|trainedAlgorithmicData|digitalCapture|compositeCapture|algorithmicMedia|virtualRecording)/i
  );
  if (dstMatch) {
    result.digitalSourceType = dstMatch[1];
    result.rawMetadata['IPTC:DigitalSourceType'] = dstMatch[1];
    if (/trainedAlgorithmic|algorithmicMedia/i.test(dstMatch[1])) {
      result.provenanceStatus = result.provenanceStatus === 'c2pa_found' ? 'c2pa_found' : 'ai_metadata_found';
      result.notes.push(`XMP 中检出 IPTC 标准声明 DigitalSourceType=${dstMatch[1]}（实证 AI 算法生成/合成媒体）。`);
    } else if (/digitalCapture/i.test(dstMatch[1])) {
      result.notes.push(`XMP 中检出 IPTC 标准声明 DigitalSourceType=${dstMatch[1]}（实拍数字采集标记）。`);
    }
  }

  if (/c2pa|contentcredentials|jumbf/i.test(xmp)) {
    result.provenanceStatus = 'c2pa_found';
    result.c2paVerificationStage =
      result.c2paVerificationStage === 'jumbf_box_detected_unverified'
        ? 'jumbf_box_detected_unverified'
        : 'metadata_declared_only';
    result.notes.push('XMP 中检测到 C2PA Content Credentials 元数据声明（仅读取文本声明，尚未做密码学签名与可信根链验签）。');
  }
  const creatorTool = xmp.match(/<(?:xmp:CreatorTool|tiff:Software)>([^<]+)<\/(?:xmp:CreatorTool|tiff:Software)>/i);
  if (creatorTool) {
    result.software = creatorTool[1].trim();
  }
  if (/Midjourney|DALL-?E|Stable Diffusion|ComfyUI|Adobe Firefly|NovelAI|Flux|Ideogram/i.test(xmp)) {
    if (result.provenanceStatus !== 'c2pa_found') {
      result.provenanceStatus = 'ai_metadata_found';
    }
    const gen = xmp.match(/(Midjourney|DALL-?E|Stable Diffusion|ComfyUI|Adobe Firefly|NovelAI|Flux|Ideogram)/i);
    if (gen) result.generator = gen[1];
  }
}

function inspectPng(bytes: Uint8Array, result: ImageForensicResult): void {
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const len = readUint32BE(bytes, offset);
    const type = asciiAt(bytes, offset + 4, 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > bytes.length) break;

    if (type === 'IHDR' && len >= 8) {
      result.width = readUint32BE(bytes, dataStart);
      result.height = readUint32BE(bytes, dataStart + 4);
    } else if (type === 'tEXt') {
      const chunk = bytes.subarray(dataStart, dataEnd);
      const nul = chunk.indexOf(0);
      if (nul > 0) {
        const key = textDecoderLatin1.decode(chunk.subarray(0, nul));
        const val = textDecoderUtf8.decode(chunk.subarray(nul + 1));
        result.rawMetadata[key] = val.slice(0, 2000);
      }
    } else if (type === 'iTXt') {
      const chunk = bytes.subarray(dataStart, dataEnd);
      const nul1 = chunk.indexOf(0);
      if (nul1 > 0 && nul1 + 3 < chunk.length) {
        const key = textDecoderLatin1.decode(chunk.subarray(0, nul1));
        const compressionFlag = chunk[nul1 + 1];
        // Skip compressionFlag (1), compressionMethod (1), languageTag (null-term), translatedKeyword (null-term)
        let cursor = nul1 + 3;
        const nul2 = chunk.indexOf(0, cursor);
        if (nul2 >= 0) {
          cursor = nul2 + 1;
          const nul3 = chunk.indexOf(0, cursor);
          if (nul3 >= 0) {
            cursor = nul3 + 1;
            if (compressionFlag === 0) {
              const val = textDecoderUtf8.decode(chunk.subarray(cursor));
              result.rawMetadata[key] = val.slice(0, 2000);
            } else {
              result.rawMetadata[key] = '[compressed iTXt chunk present]';
            }
          }
        }
      }
    } else if (type === 'zTXt') {
      const chunk = bytes.subarray(dataStart, dataEnd);
      const nul = chunk.indexOf(0);
      if (nul > 0) {
        const key = textDecoderLatin1.decode(chunk.subarray(0, nul));
        result.rawMetadata[key] = '[compressed zTXt chunk present]';
      }
    } else if (type === 'caBX') {
      result.provenanceStatus = 'c2pa_found';
      result.c2paVerificationStage = 'jumbf_box_detected_unverified';
      const claimGen = extractC2paClaimGenerator(bytes.subarray(dataStart, dataEnd));
      if (claimGen) {
        result.c2paClaimGenerator = claimGen;
        result.generator = result.generator ?? claimGen;
      }
      result.rawMetadata['caBX'] = `C2PA JUMBF box (${len} bytes)${claimGen ? ` · generator=${claimGen}` : ''}`;
      result.notes.push(
        `PNG 中检测到 C2PA JUMBF 内容凭证块（caBX${claimGen ? `，声明签发工具：${claimGen}` : ''}；注意：当前仅完成容器与元数据提取，未执行密码学签名及受信任 CA 证书链验签）。`
      );
    } else if (type === 'eXIf') {
      const exifTags = parseTiffExif(bytes.subarray(dataStart, dataEnd));
      Object.assign(result.rawMetadata, exifTags);
    }

    offset = dataEnd + 4;
    if (type === 'IEND') break;
  }

  // Interpret extracted PNG metadata
  for (const [key, val] of Object.entries(result.rawMetadata)) {
    const lk = key.toLowerCase();
    if (lk === 'parameters') {
      result.provenanceStatus = 'ai_metadata_found';
      result.generator = result.generator ?? 'Stable Diffusion / WebUI';
      const parsed = parseStableDiffusionParameters(val);
      result.prompt = parsed.prompt ?? result.prompt;
      result.negativePrompt = parsed.negativePrompt ?? result.negativePrompt;
      result.model = parsed.model ?? result.model;
      result.notes.push('检测到 PNG `parameters` 生成参数块（实证 AI 生成元数据）。');
    } else if (lk === 'prompt' || lk === 'workflow') {
      result.provenanceStatus = 'ai_metadata_found';
      result.generator = 'ComfyUI';
      const parsed = parseComfyPromptJson(val);
      result.prompt = parsed.prompt ?? result.prompt;
      result.model = parsed.model ?? result.model;
      result.notes.push(`检测到 PNG \`${key}\` 工作流元数据（实证 ComfyUI 生成）。`);
    } else if (lk === 'software' || lk === 'source' || lk === 'description' || lk === 'comment') {
      if (lk === 'software') result.software = val;
      if (/NovelAI|Midjourney|ComfyUI|Stable Diffusion|DALL-?E|Firefly|Nano Banana|Google Flow|Veo|Flux/i.test(val)) {
        result.provenanceStatus = 'ai_metadata_found';
        const gm = val.match(/(NovelAI|Midjourney|ComfyUI|Stable Diffusion|DALL-?E|Firefly|Nano Banana|Google Flow|Veo|Flux)/i);
        if (gm) result.generator = gm[1];
        if (lk === 'description' || lk === 'comment') {
          result.prompt = result.prompt ?? val;
        }
        result.notes.push(`在 PNG \`${key}\` 中检测到 AI 生成工具标识（${result.generator ?? val.slice(0, 40)}）。`);
      }
    } else if (lk.includes('xmp')) {
      inspectXmpText(val, result);
    }
  }
}

function inspectJpeg(bytes: Uint8Array, result: ImageForensicResult): void {
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      offset += 2;
      continue;
    }
    const segLen = readUint16BE(bytes, offset + 2);
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;
    const segData = bytes.subarray(offset + 4, offset + 2 + segLen);

    // SOF0 / SOF2 dimensions
    if ((marker === 0xc0 || marker === 0xc2) && segData.length >= 5) {
      result.height = readUint16BE(segData, 1);
      result.width = readUint16BE(segData, 3);
    } else if (marker === 0xe1) {
      // APP1: EXIF or XMP
      if (asciiAt(segData, 0, 6) === 'Exif\0\0') {
        const exif = parseTiffExif(segData.subarray(6));
        Object.assign(result.rawMetadata, exif);
        if (exif.Make) result.cameraMake = exif.Make;
        if (exif.Model) result.cameraModel = exif.Model;
        if (exif.Software) result.software = exif.Software;
        if (exif.DateTime) result.dateTime = exif.DateTime;
        if (exif.ImageDescription) result.rawMetadata['ImageDescription'] = exif.ImageDescription;
      } else if (asciiAt(segData, 0, 29).startsWith('http://ns.adobe.com/xap/1.0/')) {
        const xmpStr = textDecoderUtf8.decode(segData.subarray(29));
        inspectXmpText(xmpStr, result);
      }
    } else if (marker === 0xeb) {
      // APP11: JUMBF / C2PA
      const probe = textDecoderLatin1.decode(segData.subarray(0, Math.min(64, segData.length)));
      if (/c2pa|jumb/i.test(probe)) {
        result.provenanceStatus = 'c2pa_found';
        result.c2paVerificationStage = 'jumbf_box_detected_unverified';
        result.rawMetadata['APP11_C2PA'] = `JUMBF/C2PA box (${segData.length} bytes)`;
        result.notes.push(
          'JPEG APP11 中检测到 C2PA JUMBF 内容凭证容器（注意：仅完成容器检测，未执行密码学签名及 CA 证书链验签）。'
        );
      }
    }

    offset += 2 + segLen;
  }

  if (result.provenanceStatus === 'metadata_absent' && (result.cameraMake || result.cameraModel)) {
    result.provenanceStatus = 'camera_exif_found';
    result.notes.push(
      `检测到相机 EXIF 硬件信息（${[result.cameraMake, result.cameraModel].filter(Boolean).join(' ')}）；注意：EXIF 可被后期工具修改，仅作来源线索。`
    );
  }
  if (
    result.software &&
    /Midjourney|DALL-?E|Stable Diffusion|ComfyUI|Adobe Firefly|NovelAI|Flux/i.test(result.software)
  ) {
    result.provenanceStatus = 'ai_metadata_found';
    result.generator = result.software;
    result.notes.push(`EXIF Software 字段标明由 AI 工具生成（${result.software}；注意：元数据可被修改或剥离，仅作声明线索）。`);
  }
}

function inspectWebp(bytes: Uint8Array, result: ImageForensicResult): void {
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const fourcc = asciiAt(bytes, offset, 4);
    const size = readUint32LE(bytes, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(bytes.length, dataStart + size);
    const chunk = bytes.subarray(dataStart, dataEnd);

    if (fourcc === 'VP8X' && chunk.length >= 10) {
      result.width = 1 + (chunk[4] | (chunk[5] << 8) | (chunk[6] << 16));
      result.height = 1 + (chunk[7] | (chunk[8] << 8) | (chunk[9] << 16));
    } else if (fourcc === 'EXIF') {
      const exif = parseTiffExif(chunk.subarray(asciiAt(chunk, 0, 6) === 'Exif\0\0' ? 6 : 0));
      Object.assign(result.rawMetadata, exif);
      if (exif.Make || exif.Model) {
        result.cameraMake = exif.Make;
        result.cameraModel = exif.Model;
        result.provenanceStatus = 'camera_exif_found';
      }
    } else if (fourcc === 'XMP ') {
      inspectXmpText(textDecoderUtf8.decode(chunk), result);
    }

    offset = dataStart + size + (size % 2);
  }
}

export function inspectImageBytes(filePath: string, bytes: Uint8Array): ImageForensicResult {
  const format = detectFormat(bytes);
  const result: ImageForensicResult = {
    filePath,
    format,
    byteSize: bytes.byteLength,
    provenanceStatus: 'metadata_absent',
    c2paVerificationStage: 'none',
    rawMetadata: {},
    notes: [],
  };

  if (format === 'png') {
    inspectPng(bytes, result);
  } else if (format === 'jpeg') {
    inspectJpeg(bytes, result);
  } else if (format === 'webp') {
    inspectWebp(bytes, result);
  } else {
    result.notes.push('无法识别为标准 PNG / JPEG / WebP 二进制头。');
  }

  if (result.provenanceStatus === 'metadata_absent') {
    result.notes.push(
      '未检出 PNG 生成参数、EXIF 相机硬件指纹或 C2PA 凭证（可能已被二次导出/社媒压缩剥离）。依据诚实原则，无法仅凭静态像素断定是否为 AI 生成，建议由作者补充来源证据补丁。'
    );
  }

  return result;
}
