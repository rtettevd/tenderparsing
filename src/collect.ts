import { chromium } from "playwright-core";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import tls from "node:tls";
import { parse, date } from "./parse.ts";
import { defaults, sites, split, match, key } from "./model.ts";
import type { Settings, Item, Log } from "./model.ts";
import {
  inferRegion,
  matchRegion,
  regionCode,
  regionNameFromCode,
  regionSearchHint,
} from "./regions.ts";

// Register bundled official Russian Trusted Root & Sub CA (Минцифры) in Node TLS
function loadBundledRussianCA(): boolean {
  try {
    const bundlePath = path.join(
      process.cwd(),
      "certs",
      "russian_trusted_bundle.pem",
    );
    if (!existsSync(bundlePath)) return false;
    const pem = readFileSync(bundlePath, "utf8");
    const certs = pem.match(
      /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,
    );
    if (!certs?.length) return false;
    const tlsApi = tls as typeof tls & {
      getCACertificates?: (type: "default" | "system" | "bundled" | "extra") => string[];
      setDefaultCACertificates?: (certs: string[]) => void;
    };
    if (
      typeof tlsApi.getCACertificates === "function" &&
      typeof tlsApi.setDefaultCACertificates === "function"
    ) {
      const current = tlsApi.getCACertificates("default");
      tlsApi.setDefaultCACertificates([...new Set([...current, ...certs])]);
      return true;
    }
  } catch {
    // Fallback to NODE_EXTRA_CA_CERTS / --use-system-ca if running on older Node
  }
  return false;
}

export const russianCALoaded = loadBundledRussianCA();

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const GOSPLAN_STAGES: Record<string, string> = {
  "1": "Подача заявок",
  "2": "Работа комиссии",
  "3": "Определение поставщика завершено",
  "4": "Отменено",
};

const SBERBANK_URLS = [
  "https://utp.sberbank-ast.ru/Main/List/UnitedPurchaseListNew",
  "https://utp.sberbank-ast.ru/Trade/List/PurchaseList",
  "https://utp.sberbank-ast.ru/AP/NBT/PurchaseList/0/0/0/0",
];

