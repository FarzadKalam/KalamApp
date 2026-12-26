// Compact local QR Code generator (Byte mode, ECC Level L, Versions 1..10).
// Zero external dependencies; safe for offline/CSP-restricted environments.

export type QrMatrixData = {
  size: number;
  version: number;
  modules: boolean[][];
};

// Version 1..10 ECC Level L parameters: [totalDataCodewords, ecCodewordsPerBlock, numBlocks]
const VERSION_SPEC_L: Array<[number, number, number]> = [
  [0, 0, 0], // unused index 0
  [19, 7, 1],
  [34, 10, 1],
  [55, 15, 1],
  [80, 20, 1],
  [108, 26, 1],
  [136, 18, 2],
  [156, 20, 2],
  [194, 24, 2],
  [232, 30, 2],
  [274, 18, 4],
];

const ALIGNMENT_POSITIONS: number[][] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

const gfMul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]);

const buildGeneratorPoly = (degree: number): number[] => {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
};

const computeReedSolomon = (data: number[], ecLen: number): number[] => {
  const gen = buildGeneratorPoly(ecLen);
  const msg = new Array<number>(data.length + ecLen).fill(0);
  for (let i = 0; i < data.length; i += 1) msg[i] = data[i];
  for (let i = 0; i < data.length; i += 1) {
    const coef = msg[i];
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j += 1) {
        msg[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return msg.slice(data.length);
};

const encodeUtf8Bytes = (text: string): number[] => {
  if (typeof TextEncoder !== 'undefined') {
    return Array.from(new TextEncoder().encode(text));
  }
  const encoded = unescape(encodeURIComponent(text));
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i += 1) bytes.push(encoded.charCodeAt(i));
  return bytes;
};

const pushBits = (bits: number[], value: number, count: number) => {
  for (let i = count - 1; i >= 0; i -= 1) {
    bits.push((value >>> i) & 1);
  }
};

const chooseVersion = (byteLen: number): number => {
  for (let v = 1; v <= 10; v += 1) {
    const countBits = v <= 9 ? 8 : 16;
    const capacityBits = VERSION_SPEC_L[v][0] * 8;
    if (4 + countBits + byteLen * 8 <= capacityBits) return v;
  }
  throw new Error('QR payload is too long (max 271 UTF-8 bytes)');
};

const buildCodewords = (bytes: number[], version: number): number[] => {
  const [totalData, ecPerBlock, numBlocks] = VERSION_SPEC_L[version];
  const bits: number[] = [];
  // Byte mode indicator = 0100
  pushBits(bits, 0b0100, 4);
  pushBits(bits, bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(bits, b, 8);

  const maxBits = totalData * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  pushBits(bits, 0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j += 1) val = (val << 1) | bits[i + j];
    data.push(val);
  }
  const padBytes = [0xec, 0x11];
  for (let i = 0; data.length < totalData; i += 1) data.push(padBytes[i % 2]);

  const blockSize = Math.floor(totalData / numBlocks);
  const extra = totalData % numBlocks;
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (let b = 0; b < numBlocks; b += 1) {
    const len = blockSize + (b >= numBlocks - extra ? 1 : 0);
    const slice = data.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(slice);
    ecBlocks.push(computeReedSolomon(slice, ecPerBlock));
  }

  const out: number[] = [];
  const maxDataLen = blockSize + (extra > 0 ? 1 : 0);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (let b = 0; b < numBlocks; b += 1) {
      if (i < dataBlocks[b].length) out.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i += 1) {
    for (let b = 0; b < numBlocks; b += 1) {
      out.push(ecBlocks[b][i]);
    }
  }
  return out;
};

const bchFormatBits = (mask: number): number => {
  // ECC Level L = 01
  const data = (0b01 << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
};

const bchVersionBits = (version: number): number => {
  let rem = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
};

const setFinderPattern = (
  modules: boolean[][],
  isFunc: boolean[][],
  row: number,
  col: number,
) => {
  const size = modules.length;
  for (let dy = -1; dy <= 7; dy += 1) {
    for (let dx = -1; dx <= 7; dx += 1) {
      const r = row + dy;
      const c = col + dx;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const inOuter = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
      const dark = inOuter && (
        dy === 0 || dy === 6 || dx === 0 || dx === 6 ||
        (dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4)
      );
      modules[r][c] = dark;
      isFunc[r][c] = true;
    }
  }
};

const setAlignmentPattern = (
  modules: boolean[][],
  isFunc: boolean[][],
  cr: number,
  cc: number,
) => {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const dark = Math.max(Math.abs(dy), Math.abs(dx)) !== 1;
      modules[cr + dy][cc + dx] = dark;
      isFunc[cr + dy][cc + dx] = true;
    }
  }
};

