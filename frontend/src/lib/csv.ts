// A CSV file from rows of strings (RFC 4180), safe to open in a spreadsheet.
//
// Every field is quoted, so a comma, a quote or a line break inside a value
// can never shift the columns. A field that starts with = + - @ or a tab or
// carriage return gets a leading apostrophe: Excel, Numbers and Sheets read
// such a cell as a formula, and the values here (names) come from a public
// form, so "=HYPERLINK(...)" typed as a first name must stay text.

const FORMULA_START = /^[=+\-@\t\r]/;

function field(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** The header row, then one line per row, with CRLF line ends as RFC 4180 has them. */
export function toCsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  return [header, ...rows].map((r) => r.map(field).join(",")).join("\r\n") + "\r\n";
}
