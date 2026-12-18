// Fastest bulk IBAN checksum validator.
//
// One pass over the raw input bytes. A 256-entry table classifies every
// byte: -3 = LF, -2 = space, -1 = anything that can never appear in a
// valid IBAN (punctuation, bytes of a multi-byte UTF-8 letter, ...),
// 0..9 = digit value, 10..35 = letter value (either case).
//
// The mod-97 check works on the rearranged string (chars 5..end, then
// chars 1..4). The first four chars always expand to exactly six decimal
// digits (letter letter digit digit), so while streaming left to right we
// accumulate the suffix (from char 5 on) and the prefix (chars 1..4)
// separately and combine at end of line:
//   total mod 97 = (suffix * 10^6 + prefix) mod 97
//                 = (suffix * 27 + prefix) mod 97.
// The suffix accumulator is reduced mod 97 only when it grows large, so
// most characters cost one multiply-add and a compare, no division.
//
// As soon as a line is known invalid (bad character, letter in the check
// digits, a 35th character, a non-letter among the first two) and its CC
// is settled, the rest of the line is skipped with Buffer.indexOf, a
// native memchr, instead of walking it byte by byte in JS.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const buf = readFileSync(inDir + '/' + name);
const n = buf.length;

// Byte classification / value table.
const VAL = new Int8Array(256).fill(-1);
VAL[10] = -3; // LF
VAL[32] = -2; // space
for (let c = 48; c <= 57; c++) VAL[c] = c - 48; // 0-9
for (let c = 65; c <= 90; c++) VAL[c] = c - 55; // A-Z -> 10..35
for (let c = 97; c <= 122; c++) VAL[c] = c - 87; // a-z -> 10..35
// Decimal multiplier when appending a character: digits shift by one
// decimal place, letters (values 10..35) by two.
const MULT = new Uint8Array(256);
for (let c = 0; c < 256; c++) MULT[c] = VAL[c] >= 10 ? 100 : 10;

// Output buffer, grown on demand (typical output is ~0.4x the input).
let out = Buffer.allocUnsafe(n > 65536 ? n : 65536);
let o = 0;

// Append "CC VALID\n" (9 bytes) or "CC INVALID\n" (11 bytes).
function emit(c0, c1, valid) {
  if (o + 11 > out.length) {
    const bigger = Buffer.allocUnsafe(out.length * 2);
    out.copy(bigger, 0, 0, o);
    out = bigger;
  }
  out[o] = c0;
  out[o + 1] = c1;
  out[o + 2] = 32; // space
  if (valid) {
    out[o + 3] = 86; // V
    out[o + 4] = 65; // A
    out[o + 5] = 76; // L
    out[o + 6] = 73; // I
    out[o + 7] = 68; // D
    out[o + 8] = 10; // LF
    o += 9;
  } else {
    out[o + 3] = 73; // I
    out[o + 4] = 78; // N
    out[o + 5] = 86; // V
    out[o + 6] = 65; // A
    out[o + 7] = 76; // L
    out[o + 8] = 73; // I
    out[o + 9] = 68; // D
    out[o + 10] = 10; // LF
    o += 11;
  }
}

let i = 0;
let len = 0; // non-space characters seen on this line (capped by early exit at 35)
let c0 = 88; // 'X'
let c1 = 88; // 'X'
let prefix = 0; // expanded value of chars 1..4 so far
let suffix = 0; // expanded value of chars 5.. so far, reduced lazily

while (i < n) {
  const b = buf[i++];
  const v = VAL[b];
  if (v >= 0) {
    if (len >= 4) {
      if (len === 34) {
        // 35th character: too long whatever follows.
        emit(c0, c1, false);
        const j = buf.indexOf(10, i);
        i = j < 0 ? n : j + 1;
        len = 0; c0 = 88; c1 = 88; prefix = 0; suffix = 0;
        continue;
      }
      suffix = suffix * MULT[b] + v;
      // Reduce rarely: suffix enters an update below 1e9, so it stays
      // below 1e11, far inside exact-integer range.
      if (suffix >= 1000000000) suffix %= 97;
      len++;
    } else if (len < 2) {
      if (v < 10) {
        // Digit among the first two characters: XX INVALID.
        emit(88, 88, false);
        const j = buf.indexOf(10, i);
        i = j < 0 ? n : j + 1;
        len = 0; c0 = 88; c1 = 88; prefix = 0; suffix = 0;
        continue;
      }
      if (len === 0) {
        c0 = b & 223; // ASCII letter to upper case
        prefix = v;
      } else {
        c1 = b & 223;
        prefix = prefix * 100 + v;
      }
      len++;
    } else {
      // Check digits (positions 3 and 4) must be digits.
      if (v >= 10) {
        emit(c0, c1, false);
        const j = buf.indexOf(10, i);
        i = j < 0 ? n : j + 1;
        len = 0; c0 = 88; c1 = 88; prefix = 0; suffix = 0;
        continue;
      }
      prefix = prefix * 10 + v;
      len++;
    }
  } else if (v === -2) {
    // Space: stripped, ignore.
    continue;
  } else if (v === -3) {
    // End of line.
    if (len < 2) {
      emit(88, 88, false);
    } else if (len >= 15 && (suffix * 27 + prefix) % 97 === 1) {
      emit(c0, c1, true);
    } else {
      emit(c0, c1, false);
    }
    len = 0; c0 = 88; c1 = 88; prefix = 0; suffix = 0;
  } else {
    // Character that can never appear in an IBAN.
    if (len < 2) emit(88, 88, false);
    else emit(c0, c1, false);
    const j = buf.indexOf(10, i);
    i = j < 0 ? n : j + 1;
    len = 0; c0 = 88; c1 = 88; prefix = 0; suffix = 0;
  }
}

const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';
writeFileSync(outDir + '/' + outName, out.subarray(0, o));
