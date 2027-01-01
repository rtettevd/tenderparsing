import { load } from "cheerio";
import type { Item } from "./model.ts";
import { inferRegion, regionNameFromCode } from "./regions.ts";

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

export const date = (s: string) => {
  const m = s.match(/(\d\d)\.(\d\d)\.(\d{4}|\d\d)/);
  return m ? `${m[3].length === 2 ? "20" : ""}${m[3]}-${m[2]}-${m[1]}` : "";
};

const price = (s: string) => {
  const cleaned = s.replace(/[\s\u00a0]/g, "").replace(",", ".");
  // Prefer the number immediately preceding a currency marker when present
  const withCur = cleaned.match(/(\d+(?:\.\d+)?)(?:₽|руб)/i)?.[1];
  return Number(withCur || cleaned.match(/\d+(?:\.\d+)?/)?.[0] || 0);
};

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

function normLaw(raw: string): string {
  const m = raw.match(/(223|44)\s*-?\s*ФЗ/i);
  if (!m) return "";
  return m[1] === "223" ? "223-ФЗ" : "44-ФЗ";
}

function selectCards($: ReturnType<typeof load>, candidates: string[]) {
  for (const sel of candidates) {
    const matched = $(sel);
    if (matched.length > 0) return matched;
  }
  return $([]);
}

