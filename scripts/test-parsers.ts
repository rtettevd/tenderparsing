import assert from "node:assert/strict";
import { parse } from "../src/parse.ts";
import { fromMos, fromGosplan, classifyError, collect } from "../src/collect.ts";
import { stageTone, defaults, parseOkpd2, matchOkpd2 } from "../src/model.ts";

// 1. EIS fixture: tests date label pairing (Размещено / Обновлено / Окончание), status, 44-ФЗ & 223-ФЗ, fallback links
const eisHtml = `
<div class="search-registry-entry-block">
  <div class="registry-entry__header-top__title">44-ФЗ Электронный аукцион</div>
  <div class="registry-entry__header-mid__number">
    <a href="/epz/order/notice/ea20/view/common-info.html?regNumber=0123456789012345678">№ 0123456789012345678</a>
  </div>
  <div class="registry-entry__header-mid__title">Подача заявок</div>
  <div class="registry-entry__body-value">Выполнение кадастровых работ по межеванию земельных участков</div>
  <div class="registry-entry__region">Иркутская область</div>
  <div class="price-block__value">1 250 500,50 ₽</div>
  <div class="data-block">
    <div class="data-block__title">Размещено</div>
    <div class="data-block__value">20.12.2026</div>
    <div class="data-block__title">Обновлено</div>
    <div class="data-block__value">22.12.2026</div>
    <div class="data-block__title">Окончание подачи заявок</div>
    <div class="data-block__value">15.01.2027</div>
  </div>
</div>
<div class="search-registry-entry-block">
  <div class="registry-entry__header-top__title">223-ФЗ Запрос котировок</div>
  <div class="registry-entry__header-mid__number">
    <a href="/epz/order/notice/notice223/common-info.html?regNumber=32600012345">№ 32600012345</a>
  </div>
  <div class="registry-entry__header-mid__title">Работа комиссии</div>
  <div class="registry-entry__body-value">Инженерно-геодезические изыскания для объекта</div>
  <div class="registry-entry__region">Новосибирская область</div>
  <div class="price-block__value">480 000 ₽</div>
  <div class="data-block">
    <div class="data-block__title">Размещено</div>
    <div class="data-block__value">10.12.2026</div>
    <div class="data-block__title">Окончание подачи заявок</div>
    <div class="data-block__value">25.12.2026</div>
  </div>
</div>
`;

const eisRows = parse(
  eisHtml,
  "ЕИС",
  "https://zakupki.gov.ru/epz/order/extendedsearch/results.html",
);
assert.equal(eisRows.length, 2, "EIS should parse 2 cards");
assert.equal(eisRows[0].id, "0123456789012345678");
assert.equal(eisRows[0].law, "44-ФЗ");
assert.equal(eisRows[0].status, "Подача заявок");
assert.equal(eisRows[0].date, "2026-12-20");
assert.equal(eisRows[0].end, "2027-01-15");
assert.equal(eisRows[0].price, 1250500.5);
assert.equal(stageTone(eisRows[0].status), "open");
assert.equal(eisRows[1].law, "223-ФЗ");
assert.equal(eisRows[1].status, "Работа комиссии");
assert.equal(stageTone(eisRows[1].status), "review");

// 2. Sberbank-AST fixture: tests header skipping, non-mutating sort, status/region/law extraction, alternate link patterns
const sberHtml = `
<table>
  <thead>
    <tr><th>Номер</th><th>Наименование</th><th>Статус</th><th>Цена</th><th>Даты</th></tr>
  </thead>
  <tbody>
    <tr>
      <td><a href="/purchase/view?id=998877665544332211">998877665544332211</a></td>
      <td>Выполнение топографической съемки и подготовка технического плана (44-ФЗ)</td>
      <td>Республика Татарстан</td>
      <td>Подача заявок</td>
      <td>350 000,00 руб.</td>
      <td>21.12.2026 — 12.01.2027</td>
    </tr>
    <tr>
      <td><a href="/auction/card/77441122">UTP-123456</a></td>
      <td>Комплексные кадастровые работы для нужд муниципалитета</td>
      <td>Краснодарский край</td>
      <td>Закупка завершена</td>
      <td>920 000 ₽</td>
      <td>01.12.2026 / 18.12.2026</td>
    </tr>
  </tbody>
</table>
`;