export function classifyError(err: unknown): string {
  const msg = String(err ?? "");
  if (/timeout|timed out|AbortError/i.test(msg)) {
    return "Тайм-аут соединения (проверьте доступность сайта из вашей сети)";
  }
  if (/CERT_|UNABLE_TO_VERIFY|SELF_SIGNED|SSL|TLS/i.test(msg)) {
    const code = msg.match(/(?:UNABLE_TO_VERIFY_LEAF_SIGNATURE|CERT_[A-Z_]+|ERR_CERT_[A-Z_]+)/i)?.[0];
    return `Ошибка сертификата SSL${code ? ` (${code})` : ""} · проверьте certs/russian_trusted_bundle.pem`;
  }
  if (/Executable doesn't exist|Executable|browserType\.launch/i.test(msg)) {
    return "Браузер не установлен (запустите install.cmd или задайте YANDEX_BROWSER)";
  }
  if (/captcha|recaptcha|ddos|cloudflare|antibot/i.test(msg)) {
    return "Площадка запросила CAPTCHA / проверку браузера";
  }
  if (/HTTP 429/i.test(msg)) {
    return "HTTP 429 · Превышен лимит запросов (для ГосПлан задайте GOSPLAN_API_KEY в .env)";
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

function findYandexBrowser(): string | undefined {
  const candidates = [
    process.env.YANDEX_BROWSER,
    process.env.LOCALAPPDATA
      ? `${process.env.LOCALAPPDATA}\\Yandex\\YandexBrowser\\Application\\browser.exe`
      : "",
    "C:\\Program Files\\Yandex\\YandexBrowser\\Application\\browser.exe",
    "C:\\Program Files (x86)\\Yandex\\YandexBrowser\\Application\\browser.exe",
  ].filter(Boolean) as string[];
  return candidates.find((p) => existsSync(p));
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

async function browser(
  source: string,
  url: string,
  searchTerms: string[] = [],
): Promise<{ rows: Item[]; note?: string; notFound?: boolean }> {
  const yandex = findYandexBrowser();
  const b = await chromium.launch({
    executablePath: yandex,
    timeout: 15000,
    args: [
      "--ignore-certificate-errors",
      "--disable-blink-features=AutomationControlled",
    ],
  });
  try {
    const context = await b.newContext({
      locale: "ru-RU",
      userAgent: USER_AGENT,
      ignoreHTTPSErrors: true,
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    });
    const page = await context.newPage();
    const resp = await page.goto(url, {
      timeout: 22000,
      waitUntil: "domcontentloaded",
    });
    const status = resp?.status() ?? 0;
    const initialTitle = await page.title().catch(() => "");
    if (
      status === 404 ||
      /\b404\b|not found|страница не найдена/i.test(initialTitle)
    ) {
      return {
        rows: [],
        notFound: true,
        note: `страница «${(initialTitle || `HTTP ${status}`).slice(0, 60)}» (${yandex ? "Яндекс Браузер" : "Chromium"})`,
      };
    }

    const waitSel =
      source === "ЕИС"
        ? ".search-registry-entry-block"
        : ".purch-reestr-tbl-div, .element-in-one-string, .es-el-name, table td a[href*='purchase' i], table td a[href*='auction' i], table td a[href*='trade' i], input[type='search'], #searchInput";

    await page.waitForSelector(waitSel, { timeout: 12000 }).catch(() => {});
    if (source === "Сбербанк-АСТ") {
      await page.waitForTimeout(1500);
    }

    const collected = new Map<string, Item>();
    const collectHtml = (html: string) => {
      for (const item of parse(html, source, page.url() || url)) {
        collected.set(key(item), item);
      }
    };

    const html = await page.content();
    if (/captcha|я не робот|подозрительная активность/i.test(html)) {
      throw Error("Площадка запросила CAPTCHA");
    }
    collectHtml(html);

    // On Sberbank-AST UTP try in-page search box for the user's primary keywords inside the same session
    if (source === "Сбербанк-АСТ" && searchTerms.length) {
      const searchSel =
        'input[type="search"]:visible, input[placeholder*="наименован" i]:visible, input[placeholder*="поиск" i]:visible, #searchInput:visible, input[name*="search" i]:visible';
      for (const term of searchTerms.slice(0, 3)) {
        try {
          const input = page.locator(searchSel).first();
          if ((await input.count()) === 0) break;
          await input.fill(term, { timeout: 4000 });
          await input.press("Enter");
          const findBtn = page
            .locator('button:has-text("Найти"), input[type="submit"][value*="Найти" i], a:has-text("Найти")')
            .first();
          if ((await findBtn.count()) > 0) {
            await findBtn.click({ timeout: 3000 }).catch(() => {});
          }
          await page.waitForTimeout(2500);
          collectHtml(await page.content());
        } catch {
          break;
        }
      }
    }

    const rows = [...collected.values()];
    if (!rows.length) {
      const title = await page.title().catch(() => initialTitle);
      return {
        rows,
        note: title
          ? `страница «${title.slice(0, 60)}» (${yandex ? "Яндекс Браузер" : "Chromium"})`
          : undefined,
      };
    }
    return { rows };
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
      const title = String(x.object_info);
      const decodedRegion =
        regionNameFromCode(String(x.region || "")) || inferRegion(title);
      return {
        source: sourceName,
        id: regNum,
        title,
        price: Number(x.max_price) || 0,
        law: lawLabel,
        region: decodedRegion,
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
  regCode = "",
): Promise<Item[]> {
  const api = process.env.GOSPLAN_API_KEY;
  const endpoint = law === "223-ФЗ" ? "fz223" : "fz44";
  const q = encodeURIComponent(term);
  const regParam = regCode ? `&region=${encodeURIComponent(regCode)}` : "";
  const url = `https://${api ? "v2" : "v2test"}.gosplan.info/${endpoint}/purchases?stage=1&limit=50&skip=${(page - 1) * 50}&object_info=${q}${regParam}`;
  const headers: Record<string, string> = api ? { apikey: api } : {};
  try {
    const body = await get(url, headers);
    return fromGosplan(body, sourceName, law);
  } catch (err) {
    if (/HTTP 429/.test(String(err))) {
      await new Promise((r) => setTimeout(r, 2000));
      const body = await get(url, headers);
      return fromGosplan(body, sourceName, law);
    }
    throw err;
  }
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
  let diagNote = "";
  const queries = [...new Set(terms)].slice(0, 20);
  const base = "https://" + sites[source];
  const work: string[] = [];

  const singleRegion = s.regions.length === 1 ? s.regions[0] : "";
  const singleRegionCode = singleRegion ? regionCode(singleRegion) : "";
  const singleRegionHint = singleRegion ? regionSearchHint(singleRegion) : "";

  if (
    source === "РосТендер" &&
    !explicit &&
    !s.categories.length &&
    !singleRegion
  ) {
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
          if (done > 0 && !process.env.GOSPLAN_API_KEY) {
            await new Promise((r) => setTimeout(r, 1500));
          }
          rows = await fetchGosplan(
            term,
            page,
            source,
            "44-ФЗ",
            singleRegionCode,
          );
        } else {
          const eisTerm =
            singleRegionHint &&
            !term.toLowerCase().includes(singleRegionHint.toLowerCase().slice(0, 5))
              ? `${term} ${singleRegionHint}`
              : term;
          const rtExtQuery =
            singleRegionHint &&
            !term.toLowerCase().includes(singleRegionHint.toLowerCase().slice(0, 5))
              ? `${term} ${singleRegionHint}`
              : term;
          const url =
            source === "РосТендер"
              ? base +
                "/" +
                (term.startsWith("category/")
                  ? `${term}${page > 1 ? "?page=" + page : ""}`
                  : `extsearch?keywords=${encodeURIComponent(rtExtQuery)}${page > 1 ? "&page=" + page : ""}`)
              : source === "ЕИС"
                ? `${base}?searchString=${encodeURIComponent(eisTerm)}&pageNumber=${page}&recordsPerPage=_50&af=on`
                : source === "B2B-Center"
                  ? `${base}?f_keyword=${q}&from=${(page - 1) * 20}`
                  : base;

          if (source === "Сбербанк-АСТ") {
            const searchTerms =
              explicit || s.categories.length
                ? queries.slice(0, 3)
                : ["кадастр", "геодез"];
            let lastNote = "";
            for (const candidateUrl of SBERBANK_URLS) {
              const res = await browser(source, candidateUrl, searchTerms);
              if (res.note) lastNote = res.note;
              if (res.rows.length) {
                rows = res.rows;
                diagNote = "";
                break;
              }
              if (!res.notFound) {
                diagNote = lastNote;
                break;
              }
            }
            if (!rows.length && lastNote) diagNote = lastNote;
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
                const res = await browser(source, url);
                rows = res.rows;
                if (res.note) diagNote = res.note;
                if (rows.length) primaryError = null;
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
                rows = await fetchGosplan(
                  term,
                  page,
                  "ЕИС",
                  "44-ФЗ",
                  singleRegionCode,
                );
                if (rows.length) {
                  usedFallback = true;
                  primaryError = null;
                }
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
              matchRegion(
                `${regionNameFromCode(x.region)} ${x.region} ${x.title}`,
                a,
              ),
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
        ? `Карточки не найдены${diagNote ? ` (${diagNote})` : " — проверьте выдачу"}`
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
