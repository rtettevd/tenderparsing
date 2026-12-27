import { chromium } from "playwright-core";
import { existsSync } from "node:fs";
import { parse, date } from "./parse.ts";
import { defaults, sites, split, match, key } from "./model.ts";
import type { Settings, Item, Log } from "./model.ts";
async function get(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  const data = await res.text();
  if (!res.ok)
    throw Error(
      /captcha/i.test(data)
        ? "Площадка запросила CAPTCHA"
        : `HTTP ${res.status}${res.status === 429 ? " • Лимит запросов" : ""}`,
    );
  return data;
}
async function browser(source: string, url: string) {
  const yandex =
    process.env.YANDEX_BROWSER ||
    `${process.env.LOCALAPPDATA}\\Yandex\\YandexBrowser\\Application\\browser.exe`;
  const b = await chromium.launch({
    executablePath: existsSync(/*turbopackIgnore: true*/ yandex)
      ? yandex
      : undefined,
    timeout: 12000,
  });
  try {
    const page = await b.newPage();
    await page.goto(url, { timeout: 17000, waitUntil: "domcontentloaded" });
    await page
      .waitForSelector(
        source === "ЕИС"
          ? ".search-registry-entry-block"
          : 'table td a[href*="purchase" i]',
        { timeout: 7000 },
      )
      .catch(() => {});
    return parse(await page.content(), source, url);
  } finally {
    await b.close();
  }
}
export function fromMos(data: string): Item[] {
  const list = JSON.parse(data).items as Record<string, string>[];
  if (!Array.isArray(list)) throw Error("Неверный формат реестра");
  return list
    .filter((x) => x.name && (x.auctionId || x.needId || x.tenderId))
    .map((x) => ({
      id: String(x.number || x.id),
      title: x.name,
      region: (x.regionName || "")
        .trim()
        .replace(/^г (Москва|Санкт-Петербург)$/, "$1"),
      price: Number(x.startPrice) || 0,
      date: date(x.beginDate),
      end: date(x.endDate),
      law: x.federalLawName || "",
      source: "Портал поставщиков",
      url:
        "https://zakupki.mos.ru/" +
        (x.auctionId
          ? "auction/" + x.auctionId
          : x.needId
            ? "need/" + x.needId
            : "purchase/list"),
    }));
}
export async function collect(
  source: string,
  s: Settings,
): Promise<{ items: Item[]; log: Log }> {
  const words = split(s.words),
    explicit = words.length > 0;
  const terms = explicit
    ? words
    : s.categories.length
      ? s.categories.flatMap((c) => split(s.groups[c] || c))
      : [
          "кадастровые работы",
          "геодезия",
          "межевание",
          "топографическая съемка",
        ];
  const items = new Map<string, Item>();
  let raw = 0,
    failed = "",
    done = 0;
  const queries = [...new Set(terms)].slice(0, 20);
  const base = "https://" + sites[source];
  const work: string[] = [];
  if (source === "РосТендер" && !explicit && !s.categories.length)
    work.push(
      "category/tendery-na-kadastrovye-raboty",
      "category/tendery-na-geodezicheskie-raboty",
    );
  work.push(...(source === "Сбербанк-АСТ" ? [""] : queries));
  try {
    for (const term of work) {
      for (let page = 1; page <= Math.min(s.pages, 5); page++) {
        let rows: Item[] = [];
        const q = encodeURIComponent(term);
        if (source === "Портал поставщиков") {
          const dto = {
            filter: { nameLike: { contains: true, value: term.split(" ")[0] } },
            take: 50,
            skip: (page - 1) * 50,
            withCount: true,
            order: [{ field: "beginDate", desc: true }],
          };
          rows = fromMos(
            await get(
              "https://old.zakupki.mos.ru/api/Cssp/Purchase/Query?queryDto=" +
                encodeURIComponent(JSON.stringify(dto)),
            ),
          );
        } else if (source === "ГосПлан") {
          const api = process.env.GOSPLAN_API_KEY;
          const data = JSON.parse(
            await get(
              `https://${api ? "v2" : "v2test"}.gosplan.info/fz44/purchases?stage=1&limit=50&skip=${(page - 1) * 50}&object_info=${q}`,
              api ? { apikey: api } : {},
            ),
          ) as Record<string, string>[];
          rows = data
            .filter((x) => x.purchase_number && x.object_info)
            .map((x) => ({
              source,
              id: x.purchase_number,
              title: x.object_info,
              price: Number(x.max_price) || 0,
              law: "44-ФЗ",
              region: String(x.region || ""),
              date: x.publish_date?.slice(0, 10) || "",
              end: x.collecting_finished_at?.slice(0, 10) || "",
              url:
                "https://zakupki.gov.ru/epz/order/notice/ea20/view/common-info.html?regNumber=" +
                x.purchase_number,
            }));
        } else {
          const url =
            source === "РосТендер"
              ? base +
                "/" +
                (term.startsWith("category/")
                  ? term + "?"
                  : `extsearch?keywords=${q}&`) +
                (page > 1 ? "page=" + page : "")
              : source === "ЕИС"
                ? `${base}?searchString=${q}&pageNumber=${page}&recordsPerPage=_50&af=on`
                : source === "B2B-Center"
                  ? `${base}?f_keyword=${q}&from=${(page - 1) * 20}`
                  : base;
          if (source === "Сбербанк-АСТ") rows = await browser(source, url);
          else {
            try {
              rows = parse(await get(url), source, url);
            } catch (e) {
              if (source !== "ЕИС") throw e;
            }
            if (source === "ЕИС" && !rows.length)
              rows = await browser(source, url);
          }
        }
        raw += rows.length;
        done++;
        for (const x of rows) {
          if (match(x.title, s.exclude)) continue;
          if (explicit && !match(x.title, s.words)) continue;
          if (
            s.categories.length &&
            !s.categories.some((c) => match(x.title, s.groups[c] || c))
          )
            continue;
          if (
            !explicit &&
            !s.categories.length &&
            !match(
              x.title,
              Object.values(defaults.groups).slice(0, 3).join(","),
            )
          )
            continue;
          if (
            s.regions.length &&
            !s.regions.some((a) =>
              x.region.toLowerCase().includes(a.toLowerCase()),
            )
          )
            continue;
          items.set(key(x), x);
        }
        if (!rows.length || source === "Сбербанк-АСТ") break;
      }
    }
  } catch (e) {
    const msg = String(e);
    failed = /timeout|timed out/i.test(msg)
      ? "Время ожидания истекло"
      : msg.includes("Executable")
        ? "Браузер не установлен"
        : msg
            .replace(/^Error: /, "")
            .split("\n")[0]
            .slice(0, 140);
  }
  const message = [
    raw
      ? `Получено строк: ${raw}`
      : done
        ? "Карточки не найдены — проверьте выдачу"
        : "",
    failed,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    items: [...items.values()],
    log: {
      source,
      at: new Date().toISOString(),
      count: items.size,
      ok: !!raw && !failed,
      message,
    },
  };
}
