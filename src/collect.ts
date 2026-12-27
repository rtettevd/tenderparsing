import { chromium } from "playwright-core";
import { existsSync } from "node:fs";
import { parse, date } from "./parse.ts";
import { defaults, sites, split, match, key } from "./model.ts";
import type { Settings, Item, Log } from "./model.ts";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const GOSPLAN_STAGES: Record<string, string> = {
  "1": "Подача заявок",
  "2": "Работа комиссии",
  "3": "Определение поставщика завершено",
  "4": "Отменено",
};

export function classifyError(err: unknown): string {
  const msg = String(err ?? "");
  if (/timeout|timed out|AbortError/i.test(msg)) {
    return "Тайм-аут соединения (проверьте доступность сайта из вашей сети)";
  }
  if (/CERT_|UNABLE_TO_VERIFY|SELF_SIGNED|SSL|TLS/i.test(msg)) {
    return "Ошибка сертификата SSL (установите сертификаты Минцифры или Яндекс Браузер)";
  }
  if (/Executable doesn't exist|Executable|browserType\.launch/i.test(msg)) {
    return "Браузер не установлен (запустите install.cmd или задайте YANDEX_BROWSER)";
  }
  if (/captcha|recaptcha|ddos|cloudflare|antibot/i.test(msg)) {
    return "Площадка запросила CAPTCHA / проверку браузера";
  }
  if (/HTTP 429/i.test(msg)) {
    return "HTTP 429 · Превышен лимит запросов";
  }
  if (/HTTP 403/i.test(msg)) {
    return "HTTP 403 · Доступ ограничен (возможна гео-блокировка или защита от ботов)";
  }
  if (/ECONNREFUSED|ENOTFOUND|fetch failed/i.test(msg)) {
    return "Не удалось подключиться к серверу площадки";
  }
  return msg
    .replace(/^Error:\s*/, "")
    .split("\n")[0]
    .slice(0, 140);
}

async function get(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    headers: {
      "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.5",
      ...headers,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  const data = await res.text();
  if (!res.ok) {
    throw Error(
      /captcha/i.test(data)
        ? "Площадка запросила CAPTCHA"
        : `HTTP ${res.status}${res.status === 429 ? " • Лимит запросов" : ""}`,
    );
  }
  if (/<title>.*?(captcha|проверка|robot).*?<\/title>/i.test(data)) {
    throw Error("Площадка запросила CAPTCHA");
  }
  return data;
}

async function browser(source: string, url: string) {
  const yandex =
    process.env.YANDEX_BROWSER ||
    (process.env.LOCALAPPDATA
      ? `${process.env.LOCALAPPDATA}\\Yandex\\YandexBrowser\\Application\\browser.exe`
      : "");
  const b = await chromium.launch({
    executablePath: yandex && existsSync(yandex) ? yandex : undefined,
    timeout: 12000,
  });
  try {
    const context = await b.newContext({
      locale: "ru-RU",
      userAgent: USER_AGENT,
    });
    const page = await context.newPage();
    await page.goto(url, { timeout: 17000, waitUntil: "domcontentloaded" });
    await page
      .waitForSelector(
        source === "ЕИС"
          ? ".search-registry-entry-block"
          : 'table td a[href*="purchase" i], table td a[href*="auction" i], table td a[href*="trade" i]',
        { timeout: 8000 },
      )
      .catch(() => {});
    const html = await page.content();
    if (/captcha|я не робот|подозрительная активность/i.test(html)) {
      throw Error("Площадка запросила CAPTCHA");
    }
    return parse(html, source, url);
  } finally {
    await b.close();
  }
}

export function fromMos(data: string): Item[] {
  const list = JSON.parse(data).items as Record<string, unknown>[];
  if (!Array.isArray(list)) throw Error("Неверный формат реестра");
  return list
    .filter((x) => x.name && (x.auctionId || x.needId || x.tenderId))
    .map((x) => {
      const status = String(x.stateName || "").trim();
      return {
        id: String(x.number || x.id),
        title: String(x.name),
        region: String(x.regionName || "")
          .trim()
          .replace(/^г (Москва|Санкт-Петербург)$/, "$1"),
        price: Number(x.startPrice) || 0,
        date: date(String(x.beginDate || "")),
        end: date(String(x.endDate || "")),
        law: String(x.federalLawName || ""),
        source: "Портал поставщиков",
        url:
          "https://zakupki.mos.ru/" +
          (x.auctionId
            ? "auction/" + x.auctionId
            : x.needId
              ? "need/" + x.needId
              : "purchase/list"),
        ...(status ? { status } : {}),
      };
    });
}

export function fromGosplan(
  data: string,
  sourceName = "ГосПлан",
  lawLabel = "44-ФЗ",
): Item[] {
  const parsed = JSON.parse(data);
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.items)
      ? parsed.items
      : [];
  if (!Array.isArray(list)) throw Error("Неверный формат ответа ГосПлан API");
  return list
    .filter((x: Record<string, unknown>) => x.purchase_number && x.object_info)
    .map((x: Record<string, unknown>) => {
      const stageKey = String(x.stage ?? "").trim();
      const status =
        String(x.stage_name || x.status_name || "").trim() ||
        GOSPLAN_STAGES[stageKey] ||
        "";
      const regNum = String(x.purchase_number);
      return {
        source: sourceName,
        id: regNum,
        title: String(x.object_info),
        price: Number(x.max_price) || 0,
        law: lawLabel,
        region: String(x.region || ""),
        date: String(x.publish_date || "").slice(0, 10),
        end: String(x.collecting_finished_at || "").slice(0, 10),
        url:
          lawLabel === "223-ФЗ"
            ? `https://zakupki.gov.ru/epz/order/notice/notice223/common-info.html?regNumber=${regNum}`
            : `https://zakupki.gov.ru/epz/order/notice/ea20/view/common-info.html?regNumber=${regNum}`,
        ...(status ? { status } : {}),
      };
    });
}