const sberRows = parse(
  sberHtml,
  "Сбербанк-АСТ",
  "https://utp.sberbank-ast.ru/Main/List/UnitedPurchaseListNew",
);
assert.equal(sberRows.length, 2, "Sberbank-AST should parse 2 rows");
assert.equal(sberRows[0].id, "998877665544332211");
assert.equal(sberRows[0].law, "44-ФЗ");
assert.equal(sberRows[0].status, "Подача заявок");
assert.equal(sberRows[0].region, "Республика Татарстан");
assert.equal(sberRows[0].price, 350000);
assert.equal(sberRows[0].date, "2026-12-21");
assert.equal(sberRows[0].end, "2027-01-12");
assert.equal(sberRows[1].id, "77441122");
assert.equal(sberRows[1].status, "Закупка завершена");
assert.equal(stageTone(sberRows[1].status), "closed");

// 2b. Sberbank-AST modern div-card layout (.purch-reestr-tbl-div) with SBR code & inferred region
const sberDivHtml = `
<div class="purch-reestr-tbl-div">
  <div class="es-el-code-term">SBR012-2600004567</div>
  <div class="es-el-name"><a href="/Trade/NBT/PurchaseView/123456">Инженерно-геодезические изыскания г. Тюмень (223-ФЗ)</a></div>
  <div class="es-el-amount">875 000,00 ₽</div>
  <div class="es-el-status">Подача заявок</div>
  <div class="es-el-date">24.12.2026 — 19.01.2027</div>
</div>
`;
const sberDivRows = parse(
  sberDivHtml,
  "Сбербанк-АСТ",
  "https://utp.sberbank-ast.ru/Trade/List/PurchaseList",
);
assert.equal(sberDivRows.length, 1, "Sberbank-AST div layout should parse 1 card");
assert.equal(sberDivRows[0].id, "SBR012-2600004567");
assert.equal(sberDivRows[0].status, "Подача заявок");
assert.equal(sberDivRows[0].price, 875000);
assert.equal(sberDivRows[0].region, "Тюменская область");
assert.equal(sberDivRows[0].date, "2026-12-24");
assert.equal(sberDivRows[0].end, "2027-01-19");

// 3. B2B-Center fixture
const b2bHtml = `
<div class="panel-procedure">
  <a class="panel-procedure__number-link" href="/market/procedure/1234567">№ 1234567</a>
  <div class="panel-procedure__dscr-main">Геодезическое сопровождение строительства</div>
  <div class="panel-procedure__status">Прием заявок</div>
  <div class="cds-text-content-secondary">20.12.2026</div>
  <span class="cds-font-weight-bold cds-mr-xs">Москва</span>
  <div>Цена: 640 000 ₽ · до 18.01.2027</div>
</div>
`;
const b2bRows = parse(b2bHtml, "B2B-Center", "https://www.b2b-center.ru/market/");
assert.equal(b2bRows.length, 1);
assert.equal(b2bRows[0].status, "Прием заявок");
assert.equal(b2bRows[0].price, 640000);

// 4. Rostender fixture
const rostenderHtml = `
<article class="tender-row" id="97801423">
  <a class="description" href="/region/krasnodar/97801423">Кадастровые работы охранных зон</a>
  <a class="tender__region-link">Краснодарский край</a>
  <span class="tender__date-start">26.12.2026</span>
  <span class="tender__date-end">13.01.2027</span>
  <span class="starting-price__price">215 000 ₽</span>
  <span class="b-44">44-ФЗ</span>
</article>
`;
const rtRows = parse(rostenderHtml, "РосТендер", "https://rostender.info");
assert.equal(rtRows.length, 1);
assert.equal(rtRows[0].id, "97801423");
assert.equal(rtRows[0].law, "44-ФЗ");
assert.equal(rtRows[0].end, "2027-01-13");

