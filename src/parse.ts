import { load } from "cheerio";
import type { Item } from "./model.ts";
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
export const date = (s: string) => {
  const m = s.match(/(\d\d)\.(\d\d)\.(\d{4}|\d\d)/);
  return m ? `${m[3].length === 2 ? "20" : ""}${m[3]}-${m[2]}-${m[1]}` : "";
};
const price = (s: string) =>
  Number(
    s
      .replace(/\s/g, "")
      .replace(",", ".")
      .match(/\d+(?:\.\d+)?/)?.[0] || 0,
  );
export function parse(html: string, source: string, url: string) {
  const $ = load(html),
    rows: Item[] = [];
  const selectors: Record<string, string> = {
    РосТендер: "article.tender-row",
    "B2B-Center": ".panel-procedure",
    ЕИС: ".search-registry-entry-block",
    "Портал поставщиков": 'a[href*="/auction/"]',
    "Сбербанк-АСТ": "tr",
  };
  $(selectors[source]).each((_, el) => {
    const r = $(el),
      text = (q: string) => clean(r.find(q).first().text()),
      link = (q: string) => r.find(q).first().attr("href") || "";
    let id = "",
      title = "",
      law = "",
      region = "",
      end = "",
      start = "",
      href = "",
      amount = "";
    if (source === "РосТендер") {
      id = r.attr("id") || "";
      title = text(".description");
      href = link(".description");
      region = text("a.tender__region-link");
      end = text(".tender__date-end");
      start = text(".tender__date-start");
      amount = text(".starting-price__price");
      law = r.find(".b-44").length
        ? "44-ФЗ"
        : r.find(".b-223").length
          ? "223-ФЗ"
          : "";
    } else if (source === "B2B-Center") {
      id = text(".panel-procedure__number-link").replace(/\D/g, "");
      href = link(".panel-procedure__number-link");
      title = text(".panel-procedure__dscr-main");
      start = text(".cds-text-content-secondary");
      end = r.text().match(/до\s*\d\d\.\d\d\.\d{4}/)?.[0] || "";
      region = r.find(".cds-font-weight-bold.cds-mr-xs").last().text();
      amount = r.text().match(/[\d ]+[.,]?\d*\s*₽/)?.[0] || "";
    } else if (source === "ЕИС") {
      id = text(".registry-entry__header-mid__number").replace(/\D/g, "");
      title = text(".registry-entry__body-value");
      href = link(".registry-entry__header-mid__number a");
      amount = text(".price-block__value");
      start = text(".data-block__value");
      end = r.find(".data-block__value").last().text();
      law =
        text(".registry-entry__header-top__title").match(/(223|44)-ФЗ/)?.[0] ||
        "";
      region = text(".registry-entry__region");
    } else if (source === "Портал поставщиков") {
      href = r.attr("href") || "";
      id = href.match(/auction\/(\d+)/)?.[1] || "";
      title = clean(r.text());
      const t = clean(r.parent().parent().text());
      amount = t.match(/[\d ]+[.,]?\d*\s*₽/)?.[0] || "";
      end = t.match(/до\s*\d\d\.\d\d\.\d{4}/)?.[0] || "";
    } else {
      const cells = r
        .children("td")
        .map((i, e) => clean($(e).text()))
        .get();
      if (cells.length < 3 || r.find("table").length) return;
      id = cells.join(" ").match(/\b\d{11,20}\b/)?.[0] || "";
      title = cells.sort((a, b) => b.length - a.length)[0];
      href = link('a[href*="purchase" i]');
      amount = cells.find((s) => /₽|руб/i.test(s) && s.length < 42) || "";
      const dates = r.text().match(/\d\d\.\d\d\.\d{4}/g) || [];
      start = dates[0] || "";
      end = dates[1] || "";
    }
    if (
      !id ||
      title.length < 5 ||
      !href ||
      !/^https?:/.test(new URL(href, url).protocol)
    )
      return;
    rows.push({
      id,
      source,
      title,
      region: clean(region),
      law,
      price: price(amount),
      date: date(start),
      end: date(end),
      url: new URL(href, url).href.split("#")[0],
    });
  });
  return rows;
}
