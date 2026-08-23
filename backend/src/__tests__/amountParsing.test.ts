import { describe, it, expect } from 'vitest';
import { normalizeAmountString, normalizeAmount } from '../services/parsers/bankStatements/amountParsing';

/**
 * Tests for normalizeAmountString.
 *
 * Cases are organised by the three-step algorithm documented in the source
 * file's docstring:
 *   1. Space stripping
 *   2. Multi-separator reduction (all but the last occurrence of the dominant
 *      separator are thousands grouping — strip them)
 *   3. Last-separator disambiguation by trailing digit count
 *
 * Previously the multi-separator step stripped ALL dots when more than one
 * was present, destroying the decimal point on values like "1.000.00" (OCR
 * output for N$1,000.00 on Bank Windhoek statements).  The three Bug A cases
 * below are the concrete values that were corrupted in verification id=66.
 */
describe('normalizeAmountString', () => {
  // -------------------------------------------------------------------------
  // Bug A regression cases — OCR-emitted multi-dot amounts from verification 66
  // -------------------------------------------------------------------------
  describe('Bug A regression: multi-dot amounts (e.g. "1.000.00")', () => {
    it('"1.000.00" → "1000.00" (N$1,000.00)', () => {
      expect(normalizeAmountString('1.000.00')).toBe('1000.00');
      expect(parseFloat(normalizeAmountString('1.000.00'))).toBeCloseTo(1000.0, 2);
    });

    it('"1.810.47" → "1810.47" (N$1,810.47)', () => {
      expect(normalizeAmountString('1.810.47')).toBe('1810.47');
      expect(parseFloat(normalizeAmountString('1.810.47'))).toBeCloseTo(1810.47, 2);
    });

    it('"2.303.34" → "2303.34" (N$2,303.34)', () => {
      expect(normalizeAmountString('2.303.34')).toBe('2303.34');
      expect(parseFloat(normalizeAmountString('2.303.34'))).toBeCloseTo(2303.34, 2);
    });
  });

  // -------------------------------------------------------------------------
  // Docstring-verified cases — must remain correct after the change
  // -------------------------------------------------------------------------
  describe('docstring-verified Bank Windhoek cases', () => {
    it('"15,64" → "15.64" (European-style decimal)', () => {
      expect(normalizeAmountString('15,64')).toBe('15.64');
    });

    it('"1 380,26" → "1380.26" (space-thousands + European decimal)', () => {
      expect(normalizeAmountString('1 380,26')).toBe('1380.26');
    });

    it('"1,462.56" → "1462.56" (US-style)', () => {
      expect(normalizeAmountString('1,462.56')).toBe('1462.56');
    });

    it('"13618,66" → "13618.66" (European decimal, no grouping separator)', () => {
      expect(normalizeAmountString('13618,66')).toBe('13618.66');
    });

    it('"1,234" → "1234" (thousands grouping, no decimal)', () => {
      expect(normalizeAmountString('1,234')).toBe('1234');
    });

    it('"150.00" → "150.00" (plain US decimal, unchanged)', () => {
      expect(normalizeAmountString('150.00')).toBe('150.00');
    });
  });

  // -------------------------------------------------------------------------
  // Multi-separator cases — both comma and dot appear, or many of each
  // -------------------------------------------------------------------------
  describe('multi-separator cases', () => {
    it('"1,234,567.89" (multi-comma + dot) → 1234567.89', () => {
      expect(parseFloat(normalizeAmountString('1,234,567.89'))).toBeCloseTo(1234567.89, 2);
    });

    it('"1.234.567,89" (multi-dot European) → 1234567.89', () => {
      expect(parseFloat(normalizeAmountString('1.234.567,89'))).toBeCloseTo(1234567.89, 2);
    });

    it('"1.234.567" (multi-dot, no decimal) → 1234567', () => {
      expect(parseFloat(normalizeAmountString('1.234.567'))).toBeCloseTo(1234567, 0);
    });

    it('"1 234 567.89" (space-thousands) → 1234567.89', () => {
      expect(parseFloat(normalizeAmountString('1 234 567.89'))).toBeCloseTo(1234567.89, 2);
    });

    it('"1.234" (single dot, 3 trailing digits) → 1234 (thousands grouping)', () => {
      expect(normalizeAmountString('1.234')).toBe('1234');
    });
  });

  // -------------------------------------------------------------------------
  // Edge cases
  // -------------------------------------------------------------------------
  describe('edge cases', () => {
    it('empty string → empty string', () => {
      expect(normalizeAmountString('')).toBe('');
    });

    it('no separators → unchanged', () => {
      expect(normalizeAmountString('12345')).toBe('12345');
    });

    it('single dot with 2 trailing digits → decimal', () => {
      expect(normalizeAmountString('200.50')).toBe('200.50');
    });

    it('single dot with 0 trailing digits → decimal (avoid dropping digits)', () => {
      expect(normalizeAmountString('200.')).toBe('200.');
    });

    it('spaces only → empty string', () => {
      expect(normalizeAmountString('   ')).toBe('');
    });
  });

  // -------------------------------------------------------------------------
  // Bug 82 regression: space-separator cases ("14 083 91", "5 800 00")
  // -------------------------------------------------------------------------
  describe('Bug 82 regression: space-separator with lost decimal comma', () => {
    it('"14 083 91" → "14083.91" (N$14,083.91 — lost decimal comma)', () => {
      expect(normalizeAmountString('14 083 91')).toBe('14083.91');
      expect(parseFloat(normalizeAmountString('14 083 91'))).toBeCloseTo(14083.91, 2);
    });

    it('"5 800 00" → "5800.00" (N$5,800.00 — lost decimal comma)', () => {
      expect(normalizeAmountString('5 800 00')).toBe('5800.00');
      expect(parseFloat(normalizeAmountString('5 800 00'))).toBeCloseTo(5800.0, 2);
    });

    it('"14 083,91" → "14083.91" (well-formed Bank Windhoek European format — unchanged)', () => {
      expect(normalizeAmountString('14 083,91')).toBe('14083.91');
    });

    it('"580 000" → "580000" (unambiguous whole number — spaces stripped, treated as thousands)', () => {
      expect(normalizeAmountString('580 000')).toBe('580000');
    });
  });

  // -------------------------------------------------------------------------
  // normalizeAmount ambiguity flags
  // -------------------------------------------------------------------------
  describe('normalizeAmount: ambiguous flag', () => {
    it('"14 083 91" is NOT ambiguous — trailing-two-digit rule is certain', () => {
      expect(normalizeAmount('14 083 91').ambiguous).toBe(false);
    });

    it('"1.000.00" is NOT ambiguous — trailing-two-digit rule applies', () => {
      expect(normalizeAmount('1.000.00').ambiguous).toBe(false);
    });

    it('"1.234" is ambiguous — single dot before 3 digits (could be European decimal)', () => {
      expect(normalizeAmount('1.234').ambiguous).toBe(true);
      expect(normalizeAmount('1.234').normalised).toBe('1234');
    });

    it('"580 000" is ambiguous — space-separated with non-2-digit last group', () => {
      expect(normalizeAmount('580 000').ambiguous).toBe(true);
      expect(normalizeAmount('580 000').normalised).toBe('580000');
    });

    it('"1 380,26" is NOT ambiguous — trailing-two-digit rule applies', () => {
      expect(normalizeAmount('1 380,26').ambiguous).toBe(false);
    });

    it('"1,234" is NOT ambiguous — comma before 3 digits is clearly thousands', () => {
      expect(normalizeAmount('1,234').ambiguous).toBe(false);
    });

    it('"150.00" is NOT ambiguous', () => {
      expect(normalizeAmount('150.00').ambiguous).toBe(false);
    });
  });
});
