import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";

describe("toCsv", () => {
  it("quotes every field and ends lines with CRLF", () => {
    expect(toCsv(["a", "b"], [["1", "2"]])).toBe('"a","b"\r\n"1","2"\r\n');
  });

  it("keeps commas, quotes and line breaks inside their field", () => {
    expect(toCsv(["v"], [['say "hi", then\nleave']])).toBe('"v"\r\n"say ""hi"", then\nleave"\r\n');
  });

  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"])("turns %j into text, not a formula", (value) => {
    expect(toCsv(["v"], [[value]])).toBe(`"v"\r\n"'${value}"\r\n`);
  });

  it("leaves ordinary values alone", () => {
    expect(toCsv(["v"], [["Ada"], ["ada@imperial.ac.uk"], ["O'Brien"]])).toBe('"v"\r\n"Ada"\r\n"ada@imperial.ac.uk"\r\n"O\'Brien"\r\n');
  });
});
