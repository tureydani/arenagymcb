import { describe, it, expect } from 'vitest';
import { construirCsv } from '@/lib/csv';

describe('construirCsv', () => {
  it('starts with a UTF-8 BOM', () => {
    expect(construirCsv([['a']], ['col']).charCodeAt(0)).toBe(0xFEFF);
  });
  it('separates fields with ; and rows with CRLF', () => {
    const csv = construirCsv([['1', '2']], ['a', 'b']);
    expect(csv).toContain('a;b\r\n1;2');
  });
  it('starts with a sep=; hint so spreadsheet apps do not guess the delimiter from locale', () => {
    const csv = construirCsv([['1']], ['a']);
    expect(csv).toContain('sep=;\r\na\r\n1');
  });
  it('escapes a field containing a semicolon, a quote, and a newline', () => {
    const csv = construirCsv([['Motivo: "urgente"; revisar\nmañana']], ['obs']);
    expect(csv).toContain('"Motivo: ""urgente""; revisar\nmañana"');
  });
  it('renders null/undefined as an empty field', () => {
    expect(construirCsv([[null, undefined]], ['a', 'b'])).toContain('a;b\r\n;');
  });
});