async function fetchGosplan(
  term: string,
  page: number,
  sourceName: string,
  law: "44-ФЗ" | "223-ФЗ" = "44-ФЗ",
): Promise<Item[]> {
  const api = process.env.GOSPLAN_API_KEY;
  const endpoint = law === "223-ФЗ" ? "fz223" : "fz44";
  const q = encodeURIComponent(term);
  const body = await get(
    `https://${api ? "v2" : "v2test"}.gosplan.info/${endpoint}/purchases?stage=1&limit=50&skip=${(page - 1) * 50}&object_info=${q}`,
    api ? { apikey: api } : {},
  );
  return fromGosplan(body, sourceName, law);
}

export async function collect(
  source: string,
  s: Settings,
): Promise<{ items: Item[]; log: Log }> {
  const words = split(s.words);
  const explicit = words.length > 0;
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
  let raw = 0;
  let failed = "";
  let done = 0;
  let usedFallback = false;
  const queries = [...new Set(terms)].slice(0, 20);
  const base = "https://" + sites[source];
  const work: string[] = [];

  if (source === "РосТендер" && !explicit && !s.categories.length) {
    work.push(
      "category/tendery-na-kadastrovye-raboty",
      "category/tendery-na-geodezicheskie-raboty",
    );
  }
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
          rows = await fetchGosplan(term, page, source, "44-ФЗ");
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

          if (source === "Сбербанк-АСТ") {
            rows = await browser(source, url);
          } else {
            let primaryError: unknown = null;
            try {
              rows = parse(await get(url), source, url);
            } catch (e) {
              primaryError = e;
              if (source !== "ЕИС") throw e;
            }
            if (source === "ЕИС" && !rows.length) {
              try {
                rows = await browser(source, url);
              } catch (browserErr) {
                primaryError = browserErr;
              }
            }
            if (
              source === "ЕИС" &&
              !rows.length &&
              s.eisFallbackGosplan !== false
            ) {
              try {
                rows = await fetchGosplan(term, page, "ЕИС", "44-ФЗ");
                if (rows.length) usedFallback = true;
              } catch (fallbackErr) {
                throw primaryError || fallbackErr;
              }
            }
            if (source === "ЕИС" && !rows.length && primaryError) {
              throw primaryError;
            }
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
    failed = classifyError(e);
  }

  const message = [
    raw
      ? `Получено строк: ${raw}`
      : done
        ? "Карточки не найдены — проверьте выдачу"
        : "",
    usedFallback ? "резерв через ГосПлан API" : "",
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
