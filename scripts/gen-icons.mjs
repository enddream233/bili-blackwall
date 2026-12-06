import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function renderIcon(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const r = Math.max(2, Math.round(size * 0.2));
  const dividerX = Math.floor(size * 0.5);
  const wallHalf = Math.max(1, Math.round(size * 0.045));

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x++) {
      // Rounded square SDF
      const dx = Math.max(0, Math.abs(x + 0.5 - size / 2) - (size / 2 - r));
      const dy = Math.max(0, Math.abs(y + 0.5 - size / 2) - (size / 2 - r));
      const dist = Math.hypot(dx, dy) - r;

      let cr = 0;
      let cg = 0;
      let cb = 0;
      let ca = 0;

      if (dist <= 0) {
        ca = 255;
        // Left side: calm deep slate; Right side: subtle crimson/amber tint; Center: bright cyan "blackwall" line
        if (Math.abs(x + 0.5 - dividerX) <= wallHalf && y >= size * 0.16 && y <= size * 0.84) {
          cr = 34;
          cg = 211;
          cb = 238; // cyan-400
        } else if (x < dividerX) {
          cr = 15;
          cg = 23;
          cb = 42; // slate-900
        } else {
          cr = 49;
          cg = 16;
          cb = 35; // dark rose/plum
        }

        // Small human/AI dot hints on each side
        const leftDot = Math.hypot(x + 0.5 - size * 0.27, y + 0.5 - size * 0.5);
        const rightDot = Math.hypot(x + 0.5 - size * 0.73, y + 0.5 - size * 0.5);
        if (leftDot <= size * 0.11) {
          cr = 56;
          cg = 189;
          cb = 248;
        } else if (rightDot <= size * 0.11) {
          cr = 251;
          cg = 113;
          cb = 133;
        }
      }

      const idx = rowStart + 1 + x * 4;
      raw[idx] = cr;
      raw[idx + 1] = cg;
      raw[idx + 2] = cb;
      raw[idx + 3] = ca;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = resolve(import.meta.dirname, '..', 'public', 'icons');
mkdirSync(outDir, { recursive: true });
for (const size of [16, 48, 128]) {
  writeFileSync(resolve(outDir, `icon${size}.png`), renderIcon(size));
}
console.log('[Blackwall] Generated icons 16, 48, 128 in public/icons/');
