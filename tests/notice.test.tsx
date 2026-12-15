import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { expect, it } from "vitest";
import { RulesNotice } from "../components/ui";

it("shows a dated banner once the investment head changes a rule, and nothing before", () => {
  const change = { version: 3, at: "2026-12-16T17:11:00Z", by: "Investment head", summary: "Maximum in one stock: 5% (was 10%).", emailSubject: "Change" };
  const html = renderToStaticMarkup(createElement(RulesNotice, { change }));
  expect(html).toContain("Rules updated 16 Dec, 22:41 IST by the investment head (version 3).");
  expect(html).toContain("Maximum in one stock: 5% (was 10%).");
  expect(renderToStaticMarkup(createElement(RulesNotice, { change: null }))).toBe("");
});
