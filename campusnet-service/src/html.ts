import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import type { AnyNode } from "domhandler";
import { CampusNetPageChangedError } from "./errors.js";

export function normalizeText(value: string): string {
  return value
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Decodes an HTML response, honouring a UTF-16 byte-order mark. CampusNet
 * serves its bare root page as UTF-16, which `Response.text()` would garble.
 */
export async function responseHtml(response: Response): Promise<string> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  return new TextDecoder(encoding).decode(bytes);
}

export function loadHtml(html: string): CheerioAPI {
  return cheerio.load(html);
}

function cellText($: CheerioAPI, cell: AnyNode): string {
  const labels = $(cell)
    .find("img[alt], img[title], [aria-label]")
    .toArray()
    .flatMap((element) => [$(element).attr("alt"), $(element).attr("title"), $(element).attr("aria-label")])
    .filter(
      (value): value is string =>
        Boolean(value) &&
        !/^(?:icon|image|open|close|details?|arrow|expand|collapse)$/i.test(normalizeText(value ?? "")),
    );
  return normalizeText([$(cell).text(), ...labels].join(" "));
}

export function directRows($: CheerioAPI, table: AnyNode): AnyNode[] {
  return [...$(table).children("tr").toArray(), ...$(table).children("thead, tbody, tfoot").children("tr").toArray()];
}

function directCells($: CheerioAPI, row: AnyNode): AnyNode[] {
  const cells = $(row).children("th, td").toArray();
  // CampusNet uses tables for page layout. An outer layout cell must not be
  // flattened into a second copy of the actual nested data table.
  return cells.some((cell) => $(cell).find("table").length > 0) ? [] : cells;
}

type ParsedRow = { hasHeader: boolean; cells: string[] };

function spanSize(value: string | undefined): number {
  const parsed = Number(value ?? "1");
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, 64) : 1;
}

function parsedTableRows($: CheerioAPI, table: AnyNode): ParsedRow[] {
  const carried = new Map<number, { value: string; remaining: number }>();
  return directRows($, table).map((row) => {
    const cells: string[] = [];
    const consumeCarried = () => {
      const span = carried.get(cells.length);
      if (!span) return false;
      cells.push(span.value);
      if (span.remaining <= 1) carried.delete(cells.length - 1);
      else span.remaining -= 1;
      return true;
    };

    const nodes = directCells($, row);
    for (const cell of nodes) {
      while (consumeCarried()) {
        // Fill row-spanned columns before placing this physical cell.
      }
      const value = cellText($, cell);
      const columnSpan = spanSize($(cell).attr("colspan"));
      const rowSpan = spanSize($(cell).attr("rowspan"));
      for (let offset = 0; offset < columnSpan; offset += 1) {
        const column = cells.length;
        cells.push(value);
        if (rowSpan > 1) carried.set(column, { value, remaining: rowSpan - 1 });
      }
    }
    const finalColumn = carried.size > 0 ? Math.max(...carried.keys()) : -1;
    while (cells.length <= finalColumn) {
      if (!consumeCarried()) cells.push("");
    }
    return { hasHeader: $(row).children("th").length > 0, cells };
  });
}

export function absoluteUrl(href: string, currentUrl: string): string {
  return new URL(href, currentUrl).toString();
}

export function findLink($: CheerioAPI, currentUrl: string, candidates: readonly string[]): string | null {
  const normalizedCandidates = candidates.map((candidate) => candidate.toLocaleLowerCase("en"));
  const links = $("a[href]").toArray();

  const linkLabels = (element: AnyNode): string[] =>
    [
      $(element).text(),
      $(element).attr("aria-label"),
      $(element).attr("title"),
      $(element).find("img[alt]").attr("alt"),
    ]
      .map((value) => normalizeText(value ?? "").toLocaleLowerCase("en"))
      .filter(Boolean);

  const score = (element: AnyNode): number => {
    return Math.max(
      -1,
      ...linkLabels(element).map((text) => {
        const index = normalizedCandidates.findIndex((candidate) => text === candidate);
        if (index >= 0) return 10_000 - index;
        const contains = normalizedCandidates.findIndex(
          (candidate) => text.includes(candidate) || candidate.includes(text),
        );
        return contains >= 0 && text.length > 2 ? 1_000 - contains : -1;
      }),
    );
  };

  const best = links
    .map((element) => ({ element, score: score(element) }))
    .filter((entry) => entry.score >= 0)
    .sort((left, right) => right.score - left.score)[0];

  const href = best ? $(best.element).attr("href") : undefined;
  return href ? absoluteUrl(href, currentUrl) : null;
}

export function requireLink($: CheerioAPI, currentUrl: string, candidates: readonly string[], feature: string): string {
  const url = findLink($, currentUrl, candidates);
  if (!url) {
    const visibleLinks = $("a[href]")
      .toArray()
      .map((element) =>
        normalizeText(
          [$(element).text(), $(element).attr("aria-label"), $(element).attr("title")].filter(Boolean).join(" "),
        ),
      )
      .filter(Boolean)
      .slice(0, 80)
      .join(", ");
    throw new CampusNetPageChangedError(feature, `Visible links: ${visibleLinks}`);
  }
  return url;
}

export function automaticRedirectUrl($: CheerioAPI, currentUrl: string): string | null {
  const refresh = $("meta[http-equiv]")
    .toArray()
    .find((element) => /^refresh$/i.test($(element).attr("http-equiv") ?? ""));
  const refreshContent = refresh ? ($(refresh).attr("content") ?? "") : "";
  const refreshTarget = refreshContent.match(/(?:^|;)\s*url\s*=\s*["']?([^"']+)/iu)?.[1]?.trim();
  if (refreshTarget) return absoluteUrl(refreshTarget, currentUrl);

  const bodyText = normalizeText($("body").text());
  if (!/you will be redirected|automatic(?:ally)? redirect/i.test(bodyText)) return null;
  const link = $("a[href]")
    .toArray()
    .find((element) => /redirect|start page/i.test(normalizeText($(element).text())));
  const href = link ? $(link).attr("href") : undefined;
  return href ? absoluteUrl(href, currentUrl) : null;
}

export function tableRows($: CheerioAPI): string[][] {
  return $("table")
    .toArray()
    .flatMap((table) => parsedTableRows($, table))
    .map((row) => row.cells)
    .filter((cells) => cells.some(Boolean));
}

export type HtmlTable = {
  headers: string[];
  rows: string[][];
};

export function htmlTables($: CheerioAPI): HtmlTable[] {
  return $("table")
    .toArray()
    .map((table) => {
      const parsedRows = parsedTableRows($, table).filter((row) => row.cells.some(Boolean));
      const headerIndex = parsedRows.findIndex((row) => row.hasHeader);
      if (headerIndex < 0) return { headers: [], rows: parsedRows.map((row) => row.cells) };
      return {
        headers: parsedRows[headerIndex]!.cells,
        rows: parsedRows
          .slice(headerIndex + 1)
          .filter((row) => !row.hasHeader)
          .map((row) => row.cells),
      };
    })
    .filter((table) => table.rows.length > 0);
}
