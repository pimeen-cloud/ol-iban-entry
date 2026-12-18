# Fastest Bulk IBAN Checksum Validator

Entry for the make.fun bounty
[u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9).

`main.ts` (plain JavaScript, run by Node 22 as `node main.ts`) reads the
single file in `/input` (or `$MAKEFUN_INPUT_DIR`) and writes one answer
line per input line to the matching `.out` file in `/output` (or
`$MAKEFUN_OUTPUT_DIR`): `CC VALID`, `CC INVALID`, or `XX INVALID` when
the first two non-space characters are not both ASCII letters.

## How it works

- One pass over the raw input bytes — no string decoding, no regex, no
  BigInt. A 256-entry table classifies each byte (LF, space, invalid,
  digit value 0–9, letter value 10–35 in either case), so spaces are
  skipped and case is folded as bytes arrive. Bytes of a multi-byte
  UTF-8 letter are simply "invalid", which is all the rules need.
- The mod-97 check runs on the rearranged IBAN (characters 5..end, then
  1..4). The first four characters always expand to exactly six decimal
  digits, so the prefix and the suffix are accumulated separately while
  streaming and combined at end of line as
  `(suffix * 27 + prefix) % 97`, since `10^6 mod 97 = 27`.
- The suffix accumulator is reduced mod 97 only once it reaches 1e9
  (staying below 1e11, well inside exact-integer range), so most
  characters cost one multiply-add and a compare. A second table gives
  the decimal multiplier per byte (10 for digits, 100 for letters).
- As soon as a line is known invalid — a character that can never appear
  in an IBAN, a letter in the check digits, a 35th character, a
  non-letter among the first two — and its `CC` is settled, the rest of
  the line is skipped with `Buffer.indexOf` (native memchr) instead of
  being walked byte by byte.
- Answers are written into a single preallocated output buffer (grown on
  demand for empty-line-heavy inputs) and written out in one call.

Validity is exactly the brief's rule: 15–34 characters after removing
spaces and upper-casing, matching `^[A-Z]{2}\d{2}[A-Z0-9]+$`, rearranged
value ≡ 1 (mod 97). No country list or country lengths are checked, and
check digits 00/01/99 pass when the checksum does.

## Verification

- All three public examples (brief, edges, ~95k-line practice) match the
  reference outputs byte for byte.
- Compared against a straightforward reference implementation (string
  operations + BigInt mod 97) on 109,344 generated lines: valid IBANs of
  every length 15–34, forced check digits 00/01/02/97/98/99, `XX`-prefixed
  valid lines, single-character mutations and swaps, checksum-passing
  strings of length 13/14/35/36/50/70, letters in check digits,
  punctuation and non-ASCII letters inside, empty/space-only/junk lines,
  random alphanumeric strings, and boundary bytes around `A-Z`/`a-z`.
  All answers matched.
- Benchmarked on ~100k-line mixes (mostly valid, XX-heavy, letter-heavy,
  long lines, mixed): whole-process runs stay well under the 1.9 s cap
  even on a heavily loaded shared machine; the in-process loop processes
  the 95k-line practice input in roughly 0.12 s there.

## License

MIT, see `LICENSE`.
