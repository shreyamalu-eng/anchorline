import { describe, expect, it } from "vitest";
import { llmCost } from "../lib/tools/gemini";
import { parseFilings } from "../lib/tools/sec";

const entry = (title: string) => `<entry><title>${title}</title>
<link rel="alternate" type="text/html" href="https://www.sec.gov/Archives/edgar/data/1/2/x-index.htm"/>
<summary type="html"> &lt;b&gt;Filed:&lt;/b&gt; 2026-12-14
&lt;br&gt;Item 1.01: Entry into a Material Definitive Agreement
&lt;br&gt;Item 9.01: Financial Statements and Exhibits
</summary><updated>2026-12-14T17:30:30-05:00</updated>
<id>urn:tag:sec.gov,2008:accession-number=0001132105-26-000001</id></entry>`;

describe("EDGAR feed", () => {
  it("reads company, items and UTC time", () =>
    expect(parseFilings(entry("8-K - SPORTSMAN&#39;S WAREHOUSE (DE) (0001132105) (Filer)"))).toEqual([{
      accession: "0001132105-26-000001", cik: 1132105, company: "SPORTSMAN'S WAREHOUSE (DE)",
      url: "https://www.sec.gov/Archives/edgar/data/1/2/x-index.htm", acceptedAt: "2026-12-14T22:30:30.000Z",
      items: [{ code: "1.01", title: "Entry into a Material Definitive Agreement" }, { code: "9.01", title: "Financial Statements and Exhibits" }],
    }]));
  it("ignores other forms and junk", () => {
    expect(parseFilings(entry("10-Q - X (0001132105) (Filer)"))).toEqual([]);
    expect(parseFilings("<html>blocked</html>")).toEqual([]);
  });
});

it("prices a model call per million tokens", () => expect(llmCost(10_000, 2_000, 0.3, 2.5)).toBeCloseTo(0.008));
