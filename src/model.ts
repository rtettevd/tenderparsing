export type Item = {
  id: string;
  title: string;
  region: string;
  source: string;
  law: string;
  price: number;
  end: string;
  date: string;
  url: string;
  status?: string;
};

export const workStatusList = [
  "Новая",
  "В работе",
  "Подана",
  "Пропуск",
] as const;

export type WorkStatus = (typeof workStatusList)[number] | "";

export type PlatformCategory =
  | "Автосбор"
  | "Федеральные и крупные ЭТП"
  | "Коммерческие и B2B"
  | "Агрегаторы и малые закупки";

export type PlatformInfo = {
  name: string;
  host: string;
  category: PlatformCategory;
  mode: "auto" | "fallback" | "manual";
  access: string;
  search?: (encodedQuery: string) => string;
};

export const platformCatalog: PlatformInfo[] = [
  {
    name: "РосТендер",
    host: "rostender.info",
    category: "Автосбор",
    mode: "auto",
    access: "HTML-выдача, работает напрямую без браузера",
    search: (q) => `https://rostender.info/extsearch?keywords=${q}`,
  },
  {
    name: "B2B-Center",
    host: "www.b2b-center.ru/market/",
    category: "Автосбор",
    mode: "auto",
    access: "HTML-выдача, поиск по ключевым словам",
    search: (q) => `https://www.b2b-center.ru/market/?f_keyword=${q}`,
  },
  {
    name: "ЕИС",
    host: "zakupki.gov.ru/epz/order/extendedsearch/results.html",
    category: "Автосбор",
    mode: "auto",
    access: "HTTP + Playwright (Яндекс Браузер / сертификаты Минцифры) и резерв через ГосПлан API",
    search: (q) =>
      `https://zakupki.gov.ru/epz/order/extendedsearch/results.html?searchString=${q}&af=on`,
  },
  {
    name: "Портал поставщиков",
    host: "zakupki.mos.ru/purchase/list",
    category: "Автосбор",
    mode: "auto",
    access: "Публичный JSON API (отдаёт официальный статус процедуры)",
    search: (q) => `https://zakupki.mos.ru/purchase/list?search=${q}`,
  },
  {
    name: "Сбербанк-АСТ",
    host: "utp.sberbank-ast.ru/Main/List/UnitedPurchaseListNew",
    category: "Автосбор",
    mode: "auto",
    access: "УТП Сбербанк-АСТ: Playwright / Яндекс Браузер на ПК в РФ (резерв по зеркалам реестра)",
    search: () => "https://utp.sberbank-ast.ru/Main/List/UnitedPurchaseListNew",
  },
  {
    name: "ГосПлан",
    host: "gosplan.info",
    category: "Автосбор",
    mode: "fallback",
    access: "JSON API (44-ФЗ и 223-ФЗ): тестовый шлюз с лимитами или ключ GOSPLAN_API_KEY",
    search: () => "https://gosplan.info",
  },
  {
    name: "РТС-тендер",
    host: "www.rts-tender.ru",
    category: "Федеральные и крупные ЭТП",
    mode: "manual",
    access: "Федеральная ЭТП (44-ФЗ, 223-ФЗ, имущество). Открытого бесплатного API для массового сбора нет",
    search: (q) => `https://www.rts-tender.ru/poisk/poisk-44-fz/?search=${q}`,
  },
  {
    name: "Росэлторг",
    host: "www.roseltorg.ru/procedures/search",
    category: "Федеральные и крупные ЭТП",
    mode: "manual",
    access: "Федеральная ЭТП (44-ФЗ, 223-ФЗ, Ростех, Россети). Сильная защита от ботов, поиск на сайте",
    search: (q) => `https://www.roseltorg.ru/procedures/search?query_field=${q}`,
  },
  {
    name: "ТЭК-Торг",
    host: "www.tektorg.ru",
    category: "Федеральные и крупные ЭТП",
    mode: "manual",
    access: "Федеральная и корпоративная ЭТП (Роснефть, секция 44-ФЗ). API по договору",
    search: (q) => `https://www.tektorg.ru/procedures?q=${q}`,
  },
  {
    name: "ЭТП ГПБ",
    host: "etpgpb.ru",
    category: "Федеральные и крупные ЭТП",
    mode: "manual",
    access: "ЭТП Газпромбанка (44-ФЗ, 223-ФЗ, группа Газпром). Интеграция для участников",
    search: (q) => `https://etpgpb.ru/procedures/?search=${q}`,
  },
  {
    name: "РАД",
    host: "lot-online.ru",
    category: "Федеральные и крупные ЭТП",
    mode: "manual",
    access: "Российский аукционный дом (44-ФЗ, имущественные и коммерческие торги)",
    search: () => "https://lot-online.ru",
  },
  {
    name: "ЗаказРФ",
    host: "etp.zakazrf.ru",
    category: "Федеральные и крупные ЭТП",
    mode: "manual",
    access: "АГЗРТ — федеральная ЭТП по 44-ФЗ и 223-ФЗ",
    search: () => "https://etp.zakazrf.ru",
  },
  {
    name: "НЭП",
    host: "etp-ets.ru",
    category: "Федеральные и крупные ЭТП",
    mode: "manual",
    access: "Национальная электронная площадка (44-ФЗ, группа Фабрикант)",
    search: () => "https://etp-ets.ru",
  },
  {
    name: "Фабрикант",
    host: "www.fabrikant.ru",
    category: "Коммерческие и B2B",
    mode: "manual",
    access: "Коммерческие и корпоративные торги. Для автовыгрузки требуется коммерческий доступ",
    search: (q) => `https://www.fabrikant.ru/trades/corporate/Search/?query=${q}`,
  },
  {
    name: "OTC.ru",
    host: "otc.ru",
    category: "Коммерческие и B2B",
    mode: "manual",
    access: "Корпоративные и малые закупки; открытый поиск на сайте, API по подписке",
    search: (q) => `https://otc.ru/tenders?search=${q}`,
  },
  {
    name: "Bidzaar",
    host: "bidzaar.com",
    category: "Коммерческие и B2B",
    mode: "manual",
    access: "B2B-площадка частных компаний; поиск процедур доступен в браузере",
    search: () => "https://bidzaar.com",
  },
  {
    name: "ЭТП «Регион»",
    host: "etp-region.ru",
    category: "Коммерческие и B2B",
    mode: "manual",
    access: "Региональные коммерческие закупки и имущественные торги",
    search: () => "https://etp-region.ru",
  },
  {
    name: "ЭТП РЖД",
    host: "etp.comita.ru",
    category: "Коммерческие и B2B",
    mode: "manual",
    access: "Отраслевые закупки; часть процедур требует регистрации",
    search: () => "https://etp.comita.ru",
  },
  {
    name: "АСТ ГОЗ",
    host: "astgoz.ru",
    category: "Коммерческие и B2B",
    mode: "manual",
    access: "Закрытые торги по гособоронзаказу (только защищённый контур и ЭП)",
    search: () => "https://astgoz.ru",
  },
  {
    name: "Контур.Закупки",
    host: "zakupki.kontur.ru",
    category: "Агрегаторы и малые закупки",
    mode: "manual",
    access: "Коммерческий агрегатор с фильтрами и REST API по платному тарифу",
    search: (q) => `https://zakupki.kontur.ru/search?q=${q}`,
  },
  {
    name: "Тендерплан",
    host: "tenderplan.ru",
    category: "Агрегаторы и малые закупки",
    mode: "manual",
    access: "Агрегатор закупок и CRM для тендеров; API доступно по подписке",
    search: () => "https://tenderplan.ru",
  },
  {
    name: "ТендерГуру",
    host: "www.tenderguru.ru",
    category: "Агрегаторы и малые закупки",
    mode: "manual",
    access: "Агрегатор и рассылки по закупкам (платный доступ)",
    search: () => "https://www.tenderguru.ru",
  },
  {
    name: "СБИС Торги",
    host: "saby.ru/tenders",
    category: "Агрегаторы и малые закупки",
    mode: "manual",
    access: "Агрегатор Saby с аналитикой заказчиков; требуется лицензия для API",
    search: () => "https://saby.ru/tenders",
  },
  {
    name: "ЕАТ «Берёзка»",
    host: "agregatoreat.ru",
    category: "Агрегаторы и малые закупки",
    mode: "manual",
    access: "Единый агрегатор торговли — малые закупки по п. 4 и 5 ст. 93 44-ФЗ",
    search: () => "https://agregatoreat.ru",
  },
  {
    name: "Коммерсантъ Картотека",
    host: "www.kartoteka.ru",
    category: "Агрегаторы и малые закупки",
    mode: "manual",
    access: "Сведения о банкротствах и торгах (поиск в браузере)",
    search: () => "https://www.kartoteka.ru",
  },
];