export function parse(html: string, source: string, url: string): Item[] {
  const $ = load(html);
  const rows: Item[] = [];

  const singleSelectors: Record<string, string> = {
    РосТендер: "article.tender-row",
    "B2B-Center": ".panel-procedure",
    ЕИС: ".search-registry-entry-block",
    "Портал поставщиков": 'a[href*="/auction/"]',
    "Сбербанк-АСТ": "tr",
  };

  // Ordered from most specific card container to generic fallback to prevent nested child collisions
  const cardSelectorGroups: Record<string, string[]> = {
    "РТС-тендер": [
      ".card-item",
      ".search-results__item",
      ".tender-item",
      ".procedure-card",
      "article",
    ],
    Росэлторг: [
      ".search-results__item",
      ".search-form-table__row",
      ".procedure-card",
      "article",
    ],
    "ТЭК-Торг": [
      ".section-procurement__item",
      ".procedure-item",
      ".tender-list__item",
      ".search-results__item",
      "article",
    ],
    "ЭТП ГПБ": [
      ".procedure__card",
      ".procedures__item",
      ".procedure-card",
      ".procedures-list__item",
      ".global-procedure-card",
      "article",
    ],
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
        clean(r.find(".es-el-name a").first().text()) ||
        text(".es-el-name") ||
        clean(r.find("a[href*='purchase' i]").first().text());

      const amount =
        text(".es-el-amount, .es-el-price") ||
        fullText.match(/\b\d[\d \u00a0]*[.,]?\d*\s*(?:₽|руб\.?)/i)?.[0] ||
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

      const law = normLaw(fullText);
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

  const cardEls = cardSelectorGroups[source]
    ? selectCards($, cardSelectorGroups[source])
    : singleSelectors[source]
      ? $(singleSelectors[source])
      : $([]);

  cardEls.each((_, el) => {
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
      amount = r.text().match(/[\d \u00a0]+[.,]?\d*\s*₽/)?.[0] || "";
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

      law = normLaw(
        text(".registry-entry__header-top__title") + " " + clean(r.text()),
      );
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
      amount = t.match(/[\d \u00a0]+[.,]?\d*\s*₽/)?.[0] || "";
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

      law = normLaw(joined);
      region =
        cells.find((c) => c.length < 70 && c !== title && REGION_RE.test(c)) ||
        inferRegion(`${title} ${joined}`);
    } else if (source === "РТС-тендер") {
      const fullText = clean(r.text());
      if (fullText.length < 25) return;
      href =
        link('a[href*="zakupki.gov.ru"]') ||
        link('a[href*="tender" i], a[href*="purchase" i], a[href*="procedure" i], a[href*="notice" i], a[href*="regNumber" i]');
      const idElText = text("[class*='number'], [class*='regnumber'], [class*='code']");
      id =
        href.match(/regNumber=(\d{8,20})/i)?.[1] ||
        idElText.match(/(?:^|[^A-Za-zА-Яа-яЁё0-9])(\d{8,20})(?=$|[^A-Za-zА-Яа-яЁё0-9])/)?.[1] ||
        href.match(/(?:tender|purchase|procedure|notice|lot)[=/_-]?(\d{5,20})/i)?.[1] ||
        fullText.match(/\b\d{11,20}\b/)?.[0] ||
        "";
      title =
        text(".card-item__title, [class*='title'], [class*='subject'], [class*='name'], h3, h4") ||
        clean(r.find('a[href*="tender" i], a[href*="purchase" i], a[href*="procedure" i]').first().text());
      amount =
        text("[class*='price'], [class*='sum'], [class*='cost']") ||
        fullText.match(/\b\d[\d \u00a0]*[.,]?\d*\s*(?:₽|руб\.?)/i)?.[0] ||
        "";
      status =
        text("[class*='status'], [class*='state'], [class*='stage']") ||
        fullText.match(STATUS_RE)?.[0] ||
        "";
      law = normLaw(fullText);
      const dates = fullText.match(/\d\d\.\d\d\.\d{4}/g) || [];
      start = text("[class*='date-start'], [class*='publish']") || dates[0] || "";
      end =
        text("[class*='date-end'], [class*='deadline'], [class*='collecting']") ||
        (dates.length > 1 ? dates[1] : "");
      const explicitReg =
        text("[class*='region'], [class*='place'], [class*='address']") || "";
      region =
        (/^\d{1,2}$/.test(explicitReg) ? regionNameFromCode(explicitReg) : "") ||
        inferRegion(explicitReg) ||
        inferRegion(`${title} ${fullText}`) ||
        (REGION_RE.test(explicitReg) && explicitReg.length < 80 ? explicitReg : "");
    } else if (source === "Росэлторг") {
      const fullText = clean(r.text());
      if (fullText.length < 20) return;
      href =
        link("a.search-results__link") ||
        link('a[href*="/procedure/"], a[href*="/procedures/"]');
      if (/\/procedures\/(?:search|list|filter)/i.test(href)) return;
      const lotText = text(".search-results__lot, [class*='lot'], [class*='number']");
      id =
        lotText.match(/(?:^|[^A-Za-zА-Яа-яЁё0-9])([A-ZА-Я]{0,4}\d{7,20})(?=$|[^A-Za-zА-Яа-яЁё0-9])/i)?.[1] ||
        href.match(/\/procedures?\/([A-Za-z0-9_-]{5,24})/i)?.[1] ||
        fullText.match(/(?:^|[^A-Za-zА-Яа-яЁё0-9])(\d{10,20})(?=$|[^A-Za-zА-Яа-яЁё0-9])/)?.[1] ||
        "";
      title =
        text(".search-results__subject, [class*='subject'], [class*='title'], h3, h4") ||
        clean(r.find("a.search-results__link, a[href*='/procedure/']").first().text());
      const customer = text(".search-results__customer, [class*='customer']");
      amount =
        text(".search-results__sum, [class*='sum'], [class*='price']") ||
        fullText.match(/\b\d[\d \u00a0]*[.,]?\d*\s*(?:₽|руб\.?)/i)?.[0] ||
        "";
      status =
        text(".search-results__status, [class*='status'], [class*='stage']") ||
        fullText.match(STATUS_RE)?.[0] ||
        "";
      law = normLaw(
        text(".search-results__type, [class*='section']") + " " + fullText,
      );
      const dates = fullText.match(/\d\d\.\d\d\.\d{4}/g) || [];
      start = text(".search-results__published, [class*='publish']") || dates[0] || "";
      end =
        text(".search-results__time, [class*='deadline'], [class*='end']") ||
        (dates.length > 1 ? dates[1] : "");
      const explicitReg =
        text(".search-results__region, [class*='region'], [class*='address']") || "";
      region =
        (/^\d{1,2}$/.test(explicitReg) ? regionNameFromCode(explicitReg) : "") ||
        inferRegion(explicitReg) ||
        inferRegion(`${customer} ${title} ${fullText}`) ||
        (REGION_RE.test(explicitReg) && explicitReg.length < 80 ? explicitReg : "");
    } else if (source === "ТЭК-Торг") {
      const fullText = clean(r.text());
      if (fullText.length < 20) return;
      href =
        link('a.section-procurement__item-title, a[href*="/procedures/"]') ||
        link('a[href*="procedure" i], a[href*="tender" i]');
      if (/\/procedures\/?(?:search|\?|$)/i.test(href)) return;
      const numText =
        text(".section-procurement__item-numbers, [class*='item-number'], [class*='number']");
      id =
        numText.match(/(?:^|[^A-Za-zА-Яа-яЁё0-9])((?:(?:ПИ|РН|ТТ|К|RN|PI|TT)-?)?[A-Z0-9-]{0,5}\d{6,20})(?=$|[^A-Za-zА-Яа-яЁё0-9])/i)?.[1] ||
        href.match(/\/procedures\/([A-Za-z0-9_-]{4,24})/i)?.[1] ||
        fullText.match(/(?:^|[^A-Za-zА-Яа-яЁё0-9])((?:(?:ПИ|РН|ТТ|RN|PI|TT)-?)?\d{7,20})(?=$|[^A-Za-zА-Яа-яЁё0-9])/i)?.[1] ||
        "";
      title =
        text(".section-procurement__item-title, [class*='item-title'], [class*='title'], h3, h4") ||
        clean(r.find('a[href*="/procedures/"]').first().text());
      const customer = text(".section-procurement__item-description, [class*='organizer'], [class*='customer']");
      amount =
        text(".section-procurement__item-price, [class*='price'], [class*='sum']") ||
        fullText.match(/\b\d[\d \u00a0]*[.,]?\d*\s*(?:₽|руб\.?)/i)?.[0] ||
        "";
      status =
        text(".section-procurement__item-status, [class*='status'], [class*='stage']") ||
        fullText.match(STATUS_RE)?.[0] ||
        "";
      law = normLaw(fullText);
      const dates = fullText.match(/\d\d\.\d\d\.\d{4}/g) || [];
      start = text(".section-procurement__item-dateFrom, [class*='dateFrom'], [class*='publish']") || dates[0] || "";
      end =
        text(".section-procurement__item-dateTo, [class*='dateTo'], [class*='end']") ||
        (dates.length > 1 ? dates[1] : "");
      const explicitReg = text(".section-procurement__item-region, [class*='region']") || "";
      region =
        (/^\d{1,2}$/.test(explicitReg) ? regionNameFromCode(explicitReg) : "") ||
        inferRegion(explicitReg) ||
        inferRegion(`${customer} ${title} ${fullText}`) ||
        (REGION_RE.test(explicitReg) && explicitReg.length < 80 ? explicitReg : "");
    } else if (source === "ЭТП ГПБ") {
      const fullText = clean(r.text());
      if (fullText.length < 20) return;
      href =
        link('a[href*="/procedure/"], a[href*="/procedures/"], a[href*="/lot/"]') ||
        link('a[href*="notice" i], a[href*="purchase" i]');
      if (/\/procedures\/?(?:search|\?|$)/i.test(href)) return;
      const numText =
        text("[class*='number'], [class*='code'], [class*='registry']");
      id =
        numText.match(/(?:^|[^A-Za-zА-Яа-яЁё0-9])((?:GP|ГПБ|COM)[-_]?\d{5,20}|\d{6,20})(?=$|[^A-Za-zА-Яа-яЁё0-9])/i)?.[1] ||
        href.match(/\/(?:procedures?|lot)\/([A-Za-z0-9_-]{4,24})/i)?.[1] ||
        fullText.match(/(?:^|[^A-Za-zА-Яа-яЁё0-9])(\d{8,20})(?=$|[^A-Za-zА-Яа-яЁё0-9])/)?.[1] ||
        "";
      title =
        text("[class*='title'], [class*='name'], [class*='subject'], h3, h4") ||
        clean(r.find('a[href*="/procedure/"], a[href*="/procedures/"]').first().text());
      const customer = text("[class*='customer'], [class*='organizer'], [class*='company']");
      amount =
        text("[class*='price'], [class*='sum'], [class*='cost']") ||
        fullText.match(/\b\d[\d \u00a0]*[.,]?\d*\s*(?:₽|руб\.?)/i)?.[0] ||
        "";
      status =
        text("[class*='status'], [class*='stage'], [class*='state']") ||
        fullText.match(STATUS_RE)?.[0] ||
        "";
      law = normLaw(fullText);
      const dates = fullText.match(/\d\d\.\d\d\.\d{4}/g) || [];
      start = text("[class*='publish'], [class*='date-start']") || dates[0] || "";
      end =
        text("[class*='deadline'], [class*='date-end'], [class*='finish']") ||
        (dates.length > 1 ? dates[1] : "");
      const explicitReg = text("[class*='region'], [class*='location'], [class*='place']") || "";
      region =
        (/^\d{1,2}$/.test(explicitReg) ? regionNameFromCode(explicitReg) : "") ||
        inferRegion(explicitReg) ||
        inferRegion(`${customer} ${title} ${fullText}`) ||
        (REGION_RE.test(explicitReg) && explicitReg.length < 80 ? explicitReg : "");
    }

    const fullUrl = safeUrl(href, url);
    if (!id || title.length < 5 || !fullUrl) return;

    const okpd2 =
      clean(r.text()).match(/ОКПД\s*2?[:\s№-]*(\d{2}(?:\.\d{1,3}){1,3})/i)?.[1] ||
      "";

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
      ...(okpd2 ? { okpd2 } : {}),
    });
  });

  // Generic semantic fallback when SPA/redesigned ETP markup uses hashed class names
  if (
    !rows.length &&
    (source === "РТС-тендер" ||
      source === "Росэлторг" ||
      source === "ТЭК-Торг" ||
      source === "ЭТП ГПБ")
  ) {
    const seen = new Set<string>();
    const excludedPathRe =
      /\/(?:search|list|filter|actual|archive|active|completed|cancelled|all|catalog|registry|reestr|categories|category|regions|stats|analytics|docs|documents|tariffs|login|auth|register|help|faq|about|news|contacts|privacy|terms|offer|agreement|map|sitemap|feedback|support|lk|cabinet|profile|personal|sign-?in|sign-?up|logout)(?:[/?#]|$)/i;
    $("a[href]").each((_, el) => {
      const a = $(el);
      const rawHref = a.attr("href") || "";
      if (
        !/(?:\/(?:procedures?|tenders?|purchases?|notice|lot|auctions?)\/[A-Za-z0-9_-]{4,}|regNumber=\d{8,})/i.test(
          rawHref,
        ) ||
        excludedPathRe.test(rawHref)
      ) {
        return;
      }
      const fullUrl = safeUrl(rawHref, url);
      if (!fullUrl || seen.has(fullUrl)) return;
      const anchorText = clean(a.text());
      const enclosing = a.closest("article, tr, li, section, div[class]");
      const rawCardText = clean(enclosing.text());
      const card =
        rawCardText && rawCardText.length <= 1200 ? enclosing : a.parent();
      const cardText = clean(card.text() || anchorText);
      const title =
        anchorText.length >= 12 &&
        !/^(?:подробнее|открыть|перейти|№?\s*\d+)$/i.test(anchorText)
          ? anchorText
          : clean(
              card
                .find(
                  "h1, h2, h3, h4, [class*='title'], [class*='name'], [class*='subject']",
                )
                .first()
                .text(),
            );
      if (title.length < 12) return;
      const id =
        fullUrl.match(/regNumber=(\d{8,20})/i)?.[1] ||
        fullUrl.match(
          /\/(?:procedures?|tenders?|purchases?|notice|lot|auctions?)\/([A-Za-z0-9_-]*\d[A-Za-z0-9_-]{3,23})/i,
        )?.[1] ||
        cardText.match(/\b\d{10,20}\b/)?.[0] ||
        "";
      if (!id || !/\d/.test(id)) return;
      seen.add(fullUrl);
      const amount =
        cardText.match(/\b\d[\d \u00a0]*[.,]?\d*\s*(?:₽|руб\.?)/i)?.[0] || "";
      const dates = cardText.match(/\d\d\.\d\d\.\d{4}/g) || [];
      const status = cardText.match(STATUS_RE)?.[0] || "";
      const law = normLaw(cardText);
      rows.push({
        id: clean(id),
        source,
        title: title.slice(0, 320),
        region: inferRegion(`${title} ${cardText}`),
        law,
        price: price(amount),
        date: date(dates[0] || ""),
        end: date(dates.length > 1 ? dates[1] : ""),
        url: fullUrl,
        ...(status ? { status: clean(status) } : {}),
      });
    });
  }

  return rows;
}
