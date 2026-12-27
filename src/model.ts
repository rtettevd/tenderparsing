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
};
export const sites: Record<string, string> = {
  РосТендер: "rostender.info",
  "B2B-Center": "www.b2b-center.ru/market/",
  ЕИС: "zakupki.gov.ru/epz/order/extendedsearch/results.html",
  "Портал поставщиков": "zakupki.mos.ru/purchase/list",
  "Сбербанк-АСТ": "www.sberbank-ast.ru/purchaseList.aspx",
  ГосПлан: "gosplan.info",
  "РТС-тендер": "www.rts-tender.ru",
  Росэлторг: "www.roseltorg.ru/procedures/search",
  "ТЭК-Торг": "www.tektorg.ru",
  "ЭТП ГПБ": "etpgpb.ru",
  Фабрикант: "www.fabrikant.ru",
  ЗаказРФ: "etp.zakazrf.ru",
  РАД: "lot-online.ru",
  "Контур.Закупки": "zakupki.kontur.ru",
  Тендерплан: "tenderplan.ru",
  ТендерГуру: "www.tenderguru.ru",
  "Коммерсантъ Картотека": "www.kartoteka.ru",
  "ЭТП РЖД": "etp.comita.ru",
};
export const automatic = Object.keys(sites).slice(0, 6);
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