// 5. Mos Portal JSON API
const mosJson = JSON.stringify({
  items: [
    {
      auctionId: 9258621,
      number: "9258621",
      name: "Составление сводного кадастра отходов",
      regionName: "г Москва",
      startPrice: 43200,
      beginDate: "22.02.2026 09:21:13",
      endDate: "28.02.2026 16:55:41",
      federalLawName: "44-ФЗ",
      stateName: "Проведена",
    },
  ],
});
const mosRows = fromMos(mosJson);
assert.equal(mosRows.length, 1);
assert.equal(mosRows[0].status, "Проведена");
assert.equal(mosRows[0].region, "Москва");
assert.equal(stageTone(mosRows[0].status), "closed");

// 6. GosPlan API JSON
const gpJson = JSON.stringify([
  {
    purchase_number: "0123456789000001234",
    object_info: "Выполнение межевания и кадастровых работ",
    max_price: 510000,
    region: "77",
    publish_date: "2026-12-20T09:00:00Z",
    collecting_finished_at: "2027-01-11T10:00:00Z",
    stage: 1,
  },
]);
const gpRows = fromGosplan(gpJson, "ЕИС", "44-ФЗ");
assert.equal(gpRows.length, 1);
assert.equal(gpRows[0].source, "ЕИС");
assert.equal(gpRows[0].status, "Подача заявок");
assert.equal(stageTone(gpRows[0].status), "open");

// 7. Error classifier + bundled Russian CA verification
import { russianCALoaded } from "../src/collect.ts";
import { inferRegion, matchRegion, regionNameFromCode } from "../src/regions.ts";
assert.equal(russianCALoaded, true, "Bundled Russian Минцифры CA bundle should load");
assert.match(classifyError(new Error("Request timed out")), /Тайм-аут/);
assert.match(
  classifyError(new Error("UNABLE_TO_VERIFY_LEAF_SIGNATURE")),
  /UNABLE_TO_VERIFY_LEAF_SIGNATURE/,
);
assert.match(classifyError(new Error("HTTP 429")), /429/);

// 8. Region inference & decoding (EIS without .registry-entry__region + GosPlan code 72)
const eisNoRegionHtml = `
<div class="search-registry-entry-block">
  <div class="registry-entry__header-top__title">44-ФЗ Электронный аукцион</div>
  <div class="registry-entry__header-mid__number">
    <a href="/epz/order/notice/ea20/view/common-info.html?regNumber=0167200003426000999">№ 0167200003426000999</a>
  </div>
  <div class="registry-entry__header-mid__title">Подача заявок</div>
  <div class="registry-entry__body-value">Выполнение кадастровых работ по объектам недвижимости</div>
  <div class="registry-entry__body-href"><a>АДМИНИСТРАЦИЯ ГОРОДА ТЮМЕНИ</a></div>
  <div class="price-block__value">410 000 ₽</div>
</div>
`;
const eisNoRegRows = parse(
  eisNoRegionHtml,
  "ЕИС",
  "https://zakupki.gov.ru/epz/order/extendedsearch/results.html",
);
assert.equal(eisNoRegRows.length, 1);
assert.equal(eisNoRegRows[0].region, "Тюменская область");
assert.equal(regionNameFromCode("72"), "Тюменская область");
assert.equal(inferRegion("Работы в г. Тобольск"), "Тюменская область");
assert.equal(matchRegion("г. Тюмень", "Тюменская область"), true);
assert.equal(matchRegion("Тобольск", "Тюменская область"), true);
assert.equal(matchRegion("72", "Тюменская область"), true);
assert.equal(matchRegion("Иркутская область", "Тюменская область"), false);