const writeFormatBits = (modules: boolean[][], isFunc: boolean[][], mask: number) => {
  const size = modules.length;
  const bits = bchFormatBits(mask);
  const bit = (idx: number) => Boolean((bits >>> idx) & 1);
  // First copy
  for (let i = 0; i <= 5; i += 1) { modules[8][i] = bit(14 - i); isFunc[8][i] = true; }
  modules[8][7] = bit(8); isFunc[8][7] = true;
  modules[8][8] = bit(7); isFunc[8][8] = true;
  modules[7][8] = bit(6); isFunc[7][8] = true;
  for (let i = 0; i <= 5; i += 1) { modules[5 - i][8] = bit(5 - i); isFunc[5 - i][8] = true; }
  // Second copy
  for (let i = 0; i <= 6; i += 1) { modules[size - 1 - i][8] = bit(14 - i); isFunc[size - 1 - i][8] = true; }
  for (let i = 0; i <= 7; i += 1) { modules[8][size - 8 + i] = bit(7 - i); isFunc[8][size - 8 + i] = true; }
  // Dark module
  modules[size - 8][8] = true; isFunc[size - 8][8] = true;
};

const writeVersionBits = (modules: boolean[][], isFunc: boolean[][], version: number) => {
  if (version < 7) return;
  const size = modules.length;
  const bits = bchVersionBits(version);
  for (let i = 0; i < 18; i += 1) {
    const dark = Boolean((bits >>> i) & 1);
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    modules[a][b] = dark; isFunc[a][b] = true;
    modules[b][a] = dark; isFunc[b][a] = true;
  }
};

const maskBit = (mask: number, r: number, c: number): boolean => {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
};

const scorePenalty = (modules: boolean[][]): number => {
  const n = modules.length;
  let penalty = 0;
  for (let r = 0; r < n; r += 1) {
    let runLen = 1;
    for (let c = 1; c < n; c += 1) {
      if (modules[r][c] === modules[r][c - 1]) {
        runLen += 1;
        if (runLen === 5) penalty += 3;
        else if (runLen > 5) penalty += 1;
      } else {
        runLen = 1;
      }
    }
  }
  for (let c = 0; c < n; c += 1) {
    let runLen = 1;
    for (let r = 1; r < n; r += 1) {
      if (modules[r][c] === modules[r - 1][c]) {
        runLen += 1;
        if (runLen === 5) penalty += 3;
        else if (runLen > 5) penalty += 1;
      } else {
        runLen = 1;
      }
    }
  }
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) penalty += 3;
    }
  }
  let darkCount = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) if (modules[r][c]) darkCount += 1;
  }
  penalty += Math.floor(Math.abs(darkCount * 20 - n * n * 10) / (n * n)) * 10;
  return penalty;
};

export const buildQrSvgData = (text: string): QrMatrixData => {
  const value = String(text || '').trim();
  const bytes = encodeUtf8Bytes(value);
  const version = chooseVersion(bytes.length);
  const size = 17 + version * 4;
  const codewords = buildCodewords(bytes, version);

  const baseModules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const isFunc = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));

  setFinderPattern(baseModules, isFunc, 0, 0);
  setFinderPattern(baseModules, isFunc, 0, size - 7);
  setFinderPattern(baseModules, isFunc, size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    baseModules[6][i] = i % 2 === 0; isFunc[6][i] = true;
    baseModules[i][6] = i % 2 === 0; isFunc[i][6] = true;
  }

  const align = ALIGNMENT_POSITIONS[version];
  for (const r of align) {
    for (const c of align) {
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
      setAlignmentPattern(baseModules, isFunc, r, c);
    }
  }

  writeFormatBits(baseModules, isFunc, 0);
  writeVersionBits(baseModules, isFunc, version);

  // Place data bits in zig-zag order.
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j += 1) {
        const c = right - j;
        if (isFunc[r][c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = Boolean((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1);
          bitIdx += 1;
        }
        baseModules[r][c] = dark;
      }
    }
    upward = !upward;
  }

  // Pick lowest-penalty mask.
  let bestPenalty = Infinity;
  let bestModules = baseModules;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = baseModules.map((row, r) => row.map((val, c) => (isFunc[r][c] ? val : (val !== maskBit(mask, r, c)))));
    writeFormatBits(candidate, isFunc, mask);
    const penalty = scorePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestModules = candidate;
    }
  }

  return { size, version, modules: bestModules };
};

export const buildQrSvgPath = (matrix: QrMatrixData): string => {
  const parts: string[] = [];
  for (let r = 0; r < matrix.size; r += 1) {
    for (let c = 0; c < matrix.size; c += 1) {
      if (matrix.modules[r][c]) {
        parts.push(`M${c},${r}h1v1h-1z`);
      }
    }
  }
  return parts.join('');
};
