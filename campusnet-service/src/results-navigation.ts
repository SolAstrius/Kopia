import { loadHtml, normalizeText } from "./html.js";
import { CampusNetPageChangedError } from "./errors.js";

export type ResultChoice = { id: string; label: string; selected: boolean };
export type ResultsPage = { html: string; url: string };

export function resultChoices(html: string, field: "study" | "semester"): ResultChoice[] {
  const $ = loadHtml(html);
  const select = $(`select[name="${field}"]`).first();
  const options = select
    .find("option")
    .toArray()
    .filter((o) => !$(o).is("[disabled]"));
  const hasSelected = options.some((o) => $(o).is("[selected]"));
  return options
    .map((o, index) => ({
      id: $(o).attr("value") ?? "",
      label: normalizeText($(o).text()),
      selected: $(o).is("[selected]") || (!hasSelected && index === 0),
    }))
    .filter((o) => Boolean(o.id && o.label));
}

/** Submit only the actual read-only results selector form; never evaluate upstream JS. */
export function resultsSelectionRequest(page: ResultsPage, field: "study" | "semester", id: string) {
  const $ = loadHtml(page.html);
  const select = $(`select[name="${field}"]`).first();
  const form = select.closest("form");
  if (!form.length || !resultChoices(page.html, field).some((o) => o.id === id)) {
    throw new CampusNetPageChangedError("results selection", "The requested selection is unavailable.");
  }
  const body = new URLSearchParams();
  form.find("input[name], select[name]").each((_, node) => {
    const input = $(node);
    if (input.is("[disabled]") || /^(?:submit|button|reset|file)$/iu.test(input.attr("type") ?? "")) return;
    if (/^(?:checkbox|radio)$/iu.test(input.attr("type") ?? "") && !input.is("[checked]")) return;
    const value = input.is("select")
      ? (input.find("option[selected]").first().attr("value") ?? input.find("option").first().attr("value"))
      : input.attr("value");
    body.append(input.attr("name")!, value ?? "");
  });
  body.set(field, id);
  const url = new URL(form.attr("action") || page.url, page.url);
  if (
    url.protocol !== "https:" ||
    url.hostname !== new URL(page.url).hostname ||
    !["STUDENT_RESULT", "COURSERESULTS", "EXAMRESULTS"].includes(body.get("PRGNAME") ?? "")
  ) {
    throw new CampusNetPageChangedError("results selection", "Unexpected results form.");
  }
  if ((form.attr("method") ?? "get").toLowerCase() === "get") {
    for (const [key, value] of body) url.searchParams.set(key, value);
    return { url: url.toString(), init: {} as RequestInit };
  }
  return {
    url: url.toString(),
    init: { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" } } as RequestInit,
  };
}