const gpTyumen = fromGosplan(
  JSON.stringify([
    {
      purchase_number: "0167200003426000555",
      object_info: "Кадастровые работы",
      max_price: 200000,
      region: "72",
      stage: 1,
    },
  ]),
  "ЕИС",
  "44-ФЗ",
);
assert.equal(gpTyumen[0].region, "Тюменская область");

// 9. Newly connected ETPs: RTS-tender, Roseltorg, TEK-Torg, ETP GPB + JSON interceptor extractor
import { extractItemsFromJson } from "../src/collect.ts";

const rtsHtml = `
<article class="card-item">
  <div class="card-item__number">№ 0167200003426001122</div>
  <a class="card-item__title" href="https://zakupki.gov.ru/epz/order/notice/ea20/view/common-info.html?regNumber=0167200003426001122">Кадастровые работы в г. Тюмень (44-ФЗ)</a>
  <div class="card-item__price">540 000 ₽</div>
  <div class="card-item__status">Подача заявок</div>
  <div>Размещено 20.12.2026 · Окончание 18.01.2027</div>
</article>
`;
const rtsRows = parse(rtsHtml, "РТС-тендер", "https://www.rts-tender.ru/poisk/poisk-44-fz/");
assert.equal(rtsRows.length, 1);
assert.equal(rtsRows[0].id, "0167200003426001122");
assert.equal(rtsRows[0].region, "Тюменская область");
assert.equal(rtsRows[0].price, 540000);
assert.equal(rtsRows[0].status, "Подача заявок");

const rosHtml = `
<div class="search-results__item">
  <div class="search-results__lot">32600054321</div>
  <a class="search-results__link" href="/procedure/32600054321"><span class="search-results__subject">Топографическая съемка земельных участков (223-ФЗ)</span></a>
  <div class="search-results__customer">АО «Тюменьэнерго»</div>
  <div class="search-results__sum">1 200 000,00 ₽</div>
  <div class="search-results__status">Приём заявок</div>
  <div class="search-results__time">21.12.2026 — 19.01.2027</div>
</div>
`;
const rosRows = parse(rosHtml, "Росэлторг", "https://www.roseltorg.ru/procedures/search");
assert.equal(rosRows.length, 1);
assert.equal(rosRows[0].id, "32600054321");
assert.equal(rosRows[0].law, "223-ФЗ");
assert.equal(rosRows[0].region, "Тюменская область");
assert.equal(rosRows[0].price, 1200000);

const tekHtml = `
<div class="section-procurement__item">
  <div class="section-procurement__item-numbers">РН26004567</div>
  <a class="section-procurement__item-title" href="/procedures/rn26004567">Инженерно-геодезические изыскания на месторождении</a>
  <div class="section-procurement__item-region">Тюменская область</div>
  <div class="section-procurement__item-price">2 450 000 ₽</div>
  <div class="section-procurement__item-status">Подача заявок</div>
  <div class="section-procurement__item-dateFrom">22.12.2026</div>
  <div class="section-procurement__item-dateTo">25.01.2027</div>
</div>
`;
const tekRows = parse(tekHtml, "ТЭК-Торг", "https://www.tektorg.ru/procedures");
assert.equal(tekRows.length, 1);
assert.equal(tekRows[0].id, "РН26004567");
assert.equal(tekRows[0].region, "Тюменская область");
assert.equal(tekRows[0].price, 2450000);
assert.equal(tekRows[0].end, "2027-01-25");

const gpbHtml = `
<div class="procedure__card">
  <div class="procedure__number">GP889900</div>
  <a class="procedure__title" href="/procedures/GP889900">Межевание и подготовка технических планов (223-ФЗ)</a>
  <div class="procedure__customer">ООО «Газпром трансгаз» г. Тобольск</div>
  <div class="procedure__price">780 000 ₽</div>
  <div class="procedure__status">Подача заявок</div>
  <div>23.12.2026 — 20.01.2027</div>
</div>
`;
const gpbRows = parse(gpbHtml, "ЭТП ГПБ", "https://etpgpb.ru/procedures/");
assert.equal(gpbRows.length, 1);
assert.equal(gpbRows[0].id, "GP889900");
assert.equal(gpbRows[0].region, "Тюменская область");
assert.equal(gpbRows[0].price, 780000);

