// Round-trip tests for qr.js. The decoder below is written separately from the encoder
// (its own function-pattern map, alignment table and block table, and a log/antilog
// Reed-Solomon check) so a mistake in one is unlikely to be repeated in the other.
// A real phone camera is still the final check.
const test = require('node:test');
const assert = require('node:assert/strict');
const QR = require('../qr.js');

const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };
// Level L: [total data codewords, blocks, ecc codewords per block]
const L_TABLE = { 1: [19, 1, 7], 2: [34, 1, 10], 3: [55, 1, 15], 4: [80, 1, 20], 5: [108, 1, 26], 6: [136, 2, 18], 7: [156, 2, 20], 8: [194, 2, 24], 9: [232, 2, 30], 10: [274, 4, 18] };

const EXP = new Array(512);
const LOG = new Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11D;
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

function polyEval(codeword, alphaPower) {
  let acc = 0;
  const x = EXP[alphaPower];
  for (const coefficient of codeword) acc = gfMul(acc, x) ^ coefficient;
  return acc;
}

function decode(modules) {
  const size = modules.length;
  const version = (size - 17) / 4;
  assert.ok(Number.isInteger(version) && version >= 1 && version <= 10, `bad size ${size}`);
  const at = (x, y) => (modules[y][x] ? 1 : 0);

  // Format information, both copies.
  const copy1 = [];
  for (let i = 0; i <= 5; i++) copy1.push(at(8, i));
  copy1.push(at(8, 7), at(8, 8), at(7, 8));
  for (let i = 9; i < 15; i++) copy1.push(at(14 - i, 8));
  const copy2 = [];
  for (let i = 0; i < 8; i++) copy2.push(at(size - 1 - i, 8));
  for (let i = 8; i < 15; i++) copy2.push(at(8, size - 15 + i));
  assert.deepEqual(copy2, copy1, 'the two format copies must match');
  const format = copy1.reduce((acc, bit, i) => acc | (bit << i), 0) ^ 0x5412;
  let remainder = format;
  for (let i = 14; i >= 10; i--) if ((remainder >>> i) & 1) remainder ^= 0x537 << (i - 10);
  assert.equal(remainder, 0, 'format bits must be a valid BCH codeword');
  assert.equal(format >>> 13, 0b01, 'error correction level must be L');
  const mask = (format >>> 10) & 7;

  // Function pattern map, built independently.
  const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));
  const mark = (x0, y0, x1, y1) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (x >= 0 && y >= 0 && x < size && y < size) isFunction[y][x] = true;
  };
  mark(0, 0, 8, 8);
  mark(size - 8, 0, size - 1, 8);
  mark(0, size - 8, 8, size - 1);
  for (let i = 0; i < size; i++) { isFunction[6][i] = true; isFunction[i][6] = true; }
  const positions = ALIGN[version];
  positions.forEach((px, i) => positions.forEach((py, j) => {
    const corner = (i === 0 && j === 0) || (i === 0 && j === positions.length - 1) || (i === positions.length - 1 && j === 0);
    if (!corner) mark(px - 2, py - 2, px + 2, py + 2);
  }));
  if (version >= 7) {
    mark(size - 11, 0, size - 9, 5);
    mark(0, size - 11, 5, size - 9);
  }

  const maskBit = (x, y) => {
    const conditions = [
      (x + y) % 2 === 0, y % 2 === 0, x % 3 === 0, (x + y) % 3 === 0,
      (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
      (x * y) % 2 + (x * y) % 3 === 0,
      ((x * y) % 2 + (x * y) % 3) % 2 === 0,
      (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
    ];
    return conditions[mask] ? 1 : 0;
  };

  // Read the data bits in the zigzag order.
  const bits = [];
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const y = upward ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (!isFunction[y][x]) bits.push(at(x, y) ^ maskBit(x, y));
      }
    }
    upward = !upward;
  }
  const codewords = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) codewords.push(parseInt(bits.slice(i, i + 8).join(''), 2));

  // De-interleave into blocks.
  const [dataTotal, blocks, eccLen] = L_TABLE[version];
  const shortData = Math.floor(dataTotal / blocks);
  const longBlocks = dataTotal % blocks;
  const dataLens = Array.from({ length: blocks }, (_, b) => shortData + (b >= blocks - longBlocks ? 1 : 0));
  const blockData = dataLens.map(() => []);
  const blockEcc = dataLens.map(() => []);
  let cursor = 0;
  for (let i = 0; i < Math.max(...dataLens); i++) {
    dataLens.forEach((length, b) => { if (i < length) blockData[b].push(codewords[cursor++]); });
  }
  for (let i = 0; i < eccLen; i++) blocks && dataLens.forEach((_, b) => blockEcc[b].push(codewords[cursor++]));
  assert.equal(cursor <= codewords.length, true);

  // Every block must have zero Reed-Solomon syndromes.
  dataLens.forEach((_, b) => {
    const word = blockData[b].concat(blockEcc[b]);
    for (let power = 0; power < eccLen; power++) assert.equal(polyEval(word, power), 0, `syndrome ${power} of block ${b}`);
  });

  // Parse the byte-mode payload.
  const stream = blockData.flat().map(byte => byte.toString(2).padStart(8, '0')).join('');
  assert.equal(stream.slice(0, 4), '0100', 'byte mode');
  const countBits = version <= 9 ? 8 : 16;
  const length = parseInt(stream.slice(4, 4 + countBits), 2);
  const payload = [];
  for (let i = 0; i < length; i++) payload.push(parseInt(stream.slice(4 + countBits + i * 8, 12 + countBits + i * 8), 2));
  return Buffer.from(payload).toString('utf8');
}

test('format bits match the published table for level L', () => {
  assert.equal(QR.formatBits(0), 0b111011111000100);
  assert.equal(QR.formatBits(1), 0b111001011110011);
  assert.equal(QR.formatBits(2), 0b111110110101010);
  assert.equal(QR.formatBits(3), 0b111100010011101);
});

test('data capacity matches the published level L table', () => {
  const expected = [0, 19, 34, 55, 80, 108, 136, 156, 194, 232, 274];
  for (let version = 1; version <= 10; version++) assert.equal(QR.dataCodewords(version), expected[version]);
});

test('short text decodes back to itself', () => {
  assert.equal(decode(QR.encode('HELLO')), 'HELLO');
});

test('an invite link decodes back to itself', () => {
  const link = 'https://pujitha-pitta.github.io/fridge-day-planner/#join=abcdefghijklmnopqrstuvwxyz';
  assert.equal(decode(QR.encode(link)), link);
});

test('every version from 1 to 10 round-trips, including multi-block versions', () => {
  for (const length of [10, 30, 50, 70, 100, 130, 150, 180, 220, 270]) {
    const text = Array.from({ length }, (_, i) => String.fromCharCode(97 + ((i * 7) % 26))).join('');
    assert.equal(decode(QR.encode(text)), text, `length ${length}`);
  }
});

test('non-ASCII text is encoded as UTF-8', () => {
  assert.equal(decode(QR.encode('Pitta’s Family ✓')), 'Pitta’s Family ✓');
});

test('text that is too long is rejected', () => {
  assert.throws(() => QR.encode('x'.repeat(272)), RangeError);
});

test('the SVG output is a single path made from numbers only', () => {
  const svg = QR.toSvg(QR.encode('hi'));
  assert.match(svg, /^<svg [^<>]*><rect [^<>]*\/><path d="[Mhvz0-9 -]+" fill="#000"\/><\/svg>$/);
});
