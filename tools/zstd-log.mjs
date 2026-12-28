// 读 DSH 的会话日志（zstd）。
//
// 坑：DSH 的 session.v4.jsonl.zstd 是「追加式」的——每写一段就追加一个独立 zstd 帧。
// 新版 Node（如 24.22）的 zstdDecompressSync 能一次读完所有帧；
// 但 DSH 桌面端自带的 Electron 内置 Node（如 24.21）只解第一帧，后面的会报
// ZSTD_error_prefix_unknown（或流式里只拿到第一帧）。所以这里先按帧拆开再逐帧解。

import { zstdDecompressSync } from 'node:zlib';

const ZSTD_MAGIC = 0xfd2fb528;
const SKIP_MAGIC_MASK = 0xfffffff0;
const SKIP_MAGIC = 0x184d2a50;

/** 找下一个普通的 zstd 帧结尾（按 RFC 8878 跳过帧头 + 所有 block）。 */
function frameEnd(buf, start) {
  let p = start + 4;
  const fhd = buf[p++];
  const fcsFlag = fhd >> 6;
  const single = (fhd >> 5) & 1;
  const checksum = (fhd >> 2) & 1;
  const dictFlag = fhd & 3;
  const dictSize = [0, 1, 2, 4][dictFlag];
  const fcsSize = fcsFlag === 0 ? (single ? 1 : 0) : [0, 2, 4, 8][fcsFlag];
  if (!single) p += 1; // window descriptor
  p += dictSize + fcsSize;
  for (;;) {
    if (p + 3 > buf.length) throw new Error('zstd: frame truncated (block header)');
    const bh = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16);
    p += 3;
    const last = bh & 1;
    const type = (bh >> 1) & 3;
    const size = bh >>> 3;
    if (type === 0 || type === 2) p += size;
    else if (type === 1) p += 1;
    else throw new Error('zstd: reserved block type');
    if (last) break;
  }
  if (checksum) p += 4;
  if (p > buf.length) throw new Error('zstd: frame truncated');
  return p;
}

/**
 * 解压一个可能包含多个 zstd 帧的 Buffer，返回 UTF-8 文本。
 * 先试整段（新版 Node 直接支持多帧）；失败则自己拆帧逐段解。
 */
export function zstdText(raw) {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  if (buf.length === 0) return '';
  // 始终自己拆帧：有的运行时整段解不报错却只返回第一帧，不能依赖它。
  const parts = [];
  let p = 0;
  while (p + 4 <= buf.length) {
    const magic = buf.readUInt32LE(p);
    if (magic === ZSTD_MAGIC) {
      const end = frameEnd(buf, p);
      parts.push(zstdDecompressSync(buf.subarray(p, end)).toString('utf8'));
      p = end;
    } else if ((magic & SKIP_MAGIC_MASK) === SKIP_MAGIC) {
      const skip = buf.readUInt32LE(p + 4);
      p += 8 + skip;
    } else {
      throw new Error(`zstd: unknown frame at byte ${p}`);
    }
  }
  return parts.join('');
}