// Generic JSON extractor test (for SPA XHR interception)
const jsonExtracted = extractItemsFromJson(
  {
    data: {
      items: [
        {
          regNumber: "0167200003426009876",
          purchaseName: "Выполнение кадастровых работ для нужд района",
          maxPrice: 315000,
          region: "72",
          publishDate: "2026-12-20T08:00:00Z",
          endDate: "2027-01-15T12:00:00Z",
          statusName: "Подача заявок",
          fz: "44-ФЗ",
          url: "/procedures/0167200003426009876",
        },
      ],
    },
  },
  "ЭТП ГПБ",
  "https://etpgpb.ru/procedures/",
);
assert.equal(jsonExtracted.length, 1);
assert.equal(jsonExtracted[0].id, "0167200003426009876");
assert.equal(jsonExtracted[0].region, "Тюменская область");
assert.equal(jsonExtracted[0].price, 315000);
assert.equal(jsonExtracted[0].url, "https://etpgpb.ru/procedures/0167200003426009876");

// Generic link-based fallback test (when SPA uses hashed CSS classes)
const hashedHtml = `
<div class="css-1ab2c3">
  <a href="/procedures/77665544">Выполнение топографической съемки территории в г. Ишим</a>
  <span>44-ФЗ · 190 000 ₽ · 21.12.2026 · до 12.01.2027 · Подача заявок</span>
</div>
`;
const hashedRows = parse(hashedHtml, "ТЭК-Торг", "https://www.tektorg.ru/procedures");
assert.equal(hashedRows.length, 1);
assert.equal(hashedRows[0].id, "77665544");
assert.equal(hashedRows[0].region, "Тюменская область");
assert.equal(hashedRows[0].price, 190000);

// 10. Regression tests from parser audit
// 10a. Nested child elements with __item-* must not duplicate cards
const nestedRosHtml = `
<div class="search-results__item">
  <div class="search-results__item-header">
    <a class="search-results__link" href="/procedure/32600099999"><span class="search-results__subject">Кадастровые работы по уточнению границ</span></a>
  </div>
  <div class="search-results__item-body">
    <div class="search-results__lot">32600099999</div>
    <div class="search-results__sum">450\u00a0000,00 ₽</div>
  </div>
</div>
`;
const nestedRosRows = parse(nestedRosHtml, "Росэлторг", "https://www.roseltorg.ru/procedures/search");
assert.equal(nestedRosRows.length, 1, "Nested Roseltorg sub-elements must not duplicate");
assert.equal(nestedRosRows[0].price, 450000);

// 10b. Generic link fallback must ignore /procedures/actual and /news/... links
const navLinksHtml = `
<div>
  <a href="/procedures/actual">Посмотреть все актуальные закупки площадки</a>
  <a href="/news/2026-update">Обновление регламента электронной площадки</a>
</div>
`;
assert.equal(
  parse(navLinksHtml, "ЭТП ГПБ", "https://etpgpb.ru/procedures/").length,
  0,
  "Generic fallback must ignore navigation and news links",
);

// 10c. extractItemsFromJson must unwrap nested objects, recognize bare law="223", and skip news items
const mixedJson = extractItemsFromJson(
  {
    news: [{ id: "101", name: "Новости площадки о новых тарифах", url: "/news/101" }],
    items: [
      {
        id: "32600077777",
        title: "Инженерные изыскания и топосъемка объекта",
        price: { value: "620\u00a0500,00" },
        region: { code: "72", name: "Тюменская область" },
        status: { name: "Подача заявок" },
        law: "223",
        url: "/procedures/32600077777",
      },
    ],
  },
  "ТЭК-Торг",
  "https://www.tektorg.ru/procedures",
);
assert.equal(mixedJson.length, 1, "JSON extractor must skip news and parse nested procedure objects");
assert.equal(mixedJson[0].price, 620500);
assert.equal(mixedJson[0].region, "Тюменская область");
assert.equal(mixedJson[0].status, "Подача заявок");
assert.equal(mixedJson[0].law, "223-ФЗ");

