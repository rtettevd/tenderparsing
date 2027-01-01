import { chromium } from "playwright-core";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import tls from "node:tls";
import { parse, date } from "./parse.ts";
import { defaults, sites, split, match, key, parseOkpd2 } from "./model.ts";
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

const BROWSER_WAIT_SELECTORS: Record<string, string> = {
  ЕИС: ".search-registry-entry-block",
  "Сбербанк-АСТ":
    ".purch-reestr-tbl-div, .element-in-one-string, .es-el-name, table td a[href*='purchase' i], table td a[href*='auction' i], table td a[href*='trade' i], input[type='search'], #searchInput",
  "РТС-тендер":
    ".card-item, .search-results__item, .tender-item, [class*='procedure-card'], a[href*='regNumber' i], a[href*='/tender' i]",
  Росэлторг:
    ".search-results__item, .search-form-table__row, .procedure-card, a[href*='/procedure/' i]",
  "ТЭК-Торг":
    ".section-procurement__item, .procedure-item, .tender-list__item, a[href*='/procedures/' i]",
  "ЭТП ГПБ":
    ".procedure__card, .procedures__item, .procedure-card, a[href*='/procedure/' i], a[href*='/procedures/' i]",
};

function safeDateStr(val: unknown): string {
  const s = String(val ?? "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return date(s);
}

function scalarText(
  val: unknown,
  preferredKeys: string[] = ["name", "fullName", "title", "label", "text", "value", "code"],
): string {
  if (val === undefined || val === null) return "";
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return String(val).trim();
  }
  if (typeof val === "object" && !Array.isArray(val)) {
    const obj = val as Record<string, unknown>;
    for (const k of preferredKeys) {
      const v = obj[k];
      if (typeof v === "string" || typeof v === "number") {
        const s = String(v).trim();
        if (s) return s;
      }
    }
  }
  return "";
}

function safePriceNum(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  const s = scalarText(val, ["value", "amount", "sum", "price"])
    .replace(/[\s\u00a0]/g, "")
    .replace(",", ".");
  const m = s.match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) || 0 : 0;
}