export const sites: Record<string, string> = Object.fromEntries(
  platformCatalog.map((p) => [p.name, p.host]),
);

export const automatic = platformCatalog
  .filter((p) => p.mode !== "manual")
  .map((p) => p.name);

export const defaults = {
  groups: {
    "Кадастровые работы":
      "кадастр, межев, технического плана, технических планов, землеустро",
    Геодезия: "геодез, топограф, съемк, съёмк, картограф",
    "Инженерные изыскания": "изыскан, геолог, геотех",
    Проектирование: "проектн, проектир",
    Строительство: "строительств, ремонт, реконструкц",
    Благоустройство: "благоустрой, озеленен",
    "IT и связь": "программного обеспечения, информационных систем, связи",
    Поставки: "поставка, поставку",
  } as Record<string, string>,
  regions: [] as string[],
  categories: [] as string[],
  enabled: automatic,
  words: "",
  exclude: "",
  time: "09:00",
  daily: false,
  pages: 1,
  eisFallbackGosplan: true,
};

export type Settings = typeof defaults;

export const split = (s: string) =>
  s
    .toLowerCase()
    .split(/[,;\n]/)
    .map((a) => a.trim())
    .filter(Boolean);

const stems: Record<string, string> = {
  геодезия: "геодез",
  "кадастровые работы": "кадастр",
  межевание: "межев",
  "топографическая съемка": "топограф",
  "инженерные изыскания": "изыскан",
  строительство: "строительств",
  проектирование: "проектир",
};

export const match = (s: string, k: string) => {
  const text = s.toLowerCase().replaceAll("ё", "е");
  return split(k).some((w) => {
    const word = w.replaceAll("ё", "е");
    return text.includes(stems[word] || word);
  });
};

export const key = (x: Item) => x.source + ":" + x.id;

export type Log = {
  at: string;
  source: string;
  message: string;
  count: number;
  ok: boolean;
};

export function stageTone(
  status?: string,
): "open" | "review" | "closed" | "cancel" | "" {
  if (!status) return "";
  const s = status.toLowerCase();
  if (/отмен|не состо|признан|аннул|отказ/.test(s)) return "cancel";
  if (/заверш|провед|архив|исполн|подписан|закрыт/.test(s)) return "closed";
  if (/комисси|рассмотр|оценк|подведен|итог/.test(s)) return "review";
  if (/подач|при[её]м|опубликов|актив|открыт|идёт|идет/.test(s)) return "open";
  return "";
}

export function workTone(
  status?: WorkStatus,
): "open" | "review" | "closed" | "cancel" | "" {
  if (status === "Подана") return "open";
  if (status === "В работе") return "review";
  if (status === "Пропуск") return "closed";
  return "";
}