// 10d. NBSP price on B2B-Center and prefix "44-ФЗ" before price
const b2bNbsp = `
<div class="panel-procedure">
  <a class="panel-procedure__number-link" href="/market/procedure/7654321">№ 7654321</a>
  <div class="panel-procedure__dscr-main">Кадастровая съемка участка</div>
  <div class="panel-procedure__status">Подача заявок</div>
  <span class="cds-font-weight-bold cds-mr-xs">Тюменская область</span>
  <div>44-ФЗ · 1\u00a0250\u00a0000 ₽ · до 18.01.2027</div>
</div>
`;
const b2bNbspRows = parse(b2bNbsp, "B2B-Center", "https://www.b2b-center.ru/market/");
assert.equal(b2bNbspRows.length, 1);
assert.equal(b2bNbspRows[0].price, 1250000);

// 11. OKPD2 helpers, extraction, and unsupported-source diagnostic
assert.deepEqual(parseOkpd2("71.12.35.110, 71.12.34.190; 71.12.35.110"), [
  "71.12.35.110",
  "71.12.34.190",
]);
assert.equal(matchOkpd2("71.12.35.110", "71.12.3"), true);
assert.equal(matchOkpd2("71.12.35.110", "71.12.35.110"), true);
assert.equal(matchOkpd2("41.20.10.000", "71.12.3"), false);

const eisOkpdHtml = `
<div class="search-registry-entry-block">
  <div class="registry-entry__header-top__title">44-ФЗ Электронный аукцион</div>
  <div class="registry-entry__header-mid__number">
    <a href="/epz/order/notice/ea20/view/common-info.html?regNumber=0167200003426008888">№ 0167200003426008888</a>
  </div>
  <div class="registry-entry__body-value">Оказание услуг по формированию земельных участков</div>
  <div>ОКПД2: 71.12.35.110</div>
  <div class="price-block__value">300 000 ₽</div>
</div>
`;
const eisOkpdRows = parse(
  eisOkpdHtml,
  "ЕИС",
  "https://zakupki.gov.ru/epz/order/extendedsearch/results.html",
);
assert.equal(eisOkpdRows.length, 1);
assert.equal(eisOkpdRows[0].okpd2, "71.12.35.110");

const gpOkpdRows = fromGosplan(
  JSON.stringify([
    {
      purchase_number: "0167200003426008889",
      object_info: "Услуги по формированию участков",
      max_price: 250000,
      region: "72",
      okpd2: ["71.12.35.110"],
      stage: 1,
    },
  ]),
  "ЕИС",
  "44-ФЗ",
);
assert.equal(gpOkpdRows[0].okpd2, "71.12.35.110");

const jsonOkpdRows = extractItemsFromJson(
  {
    items: [
      {
        id: "32600088888",
        title: "Работы по определению границ участка",
        okpd2Code: "71.12.34.190",
        price: 180000,
        region: "Тюменская область",
        url: "/procedures/32600088888",
      },
    ],
  },
  "ЭТП ГПБ",
  "https://etpgpb.ru/procedures/",
);
assert.equal(jsonOkpdRows.length, 1);
assert.equal(jsonOkpdRows[0].okpd2, "71.12.34.190");

const mosOkpdRes = await collect("Портал поставщиков", {
  ...defaults,
  searchMode: "okpd2",
  okpd2: "71.12.35.110",
});
assert.equal(mosOkpdRes.log.ok, false, "Portal Suppliers should report lack of OKPD2 filter");
assert.match(mosOkpdRes.log.message, /ОКПД2/);

console.log("ALL PARSER TESTS PASSED (10 sources + OKPD2 + JSON interceptor + fallback + audit regressions)");