export function extractItemsFromJson(
  payload: unknown,
  source: string,
  baseUrl: string,
): Item[] {
  const out = new Map<string, Item>();
  const visited = new Set<unknown>();
  const nonTenderUrlRe =
    /\/(?:news|help|faq|about|contacts|privacy|terms|login|auth|register|tariffs|docs)(?:[/?#]|$)/i;
  const tenderUrlRe =
    /(?:procedure|procedures|tender|tenders|purchase|purchases|notice|lot|auction|regNumber)/i;

  const pick = (obj: Record<string, unknown>, keys: string[]): unknown => {
    for (const k of keys) {
      const v = obj[k];
      if (v !== undefined && v !== null && v !== "") return v;
    }
    return undefined;
  };

  const tryObject = (obj: Record<string, unknown>): boolean => {
    const rawId = pick(obj, [
      "regNumber",
      "purchase_number",
      "purchaseNumber",
      "registryNumber",
      "procedureNumber",
      "noticeNumber",
      "number",
      "code",
      "lotId",
      "id",
    ]);
    const rawTitle = pick(obj, [
      "object_info",
      "purchaseName",
      "procedureName",
      "lotName",
      "subject",
      "title",
      "name",
      "description",
    ]);
    const id = scalarText(rawId, ["value", "number", "code", "id"]);
    const title = scalarText(rawTitle, ["name", "title", "text", "value"])
      .replace(/\s+/g, " ")
      .trim();
    if (!id || !title || title.length < 8 || id.length < 3 || id.length > 48) {
      return false;
    }

    const rawPrice = pick(obj, [
      "max_price",
      "maxPrice",
      "startPrice",
      "initialPrice",
      "price",
      "sum",
      "nmck",
      "amount",
    ]);
    const rawEnd = pick(obj, [
      "collecting_finished_at",
      "endDate",
      "dateEnd",
      "dateTo",
      "submissionEndDate",
      "applicationEndDate",
      "finishDate",
      "deadline",
    ]);
    const rawDate = pick(obj, [
      "publish_date",
      "publishDate",
      "beginDate",
      "dateStart",
      "dateFrom",
      "startDate",
      "createdAt",
      "publishedAt",
    ]);
    const rawUrl = scalarText(pick(obj, ["url", "link", "href", "eisUrl", "cardUrl"]));
    if (rawUrl && nonTenderUrlRe.test(rawUrl)) return false;

    const rawStatus = pick(obj, [
      "stage_name",
      "status_name",
      "stateName",
      "statusName",
      "stageName",
      "status",
      "state",
    ]);
    const rawRegion = pick(obj, [
      "regionName",
      "region_name",
      "region",
      "deliveryPlace",
      "place",
      "address",
    ]);
    const rawLaw = pick(obj, [
      "federalLawName",
      "law",
      "fz",
      "sectionName",
      "section",
      "type",
    ]);

    // Require strong procurement signal so news, banners, and dictionaries are never imported
    const hasProcurementSignal =
      rawPrice !== undefined ||
      rawEnd !== undefined ||
      /^\d{10,20}$/.test(id) ||
      /^(?:SBR|COM|GP|UTP)/i.test(id) ||
      (!!rawUrl && tenderUrlRe.test(rawUrl));
    if (!hasProcurementSignal) return false;

    let url = baseUrl;
    if (rawUrl && /^https?:\/\//i.test(rawUrl)) {
      url = rawUrl.split("#")[0];
    } else if (rawUrl && rawUrl.startsWith("/")) {
      try {
        url = new URL(rawUrl, baseUrl).href.split("#")[0];
      } catch {
        url = baseUrl;
      }
    }

    const customer = scalarText(
      pick(obj, ["customerName", "organizerName", "customer", "organizer"]),
    );
    const regionStr = scalarText(rawRegion, ["name", "fullName", "title", "code"]);
    const region =
      (/^\d{1,2}$/.test(regionStr) ? regionNameFromCode(regionStr) : "") ||
      inferRegion(regionStr) ||
      inferRegion(`${customer} ${title}`) ||
      (regionStr && regionStr.length < 80 ? regionStr : "");

    const lawStr = scalarText(rawLaw, ["name", "title", "code", "value"]);
    const law =
      /^(?:223)$/.test(lawStr) || /(?:^|\D)223\s*-?\s*(?:ФЗ|fz)/i.test(`${lawStr} ${title}`)
        ? "223-ФЗ"
        : /^(?:44)$/.test(lawStr) || /(?:^|\D)44\s*-?\s*(?:ФЗ|fz)/i.test(`${lawStr} ${title}`)
          ? "44-ФЗ"
          : "";
    const status = scalarText(rawStatus, ["name", "title", "label", "text"]);
    const rawOkpd2 = pick(obj, [
      "okpd2",
      "okpd2Code",
      "okpd2_code",
      "okpdCode",
      "okpd",
      "okpd2_codes",
    ]);
    const okpd2Val = Array.isArray(rawOkpd2)
      ? parseOkpd2(rawOkpd2.map((v) => scalarText(v, ["code", "id", "name"])).join(", "))[0] || ""
      : parseOkpd2(scalarText(rawOkpd2, ["code", "value", "name"]))[0] || "";

    const item: Item = {
      id,
      source,
      title: title.slice(0, 320),
      region,
      law,
      price: safePriceNum(rawPrice),
      date: safeDateStr(rawDate),
      end: safeDateStr(rawEnd),
      url,
      ...(status && status.length < 80 && !/^\d+$/.test(status) ? { status } : {}),
      ...(okpd2Val ? { okpd2: okpd2Val } : {}),
    };
    out.set(key(item), item);
    return true;
  };

  const walk = (node: unknown, depth: number) => {
    if (!node || depth > 5 || visited.has(node)) return;
    if (Array.isArray(node)) {
      if (node.length && typeof node[0] === "object" && node[0] !== null) {
        for (const el of node.slice(0, 100)) {
          if (el && typeof el === "object" && !Array.isArray(el)) {
            if (!tryObject(el as Record<string, unknown>) && depth < 4) {
              walk(el, depth + 1);
            }
          }
        }
      }
      return;
    }
    if (typeof node === "object") {
      visited.add(node);
      for (const v of Object.values(node as Record<string, unknown>)) {
        if (v && typeof v === "object") walk(v, depth + 1);
      }
    }
  };

  walk(payload, 0);
  return [...out.values()];
}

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

async function browserBatch(
  source: string,
  urls: string[],
  searchTerms: string[] = [],
  stopOnFirstRows = false,
): Promise<{ rows: Item[]; note?: string; notFound?: boolean; pagesVisited: number }> {
  const yandex = findYandexBrowser();
  const b = await chromium.launch({
    executablePath: yandex,
    timeout: 15000,
    args: [
      "--ignore-certificate-errors",
      "--disable-blink-features=AutomationControlled",
    ],
  });
  const collected = new Map<string, Item>();
  let lastNote = "";
  let allNotFound = urls.length > 0;
  let pagesVisited = 0;
  let activeUrl = urls[0] || "";
  const captureJson =
    source === "РТС-тендер" ||
    source === "Росэлторг" ||
    source === "ТЭК-Торг" ||
    source === "ЭТП ГПБ" ||
    source === "Сбербанк-АСТ";

  const pendingJson: Promise<void>[] = [];
  const allowedHostSuffix = (() => {
    try {
      const h = new URL(urls[0]).hostname.replace(/^www\./, "");
      const parts = h.split(".");
      return parts.length >= 2 ? parts.slice(-2).join(".") : h;
    } catch {
      return "";
    }
  })();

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

    if (captureJson) {
      page.on("response", (res) => {
        if (res.status() !== 200) return;
        const ct = res.headers()["content-type"] || "";
        if (!/json/i.test(ct)) return;
        const rUrl = res.url();
        if (
          allowedHostSuffix &&
          !rUrl.toLowerCase().includes(allowedHostSuffix.toLowerCase())
        ) {
          return;
        }
        if (
          !/(?:search|procedure|purchase|tender|notice|lot|list|filter|query)/i.test(
            rUrl,
          )
        ) {
          return;
        }
        const pageUrlAtRequest = activeUrl || rUrl;
        const task = res
          .json()
          .then((json) => {
            for (const item of extractItemsFromJson(json, source, pageUrlAtRequest)) {
              collected.set(key(item), item);
            }
          })
          .catch(() => {
            // Ignore non-JSON or aborted responses
          });
        pendingJson.push(task);
      });
    }

    const flushJson = async () => {
      if (!pendingJson.length) return;
      const batch = pendingJson.splice(0, pendingJson.length);
      await Promise.allSettled(batch);
    };

    const collectHtml = (html: string, fallbackUrl: string) => {
      for (const item of parse(html, source, page.url() || fallbackUrl)) {
        collected.set(key(item), item);
      }
    };

    const waitSel =
      BROWSER_WAIT_SELECTORS[source] || "article, table td a[href], [class*='procedure']";

    for (const url of urls) {
      activeUrl = url;
      const beforeCount = collected.size;
      const resp = await page.goto(url, {
        timeout: 22000,
        waitUntil: "domcontentloaded",
      });
      pagesVisited++;
      const status = resp?.status() ?? 0;
      const initialTitle = await page.title().catch(() => "");
      if (
        status === 404 ||
        /\b404\b|not found|страница не найдена/i.test(initialTitle)
      ) {
        lastNote = `страница «${(initialTitle || `HTTP ${status}`).slice(0, 60)}» (${yandex ? "Яндекс Браузер" : "Chromium"})`;
        continue;
      }
      allNotFound = false;

      if (
        status === 403 ||
        /\b403\b|access denied|доступ запрещ/i.test(initialTitle)
      ) {
        await flushJson();
        if (!collected.size) throw Error("HTTP 403");
        break;
      }

      await page.waitForSelector(waitSel, { timeout: 12000 }).catch(() => {});
      if (source !== "ЕИС") {
        await page.waitForTimeout(1800);
      }
      await flushJson();

      const html = await page.content();
      if (/captcha|я не робот|подозрительная активность/i.test(html)) {
        if (!collected.size) throw Error("Площадка запросила CAPTCHA");
        break;
      }
      collectHtml(html, url);

      // On Sberbank-AST UTP try in-page search box for the user's primary keywords inside the same session
      if (source === "Сбербанк-АСТ" && searchTerms.length) {
        const searchSel =
          'input[type="search"]:visible, input[placeholder*="наименован" i]:visible, input[placeholder*="поиск" i]:visible, #searchInput:visible, input[name*="search" i]:visible';
        for (const term of searchTerms.slice(0, 3)) {
          try {
            const input = page.locator(searchSel).first();
            if ((await input.count()) === 0) break;
            await input.fill(term, { timeout: 4000 });
            const findBtn = page
              .locator(
                'button:has-text("Найти"):visible, input[type="submit"][value*="Найти" i]:visible, a:has-text("Найти"):visible',
              )
              .first();
            // Trigger either button click OR Enter (never both) to avoid duplicate postback races
            if ((await findBtn.count()) > 0) {
              await findBtn.click({ timeout: 3000 }).catch(() => input.press("Enter"));
            } else {
              await input.press("Enter");
            }
            await page.waitForTimeout(2500);
            await flushJson();
            collectHtml(await page.content(), url);
          } catch {
            break;
          }
        }
      }

      await flushJson();
      if (collected.size === beforeCount) {
        const title = await page.title().catch(() => initialTitle);
        if (title) {
          lastNote = `страница «${title.slice(0, 60)}» (${yandex ? "Яндекс Браузер" : "Chromium"})`;
        }
      } else if (stopOnFirstRows) {
        lastNote = "";
        break;
      }
    }

    await flushJson();
    const rows = [...collected.values()];
    return {
      rows,
      note: rows.length ? undefined : lastNote || undefined,
      notFound: allNotFound && !rows.length,
      pagesVisited,
    };
  } finally {
    await b.close();
  }
}

async function browser(
  source: string,
  url: string,
  searchTerms: string[] = [],
): Promise<{ rows: Item[]; note?: string; notFound?: boolean }> {
  return browserBatch(source, [url], searchTerms, true);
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
      const rawOkpd = x.okpd2 ?? x.okpd2_codes ?? x.okpd;
      const okpd2 = Array.isArray(rawOkpd)
        ? parseOkpd2(rawOkpd.map(String).join(", "))[0] || ""
        : parseOkpd2(String(rawOkpd || ""))[0] || "";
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
        ...(okpd2 ? { okpd2 } : {}),
      };
    });
}

