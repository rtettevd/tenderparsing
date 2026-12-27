import { load } from "cheerio";
import type { Item } from "./model.ts";
import { inferRegion, regionNameFromCode } from "./regions.ts";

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

const STATUS_RE =
  /(подача заявок|при[её]м заявок|работа комиссии|рассмотрение заявок|определение поставщика завершено|определение поставщика отменено|закупка завершена|закупка отменена|торги завершены|заверш[её]н[аоы]?|проведен[аоы]?|отмен[её]н[аоы]?|не состоял(?:ся|ась|ось)|архив|черновик)/i;

const REGION_RE =
  /(област[ьи]|край|республик[аи]|автономн|москва|санкт-петербург|севастополь)/i;

function safeUrl(href: string, base: string): string | null {
  if (!href || /^(javascript:|#)/i.test(href.trim())) return null;
  try {
    const parsed = new URL(href, base);
    if (!/^https?:$/.test(parsed.protocol)) return null;
    return parsed.href.split("#")[0];
  } catch {
    return null;
  }
}

export function parse(html: string, source: string, url: string): Item[] {
  const $ = load(html);
  const rows: Item[] = [];

  const selectors: Record<string, string> = {
    РосТендер: "article.tender-row",
    "B2B-Center": ".panel-procedure",
    ЕИС: ".search-registry-entry-block",
    "Портал поставщиков": 'a[href*="/auction/"]',
    "Сбербанк-АСТ": "tr",
  };

  if (source === "Сбербанк-АСТ") {
    const cards = $(
      ".purch-reestr-tbl-div, .element-in-one-string, div[class*='purch-reestr-tbl-div']",
    );
    cards.each((_, el) => {
      const r = $(el);
      const text = (q: string) => clean(r.find(q).first().text());
      const link = (q: string) => r.find(q).first().attr("href") || "";
      const fullText = clean(r.text());
      if (fullText.length < 20) return;

      const href =
        link(".es-el-name a") ||
        link(
          'a[href*="purchase" i], a[href*="auction" i], a[href*="trade" i], a[href*="card" i], a[href*="notice" i]',
        ) ||
        link('a[href]:not([href^="#"]):not([href^="javascript:"])');

      const codeText =
        text(".es-el-code-term, .es-el-code, .es-el-number") || fullText;
      const id =
        codeText.match(/\bSBR\d{2,4}-\d{5,15}\b/i)?.[0] ||
        codeText.match(/\b\d{11,20}\b/)?.[0] ||
        href.match(
          /(?:purchaseView|purchase|auction|trade|card|id|regNumber)[=/_-]?(\d{6,20})/i,
        )?.[1] ||
        codeText.match(/\b(?:SBA|UTP|AST|SBR)[-\s]?\d{5,15}\b/i)?.[0] ||
        "";

      const title =
        text(".es-el-name") ||
        clean(r.find(".es-el-name a, a[href*='purchase' i]").first().text());

      const amount =
        text(".es-el-amount, .es-el-price") ||
        fullText.match(/\b\d[\d ]*[.,]?\d*\s*(?:₽|руб\.?)/i)?.[0] ||
        "";

      const status =
        text(".es-el-status, .es-el-state, [class*='status']") ||
        fullText.match(STATUS_RE)?.[0] ||
        "";

      const explicitRegion =
        text(".es-el-region, .es-el-place") ||
        fullText
          .split(/[|\n]/)
          .find((part) => part.length < 80 && REGION_RE.test(part)) ||
        "";
      const region =
        explicitRegion || inferRegion(`${title} ${fullText}`);

      const law = fullText.match(/(223|44)-ФЗ/i)?.[0]?.toUpperCase() || "";
      const dates = fullText.match(/\d\d\.\d\d\.\d{4}/g) || [];
      const fullUrl = safeUrl(href, url);
      if (!id || title.length < 5 || !fullUrl) return;

      rows.push({
        id: clean(id),
        source,
        title: clean(title),
        region: clean(region),
        law,
        price: price(amount),
        date: date(dates[0] || ""),
        end: date(dates[1] || ""),
        url: fullUrl,
        ...(status ? { status: clean(status) } : {}),
      });
    });
    if (rows.length) return rows;
  }

  const sel = selectors[source];
  if (!sel) return rows;

  $(sel).each((_, el) => {
    const r = $(el);
    const text = (q: string) => clean(r.find(q).first().text());
    const link = (q: string) => r.find(q).first().attr("href") || "";

    let id = "";
    let title = "";
    let law = "";
    let region = "";
    let end = "";
    let start = "";
    let href = "";
    let amount = "";
    let status = "";

    if (source === "РосТендер") {
      id = r.attr("id") || text(".tender__number").replace(/\D/g, "");
      title = text(".description");
      href = link(".description");
      region = text("a.tender__region-link");
      end = text(".tender__date-end");
      start = text(".tender__date-start");
      amount = text(".starting-price__price");
      status =
        text(".tender__state, .tender__status, [class*='tender-status']") || "";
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
      status =
        text(".panel-procedure__status, [class*='status']") ||
        r.text().match(STATUS_RE)?.[0] ||
        "";
    } else if (source === "ЕИС") {
      href =
        link(".registry-entry__header-mid__number a") ||
        link('a[href*="common-info.html"]') ||
        link('a[href*="/order/notice/"]');
      id =
        text(".registry-entry__header-mid__number").replace(/\D/g, "") ||
        href.match(/regNumber=(\d+)/i)?.[1] ||
        "";
      title =
        text(".registry-entry__body-value") ||
        text(".registry-entry__body-href a");
      amount = text(".price-block__value");
      status =
        text(".registry-entry__header-mid__title") ||
        text(".registry-entry__header-mid__status");

      // Match each date label to its adjacent value block accurately
      r.find(".data-block__title").each((_, titleEl) => {
        const label = clean($(titleEl).text()).toLowerCase();
        const val = clean($(titleEl).next(".data-block__value").text());
        if (!val) return;
        if (!start && /размещ|опублик/.test(label)) start = val;
        if (!end && /окончан/.test(label)) end = val;
      });
      if (!start || !end) {
        const vals = r
          .find(".data-block__value")
          .map((_, d) => clean($(d).text()))
          .get()
          .filter(Boolean);
        if (!start && vals.length) start = vals[0];
        if (!end && vals.length > 1) end = vals[vals.length - 1];
      }

      law =
        (
          text(".registry-entry__header-top__title") +
          " " +
          clean(r.text())
        ).match(/(223|44)-ФЗ/)?.[0] || "";
      const customerText =
        text(".registry-entry__body-href a") ||
        text(".registry-entry__body-href") ||
        "";
      const explicitRegion =
        text(".registry-entry__region") ||
        text("[class*='region']") ||
        text(".registry-entry__body-href + .registry-entry__body-title");
      const decodedExplicit =
        /^\d{1,2}$/.test(explicitRegion)
          ? regionNameFromCode(explicitRegion)
          : "";
      region =
        decodedExplicit ||
        inferRegion(explicitRegion) ||
        inferRegion(customerText) ||
        inferRegion(`${title} ${clean(r.text())}`) ||
        (REGION_RE.test(explicitRegion) && explicitRegion.length < 80
          ? explicitRegion
          : "");
    } else if (source === "Портал поставщиков") {
      href = r.attr("href") || "";
      id = href.match(/auction\/(\d+)/)?.[1] || "";
      title = clean(r.text());
      const t = clean(r.parent().parent().text());
      amount = t.match(/[\d ]+[.,]?\d*\s*₽/)?.[0] || "";
      end = t.match(/до\s*\d\d\.\d\d\.\d{4}/)?.[0] || "";
      status = t.match(STATUS_RE)?.[0] || "";
    } else if (source === "Сбербанк-АСТ") {
      if (r.find("th").length || r.find("table").length) return;
      const cells = r
        .children("td")
        .map((_, e) => clean($(e).text()))
        .get()
        .filter(Boolean);
      if (cells.length < 3) return;

      const joined = cells.join(" ");
      href =
        link(
          'a[href*="purchase" i], a[href*="auction" i], a[href*="trade" i], a[href*="card" i], a[href*="notice" i]',
        ) || link('a[href]:not([href^="#"]):not([href^="javascript:"])');

      id =
        joined.match(/\bSBR\d{2,4}-\d{5,15}\b/i)?.[0] ||
        joined.match(/\b\d{11,20}\b/)?.[0] ||
        href.match(
          /(?:purchaseView|purchase|auction|trade|card|id|regNumber)[=/_-]?(\d{6,20})/i,
        )?.[1] ||
        joined.match(/\b(?:SBA|UTP|AST|SBR)[-\s]?\d{5,15}\b/i)?.[0] ||
        "";

      const statusCell = cells.find((c) => c.length < 64 && STATUS_RE.test(c));
      status = statusCell
        ? statusCell.match(STATUS_RE)?.[0] || statusCell
        : joined.match(STATUS_RE)?.[0] || "";

      // Pick longest descriptive cell without mutating the original array
      const candidates = cells.filter(
        (c) =>
          c.length >= 10 &&
          c !== statusCell &&
          !/^(?:[\d\s.,]+(?:₽|руб\.?)|\d\d\.\d\d\.\d{4}.*)$/i.test(c),
      );
      title = [...candidates].sort((a, b) => b.length - a.length)[0] || "";
      if (title.length < 10) {
        const anchorText = clean(
          r
            .find(
              'a[href*="purchase" i], a[href*="auction" i], a[href*="trade" i], a[href*="card" i]',
            )
            .first()
            .text(),
        );
        if (anchorText.length >= 5) title = anchorText;
      }

      amount =
        cells.find((s) => /₽|руб/i.test(s) && s.length < 48) ||
        joined.match(/\b\d[\d ]*[.,]\d{2}\s*(?:₽|руб\.?)/i)?.[0] ||
        "";
      const dates = joined.match(/\d\d\.\d\d\.\d{4}/g) || [];
      start = dates[0] || "";
      end = dates[1] || "";

      law = joined.match(/(223|44)-ФЗ/i)?.[0]?.toUpperCase() || "";
      region =
        cells.find((c) => c.length < 70 && c !== title && REGION_RE.test(c)) ||
        inferRegion(`${title} ${joined}`);
    }

    const fullUrl = safeUrl(href, url);
    if (!id || title.length < 5 || !fullUrl) return;

    rows.push({
      id: clean(id),
      source,
      title: clean(title),
      region: clean(region),
      law: clean(law),
      price: price(amount),
      date: date(start),
      end: date(end),
      url: fullUrl,
      ...(status ? { status: clean(status) } : {}),
    });
  });

  return rows;
}
