import assert from "node:assert/strict";
import { parse } from "../src/parse.ts";
import { fromMos, fromGosplan, classifyError } from "../src/collect.ts";
import { stageTone } from "../src/model.ts";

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
  "https://www.sberbank-ast.ru/purchaseList.aspx",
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

// 2b. Sberbank-AST modern div-card layout (.purch-reestr-tbl-div)
const sberDivHtml = `
<div class="purch-reestr-tbl-div">
  <div class="es-el-code-term">0173100000126000456</div>
  <div class="es-el-name"><a href="/purchase/card/0173100000126000456">Инженерно-геодезические изыскания (223-ФЗ)</a></div>
  <div class="es-el-amount">875 000,00 ₽</div>
  <div class="es-el-status">Подача заявок</div>
  <div class="es-el-region">Свердловская область</div>
  <div class="es-el-date">24.12.2026 — 19.01.2027</div>
</div>
`;
const sberDivRows = parse(
  sberDivHtml,
  "Сбербанк-АСТ",
  "https://www.sberbank-ast.ru/purchaseList.aspx",
);
assert.equal(sberDivRows.length, 1, "Sberbank-AST div layout should parse 1 card");
assert.equal(sberDivRows[0].id, "0173100000126000456");
assert.equal(sberDivRows[0].status, "Подача заявок");
assert.equal(sberDivRows[0].price, 875000);
assert.equal(sberDivRows[0].region, "Свердловская область");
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

console.log("ALL PARSER TESTS PASSED (6 sources + error diagnostics + regions)");