async function fetchGosplan(
  term: string,
  page: number,
  sourceName: string,
  law: "44-ФЗ" | "223-ФЗ" = "44-ФЗ",
  regCode = "",
  okpd2Code = "",
): Promise<Item[]> {
  const api = process.env.GOSPLAN_API_KEY;
  const endpoint = law === "223-ФЗ" ? "fz223" : "fz44";
  const regParam = regCode ? `&region=${encodeURIComponent(regCode)}` : "";
  const queryParam = okpd2Code
    ? `&okpd2=${encodeURIComponent(okpd2Code)}`
    : `&object_info=${encodeURIComponent(term)}`;
  const url = `https://${api ? "v2" : "v2test"}.gosplan.info/${endpoint}/purchases?stage=1&limit=50&skip=${(page - 1) * 50}${queryParam}${regParam}`;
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
  const okpdCodes = parseOkpd2(s.okpd2 || "");
  const isOkpd = s.searchMode === "okpd2" && okpdCodes.length > 0;
  const words = split(s.words);
  const explicit = !isOkpd && words.length > 0;
  const terms = isOkpd
    ? okpdCodes
    : explicit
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
  const queries = [...new Set(terms)].slice(0, isOkpd ? 10 : 20);
  const base = "https://" + sites[source];
  const work: string[] = [];

  const singleRegion = s.regions.length === 1 ? s.regions[0] : "";
  const singleRegionCode = singleRegion ? regionCode(singleRegion) : "";
  const singleRegionHint = singleRegion ? regionSearchHint(singleRegion) : "";

  if (isOkpd && source === "Портал поставщиков") {
    return {
      items: [],
      log: {
        source,
        at: new Date().toISOString(),
        count: 0,
        ok: false,
        message:
          "Открытый API Портала поставщиков не фильтрует по ОКПД2 — переключите режим на «По ключевым словам»",
      },
    };
  }

  if (
    !isOkpd &&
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

  const filterRows = (rows: Item[], queryCode = "") => {
    for (const rawItem of rows) {
      const x: Item =
        queryCode && !rawItem.okpd2 ? { ...rawItem, okpd2: queryCode } : rawItem;
      if (match(x.title, s.exclude)) continue;
      if (!isOkpd) {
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
      }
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
  };

  try {
    if (
      source === "РТС-тендер" ||
      source === "Росэлторг" ||
      source === "ТЭК-Торг" ||
      source === "ЭТП ГПБ"
    ) {
      const batchTerms = queries.slice(0, 4);
      const maxPages = Math.min(Math.max(s.pages, 1), 2);
      const targetUrls: string[] = [];
      for (const term of batchTerms) {
        const qp = encodeURIComponent(term);
        for (let page = 1; page <= maxPages; page++) {
          if (source === "РТС-тендер") {
            targetUrls.push(
              `https://www.rts-tender.ru/poisk/poisk-44-fz/?search=${qp}${page > 1 ? "&page=" + page : ""}`,
            );
            if (page === 1) {
              targetUrls.push(
                `https://www.rts-tender.ru/poisk/poisk-223-fz/?search=${qp}`,
              );
            }
          } else if (source === "Росэлторг") {
            targetUrls.push(
              `https://www.roseltorg.ru/procedures/search?query_field=${qp}${page > 1 ? "&page=" + page : ""}`,
            );
          } else if (source === "ТЭК-Торг") {
            targetUrls.push(
              `https://www.tektorg.ru/procedures?q=${qp}${page > 1 ? "&page=" + page : ""}`,
            );
          } else if (source === "ЭТП ГПБ") {
            targetUrls.push(
              `https://etpgpb.ru/procedures/?search=${qp}${page > 1 ? "&page=" + page : ""}`,
            );
          }
        }
      }

      const fallbackUrls: string[] = [];
      let httpError: unknown = null;
      if (source !== "РТС-тендер") {
        let httpBlocked = false;
        for (const u of targetUrls) {
          if (httpBlocked) {
            fallbackUrls.push(u);
            continue;
          }
          try {
            const parsed = parse(await get(u), source, u);
            if (parsed.length) {
              raw += parsed.length;
              done++;
              filterRows(parsed, isOkpd && batchTerms.length === 1 ? batchTerms[0] : "");
            } else {
              fallbackUrls.push(u);
            }
          } catch (e) {
            httpError = e;
            fallbackUrls.push(u);
            // Stop waiting on remaining HTTP calls if the host is blocking/unreachable
            if (/HTTP 403|HTTP 429|CAPTCHA|timeout|AbortError|ECONNREFUSED|ENOTFOUND|fetch failed|CERT_|SSL|TLS/i.test(String(e))) {
              httpBlocked = true;
            }
          }
        }
      } else {
        fallbackUrls.push(...targetUrls);
      }

      if (fallbackUrls.length) {
        try {
          const res = await browserBatch(source, fallbackUrls, [], false);
          raw += res.rows.length;
          done += res.pagesVisited;
          if (res.note) diagNote = res.note;
          if (res.rows.length) httpError = null;
          filterRows(res.rows, isOkpd && batchTerms.length === 1 ? batchTerms[0] : "");
        } catch (browserErr) {
          if (!raw) throw browserErr || httpError;
          failed = classifyError(browserErr);
        }
      }
      if (!raw && httpError) throw httpError;
    } else {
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
              isOkpd ? term : "",
            );
          } else {
            const eisTerm =
              !isOkpd &&
              singleRegionHint &&
              !term.toLowerCase().includes(singleRegionHint.toLowerCase().slice(0, 5))
                ? `${term} ${singleRegionHint}`
                : term;
            // On Rostender, never append region text to an OKPD2 code (causes OR-matching noise)
            const rtExtQuery =
              !isOkpd &&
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
              const searchTerms = isOkpd
                ? queries.slice(0, 3)
                : explicit || s.categories.length
                  ? queries.slice(0, 3)
                  : ["кадастр", "геодез"];
              const res = await browserBatch(source, SBERBANK_URLS, searchTerms, true);
              rows = res.rows;
              if (res.note) diagNote = res.note;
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
                    isOkpd ? term : "",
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
          filterRows(rows, isOkpd ? term : "");
          if (!rows.length || source === "Сбербанк-АСТ") break;
        }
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
    isOkpd ? `ОКПД2: ${queries.slice(0, 3).join(", ")}` : "",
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
