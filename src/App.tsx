import { useEffect, useState, useMemo } from "react";
import {
  Search,
  Star,
  History,
  Globe2,
  CalendarClock,
  Settings2,
  Database,
  BookOpen,
  MapPin,
  Layers,
  Building2,
  ChevronDown,
  SlidersHorizontal,
  ArrowDownWideNarrow,
  Download,
  Play,
  Clock3,
  ScanLine,
  LandPlot,
  X,
  Check,
  ExternalLink,
  RotateCw,
  Trash2,
  Copy,
  Plus,
  Menu,
  CalendarDays,
  ArrowRight,
  Save,
  LoaderCircle,
  Radar,
  FolderOpen,
  Wallet,
  Tags,
} from "lucide-react";
import {
  defaults,
  automatic,
  platformCatalog,
  workStatusList,
  okpd2Presets,
  parseOkpd2,
  stageTone,
  workTone,
  match,
  key,
  type Settings,
  type Item,
  type Log,
  type WorkStatus,
  type PlatformCategory,
  type SearchMode,
} from "./model";
import {
  regions,
  inferRegion,
  matchRegion,
  regionNameFromCode,
} from "./regions";
const nav = [
  "Поиск тендеров",
  "Избранное",
  "История запусков",
  "Площадки",
  "Расписание",
  "Настройки",
  "Инструкция",
];
const icons = [
  Search,
  Star,
  History,
  Globe2,
  CalendarClock,
  Settings2,
  BookOpen,
];
const fmt = (t: string) =>
  t
    ? new Date(t + "T12:00:00")
        .toLocaleDateString("ru", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
        .replace(" г.", "")
        .replace(". ", " ")
    : "Не указано";
const stamp = (t: string) =>
  new Date(t).toLocaleString("ru", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const money = (x: Item) =>
  x.price ? x.price.toLocaleString("ru") + " ₽" : "Цена не указана";
const toggle = (a: string[], v: string) =>
  a.includes(v) ? a.filter((s) => s !== v) : [...a, v];
const toggleOkpd = (current: string, code: string) => {
  const list = parseOkpd2(current);
  const next = list.includes(code)
    ? list.filter((c) => c !== code)
    : [...list, code];
  return next.join(", ");
};
const cats = (s: Settings, x: Item) =>
  Object.keys(s.groups).filter((c) => match(x.title, s.groups[c]));
const weight = (x: Item) =>
  Number(!!x.price) * 3 +
  Number(x.title.length >= 42 && x.title.length < 110) * 2 +
  Number(x.title.startsWith("Выполн")) +
  Number(x.title.length >= 57 && x.title.length < 90);
const send = async (action: string, value?: unknown) => {
  const r = await fetch("/api/data", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, value }),
  });
  if (!r.ok) throw Error();
  return r.json();
};
function Topography() {
  return (
    <svg className="topography" viewBox="0 0 240 280" fill="none" aria-hidden>
      <g stroke="currentColor" strokeWidth=".85">
        {Array.from({ length: 24 }, (_, i) => (
          <path
            key={i}
            d={`M-60 ${10 + i * 7} C${75 + i * 2} ${-20 + i * 5} ${-70 + i * 4} ${150 + i * 6} ${69 + i * 2} ${114 + i * 7} S${158 + i * 3} ${-45 + i * 9} 290 ${40 + i * 8}`}
          />
        ))}
      </g>
      <g transform="translate(135 130)" stroke="#28e1bc">
        <circle r="26" fill="#14d4ae15" />
        <circle r="15" fill="#14d4ae32" />
        <circle r="4" fill="#35e7c6" />
        <path d="M-33 0h20M13 0h20M0 -33v20M0 13v20" />
      </g>
    </svg>
  );
}
export default function Home() {
  const [view, V] = useState(0),
    [drawer, D] = useState(false),
    [modal, M] = useState(""),
    [detail, T] = useState<Item>(),
    [q, Q] = useState(""),
    [find, F] = useState(""),
    [sort, S] = useState(0),
    [limit, L] = useState(15),
    [fav, A] = useState<string[]>([]),
    [workMap, WM] = useState<Record<string, WorkStatus>>({}),
    [workFilter, WF] = useState<string>(""),
    [platformCat, PC] = useState<PlatformCategory | "Все">("Все"),
    [items, I] = useState<Item[]>([]),
    [at, U] = useState(""),
    [cfg, C] = useState(defaults),
    [draft, H] = useState(defaults),
    [searchMode, SM] = useState<SearchMode>(defaults.searchMode),
    [okpdInput, OI] = useState(defaults.okpd2),
    [confirmClear, CC] = useState(false),
    [logs, J] = useState<Log[]>([]),
    [busy, B] = useState(false),
    [msg, N] = useState(""),
    [ready, R] = useState(false),
    [today, Y] = useState(() => new Date().toLocaleDateString("sv-SE")),
    [reg, G] = useState<string[]>([]),
    [cat, K] = useState<string[]>([]),
    [src, P] = useState<string[]>([]),
    [min, W] = useState(""),
    [max, Z] = useState(""),
    [active, O] = useState(false),
    [law, E] = useState(""),
    [until, Until] = useState(""),
    [exclude, Ex] = useState(""),
    [newCat, NC] = useState(""),
    [newWords, NW] = useState("");
  async function load(first = false) {
    try {
      const r = await fetch("/api/data");
      if (!r.ok) throw Error();
      const d = await r.json();
      I(d.items);
      U(d.at);
      J(d.logs);
      if (d.workStatuses && typeof d.workStatuses === "object") {
        WM(d.workStatuses);
      }
      if (first) {
        const merged = { ...defaults, ...(d.settings || {}) };
        C(merged);
        H(merged);
        SM(merged.searchMode === "keywords" ? "keywords" : "okpd2");
        OI(merged.okpd2 ?? defaults.okpd2);
        A(d.favorites || []);
        R(true);
      }
    } catch {
      N("Не удалось открыть локальную базу (data/store.json).");
    }
  }
  useEffect(() => {
    load(true);
    const tick = () => {
      Y(new Date().toLocaleDateString("sv-SE"));
      send("tick")
        .then((r) => {
          if (r.total != null) load();
        })
        .catch(() => {});
    };
    tick();
    const id = setInterval(tick, 60000);
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        M("");
        D(false);
      }
    };
    window.addEventListener("keydown", escape);
    return () => {
      clearInterval(id);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  useEffect(() => {
    if (!msg) return;
    const timer = setTimeout(() => N(""), 5500);
    return () => clearTimeout(timer);
  }, [msg]);
  function go(i: number) {
    V(i);
    D(false);
    M("");
    CC(false);
    H(cfg);
    if (i < 2) reset();
  }
  function open(name: string) {
    F("");
    M(name);
  }
  function reset() {
    G([]);
    K([]);
    P([]);
    W("");
    Z("");
    Q("");
    E("");
    O(false);
    Until("");
    Ex("");
    WF("");
    L(15);
  }
  async function config(next: Settings) {
    try {
      await send("settings", next);
      C(next);
      H(next);
      SM(next.searchMode === "keywords" ? "keywords" : "okpd2");
      OI(next.okpd2);
      N("Настройки сохранены");
    } catch {
      N("Ошибка сохранения");
    }
  }
  async function clearDatabase() {
    if (!confirmClear) {
      CC(true);
      return;
    }
    try {
      await send("clear");
      CC(false);
      await load();
      N("База очищена");
    } catch {
      N("Не удалось очистить базу");
    }
  }
  async function run(test?: string) {
    if (busy) return;
    const settings: Settings = {
      ...cfg,
      searchMode,
      okpd2: okpdInput.trim() || cfg.okpd2,
      regions: reg.length ? reg : cfg.regions,
      categories: cat.length ? cat : cfg.categories,
      enabled: src.length ? src : cfg.enabled,
      words: searchMode === "keywords" ? q.trim() || cfg.words : cfg.words,
      exclude: [cfg.exclude, exclude].join(","),
    };
    if (!test && !settings.enabled.length) {
      N("Включите хотя бы одну площадку");
      return;
    }
    if (!test && searchMode === "okpd2" && !parseOkpd2(settings.okpd2).length) {
      N("Укажите хотя бы один код ОКПД2 или переключитесь на ключевые слова");
      return;
    }
    B(true);
    try {
      const r = await send(test ? "test" : "run", test || settings);
      if (r.busy) N("Сбор уже запущен");
      else {
        await load();
        N(
          `Обработано совпадений: ${r.total}. ${r.issues ? "Есть замечания: " + r.issues + ". См. историю запусков." : "Данные обновлены."}`,
        );
      }
    } catch {
      N("Ошибка запуска. Проверьте подключение.");
    } finally {
      B(false);
    }
  }
  async function star(x: Item) {
    const arr = toggle(fav, key(x));
    A(arr);
    try {
      await send("favorites", arr);
    } catch {
      A(fav);
      N("Не удалось сохранить");
    }
  }
  async function setWorkStatus(x: Item, status: WorkStatus) {
    const k = key(x);
    const prev = workMap;
    const next: Record<string, WorkStatus> = { ...workMap };
    if (status) next[k] = status;
    else delete next[k];
    WM(next);
    try {
      await send("workStatuses", next);
    } catch {
      WM(prev);
      N("Не удалось сохранить метку заявки");
    }
  }
  const filtered = useMemo(
    () =>
      items
        .filter(
          (x) =>
            (view !== 1 || fav.includes(key(x))) &&
            (!workFilter ||
              (workFilter === "__none__"
                ? !workMap[key(x)]
                : workMap[key(x)] === workFilter)) &&
            (!q.trim() ||
              match(
                [
                  x.title,
                  x.id,
                  x.okpd2 || "",
                  x.region,
                  x.source,
                  x.status || "",
                ].join(" "),
                q,
              )) &&
            (!reg.length ||
              reg.some((a) =>
                matchRegion(
                  `${regionNameFromCode(x.region)} ${x.region} ${x.title}`,
                  a,
                ),
              )) &&
            (!cat.length || cats(cfg, x).some((c) => cat.includes(c))) &&
            (!src.length || src.includes(x.source)) &&
            (!min || x.price >= +min) &&
            (!max || (x.price > 0 && x.price <= +max)) &&
            (!active ||
              ((!x.end || x.end >= today) &&
                stageTone(x.status) !== "closed" &&
                stageTone(x.status) !== "cancel")) &&
            (!law || law === x.law) &&
            (!until || (!!x.end && x.end <= until)) &&
            !match(x.title, exclude),
        )
        .sort((a, b) =>
          sort === 1
            ? b.date.localeCompare(a.date)
            : sort === 2
              ? b.price - a.price
              : sort === 3
                ? (a.end || "9").localeCompare(b.end || "9")
                : Number(b.end >= today) - Number(a.end >= today) ||
                  weight(b) - weight(a) ||
                  b.date.localeCompare(a.date) ||
                  b.price - a.price,
        ),
    [
      items,
      view,
      fav,
      workMap,
      workFilter,
      q,
      reg,
      cat,
      src,
      min,
      max,
      active,
      law,
      until,
      exclude,
      sort,
      cfg,
      today,
    ],
  );
  function csv() {
    const data = [
      [
        "Номер",
        "ОКПД2",
        "Название",
        "Руб.",
        "Регион",
        "Источник",
        "Статус площадки",
        "Моя метка",
        "Закон",
        "Дата",
        "До",
        "Ссылка",
      ],
      ...filtered.map((x) => [
        x.id,
        x.okpd2 || "",
        x.title,
        x.price,
        x.region,
        x.source,
        x.status || "",
        workMap[key(x)] || "",
        x.law,
        x.date,
        x.end,
        x.url,
      ]),
    ];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(
        [
          "\ufeff" +
            data
              .map((r) =>
                r
                  .map(
                    (v) =>
                      '"' +
                      String(v)
                        .replace(/^[=+@-]/, "'$&")
                        .replaceAll('"', '""') +
                      '"',
                  )
                  .join(";"),
              )
              .join("\r\n"),
        ],
        { type: "text/csv;charset=utf-8" },
      ),
    );
    a.download = `Тендеры-${today}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const sortNames = [
    "По релевантности",
    "Сначала новые",
    "Сначала дорогие",
    "По сроку подачи",
  ];
  const group: Record<string, [string[], string[], (v: string[]) => void]> = {
    Регионы: [regions, reg, G],
    Категории: [Object.keys(cfg.groups), cat, K],
    Площадки: [automatic, src, P],
    "Регионы расписания": [
      regions,
      draft.regions,
      (v) => H({ ...draft, regions: v }),
    ],
    "Категории расписания": [
      Object.keys(draft.groups),
      draft.categories,
      (v) => H({ ...draft, categories: v }),
    ],
  };
  const options = group[modal],
    extra = !!(active || law || until || exclude),
    has =
      extra ||
      min ||
      max ||
      q ||
      workFilter ||
      reg.length + cat.length + src.length > 0;
  const header = (i: number) => {
    const Icon = icons[i];
    return (
      <button
        key={i}
        className={"nav " + (view === i ? "on" : "")}
        onClick={() => go(i)}
      >
        <Icon />
        {nav[i]}
        {i === 1 && fav.length > 0 && <small>{fav.length}</small>}
      </button>
    );
  };
  function favorite(x: Item) {
    return (
      <button
        aria-label="Избранное"
        className={"favorite " + (fav.includes(key(x)) ? "gold" : "")}
        onClick={() => star(x)}
      >
        <Star fill={fav.includes(key(x)) ? "currentColor" : "none"} />
      </button>
    );
  }
  function card(x: Item) {
    const c = cats(cfg, x)[0] || "Прочее",
      geo = c === "Геодезия",
      expired = x.end && x.end < today,
      urgent =
        x.end && !expired && +new Date(x.end) - +new Date(today) < 3 * 86400000,
      ws = workMap[key(x)] || "",
      platformStatusTone = stageTone(x.status),
      personalTone = workTone(ws);
    return (
      <article className="panel result" key={key(x)}>
        <div className="topline">
          <span
            className={
              "badge " +
              (geo ? "blue" : c === "Кадастровые работы" ? "" : "purple")
            }
          >
            {geo ? (
              <LandPlot />
            ) : c === "Кадастровые работы" ? (
              <ScanLine />
            ) : (
              <Layers />
            )}
            {c}
          </span>
          {x.law && <span className="law">{x.law}</span>}
          <span className="tnum">№ {x.id}</span>
          {x.okpd2 && <span className="tnum">ОКПД2 {x.okpd2}</span>}
          {x.status && (
            <span className={"status-text " + platformStatusTone}>
              · {x.status}
            </span>
          )}
          {ws && (
            <span className={"status-text work-mark " + personalTone}>
              · Моя метка: {ws}
            </span>
          )}
        </div>
        <button
          className="title"
          onClick={() => {
            T(x);
            open("Карточка тендера");
          }}
        >
          {x.title}
        </button>
        <div className="metadata">
          <span>
            <MapPin />
            {(
              regionNameFromCode(x.region) ||
              inferRegion(x.title) ||
              "Регион не указан"
            ).replace(/ город$/, "")}
          </span>
          <span>
            <Building2 />
            {x.source}
          </span>
          <span className={"tnum " + (urgent ? "urgent" : "")}>
            <CalendarDays />
            {expired ? "Завершён " : x.end ? "До " : "Срок: "}
            {fmt(x.end)}
          </span>
        </div>
        <div className="payment">
          <strong className="tnum">{money(x)}</strong>
          <span>Начальная цена</span>
        </div>
        {favorite(x)}
      </article>
    );
  }
  return (
    <>
      <aside className={drawer ? "show" : ""}>
        <div className="brand">
          <Radar />
          Тендер<span>Скан</span>
        </div>
        <nav>
          {[0, 1, 2].map(header)}
          <hr />
          {[3, 4, 5].map(header)}
        </nav>
        <div className="foot">
          <Topography />
          {header(6)}
          <div className="db">
            <Database />
            <div>
              Локальная база
              <small>
                <i />
                {ready ? "Подключена" : "Подключение"}
              </small>
            </div>
          </div>
        </div>
      </aside>
      {drawer && <div className="shade" onClick={() => D(false)} />}
      <main>
        <div className="wrap">
          <header>
            <button className="mobile" onClick={() => D(true)}>
              <Menu />
            </button>
            <div>
              <h1>{nav[view]}</h1>
              {view === 0 && (
                <div className="updated">
                  <Clock3 />
                  {at ? (
                    <>
                      Последнее обновление:{" "}
                      <span suppressHydrationWarning>{stamp(at)}</span>
                    </>
                  ) : (
                    "Запусков ещё не было"
                  )}
                </div>
              )}
            </div>
            {view === 0 && (
              <button
                className="primary launch"
                onClick={() => run()}
                disabled={busy || !ready}
              >
                {busy ? (
                  <LoaderCircle className="spin" />
                ) : (
                  <Play fill="currentColor" />
                )}
                {busy ? "Идёт поиск…" : "Запустить поиск"}
              </button>
            )}
          </header>
          {view < 2 && (
            <>
              <section className="panel filters">
                <div className="mode-bar">
                  <div
                    className="work-filter"
                    role="tablist"
                    aria-label="Режим поиска"
                  >
                    <button
                      className={
                        "seg " + (searchMode === "okpd2" ? "on" : "")
                      }
                      onClick={() => SM("okpd2")}
                    >
                      По ОКПД2
                    </button>
                    <button
                      className={
                        "seg " + (searchMode === "keywords" ? "on" : "")
                      }
                      onClick={() => SM("keywords")}
                    >
                      По ключевым словам
                    </button>
                  </div>
                  <span className="mode-hint">
                    {searchMode === "okpd2"
                      ? "Запуск ищет строго по кодам ОКПД2 (без шума от ключевых слов)"
                      : "Запуск ищет по ключевым словам из строки ниже или профиля"}
                  </span>
                </div>
                {searchMode === "okpd2" && (
                  <div className="okpd-box">
                    <label className="query">
                      <Tags />
                      <input
                        aria-label="Коды ОКПД2"
                        placeholder="Коды ОКПД2 через запятую, например: 71.12.35.110, 71.12.34.190"
                        value={okpdInput}
                        onChange={(e) => OI(e.target.value)}
                      />
                      {okpdInput && (
                        <button onClick={() => OI("")}>
                          <X />
                        </button>
                      )}
                    </label>
                    <div className="okpd-presets">
                      {okpd2Presets.map((p) => {
                        const activeCode = parseOkpd2(okpdInput).includes(
                          p.code,
                        );
                        return (
                          <button
                            key={p.code}
                            type="button"
                            className={"seg " + (activeCode ? "on" : "")}
                            title={p.label}
                            onClick={() => OI(toggleOkpd(okpdInput, p.code))}
                          >
                            {p.code} · {p.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="row">
                  <label className="query">
                    <Search />
                    <input
                      placeholder={
                        searchMode === "okpd2"
                          ? "Локальный фильтр по названию, номеру или ОКПД2"
                          : "Поиск по названию, номеру или ключевым словам"
                      }
                      value={q}
                      onChange={(e) => Q(e.target.value)}
                    />
                    {q && (
                      <button onClick={() => Q("")}>
                        <X />
                      </button>
                    )}
                  </label>
                  <button
                    className={"control more " + (extra ? "chosen" : "")}
                    onClick={() => open("Дополнительные фильтры")}
                  >
                    <SlidersHorizontal />
                    Фильтры
                  </button>
                </div>
                <div className="selectors">
                  {["Регионы", "Категории", "Площадки", "Цена"].map((n, i) => {
                    const Icon = [MapPin, Layers, Building2, Wallet][i],
                      val = group[n]?.[1];
                    return (
                      <button
                        className={
                          "control " +
                          (val?.length || (i === 3 && (min || max))
                            ? "chosen"
                            : "")
                        }
                        key={n}
                        onClick={() => open(n)}
                      >
                        <Icon />
                        <span>
                          {val?.length
                            ? val.length === 1
                              ? val[0]
                              : n + ": " + val.length
                            : i === 3 && (min || max)
                              ? `${min || 0} – ${max || "∞"} ₽`
                              : n}
                        </span>
                        <ChevronDown />
                      </button>
                    );
                  })}
                </div>
                <div className="work-filter" role="tablist" aria-label="Фильтр по рабочей метке">
                  {(["", ...workStatusList, "__none__"] as const).map((st) => {
                    const label =
                      st === "" ? "Все метки" : st === "__none__" ? "Без метки" : st;
                    return (
                      <button
                        key={label}
                        className={"seg " + (workFilter === st ? "on" : "")}
                        onClick={() => {
                          WF(st);
                          L(15);
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </section>
              <div className="toolbar">
                <h2>
                  Тендеры <em className="tnum">{filtered.length}</em>
                </h2>
                {has && (
                  <button className="link" onClick={reset}>
                    Сбросить
                  </button>
                )}
                <div className="sort">
                  <ArrowDownWideNarrow />
                  <select
                    aria-label="Сортировать"
                    value={sort}
                    onChange={(e) => S(+e.target.value)}
                  >
                    {sortNames.map((n, i) => (
                      <option key={n} value={i}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <ChevronDown />
                </div>
                <button
                  className="export"
                  onClick={csv}
                  disabled={!filtered.length}
                >
                  <Download />
                  Экспорт
                </button>
              </div>
              {filtered.slice(0, limit).map(card)}
              {!filtered.length && (
                <section className="panel empty">
                  <FolderOpen />
                  <h2>
                    {view === 1 && !fav.length
                      ? "В избранном пока пусто"
                      : view === 0 && !items.length && !has
                        ? "Данных пока нет"
                        : "Совпадений не найдено"}
                  </h2>
                  <p>
                    {view === 1 && !fav.length
                      ? "Нажмите звезду на карточке тендера."
                      : view === 0 && !items.length && !has
                        ? "Укажите коды ОКПД2 или ключевые слова, при необходимости выберите регион и нажмите «Запустить поиск»."
                        : "Измените фильтры или запустите поиск по площадкам."}
                  </p>
                  {view === 0 && !items.length && !has ? (
                    <button
                      className="primary"
                      onClick={() => run()}
                      disabled={busy || !ready}
                    >
                      {busy ? (
                        <LoaderCircle className="spin" />
                      ) : (
                        <Play fill="currentColor" />
                      )}
                      {busy ? "Идёт поиск…" : "Запустить поиск"}
                    </button>
                  ) : (
                    <button className="control" onClick={() => go(0)}>
                      К поиску
                    </button>
                  )}
                </section>
              )}
              {limit < filtered.length && (
                <button className="control load" onClick={() => L(limit + 15)}>
                  Показать ещё <ChevronDown />
                </button>
              )}
            </>
          )}
          {view === 2 && (
            <section className="panel block">
              <h2>Журнал сбора</h2>
              {!logs.length && <p>Запусков на этом компьютере пока не было.</p>}
              {logs.map((l, i) => (
                <div key={i} className="line">
                  <div>
                    <b>{l.source}</b>
                    <p>
                      {stamp(l.at)} · {l.message}
                    </p>
                  </div>
                  <span className={l.ok ? "link" : "urgent"}>
                    {l.ok ? `Совпадений: ${l.count}` : "Проверьте источник"}
                  </span>
                </div>
              ))}
            </section>
          )}
          {view === 3 && (() => {
            const sampleWord =
              searchMode === "okpd2"
                ? parseOkpd2(okpdInput || cfg.okpd2)[0] || "71.12.35.110"
                : (q.trim() || cfg.words || "кадастр")
                    .split(/[,;\n]/)[0]
                    .trim();
            const encoded = encodeURIComponent(sampleWord || "кадастр");
            const groups: PlatformCategory[] = [
              "Автосбор",
              "Федеральные и крупные ЭТП",
              "Коммерческие и B2B",
              "Агрегаторы и малые закупки",
            ];
            const visibleGroups =
              platformCat === "Все" ? groups : [platformCat];
            return (
              <>
                <div className="panel block cat-bar">
                  <div className="work-filter" role="tablist" aria-label="Категории площадок">
                    {(["Все", ...groups] as const).map((gName) => (
                      <button
                        key={gName}
                        className={"seg " + (platformCat === gName ? "on" : "")}
                        onClick={() => PC(gName)}
                      >
                        {gName}
                      </button>
                    ))}
                  </div>
                </div>
                {visibleGroups.map((groupName) => {
                  const list = platformCatalog.filter(
                    (p) => p.category === groupName,
                  );
                  if (groupName === "Автосбор") {
                    return (
                      <section className="panel block" key={groupName}>
                        <h2>Автоматический сбор ({list.length})</h2>
                        <p>
                          Включите источники для поиска. Кнопка «Проверить»
                          загружает выдачу по слову «кадастр» для проверки
                          доступности сайта. Для ЕИС при включённом резерве
                          сработает ГосПлан API. Портал поставщиков работает в
                          режиме по ключевым словам (открытый API без фильтра
                          ОКПД2).
                        </p>
                        {list.map((p) => {
                          const l = logs.find((x) => x.source === p.name);
                          return (
                            <div className="line" key={p.name}>
                              <input
                                type="checkbox"
                                checked={cfg.enabled.includes(p.name)}
                                onChange={() =>
                                  config({
                                    ...cfg,
                                    enabled: toggle(cfg.enabled, p.name),
                                  })
                                }
                              />
                              <div>
                                <a
                                  href={
                                    p.search
                                      ? p.search(encoded)
                                      : "https://" + p.host
                                  }
                                  target="_blank"
                                >
                                  {p.name} <ExternalLink />
                                </a>
                                <p>{p.access}</p>
                                <p className={l && !l.ok ? "urgent" : ""}>
                                  {l
                                    ? l.message + " · " + stamp(l.at)
                                    : [
                                          "ЕИС",
                                          "Сбербанк-АСТ",
                                          "РТС-тендер",
                                          "Росэлторг",
                                          "ТЭК-Торг",
                                          "ЭТП ГПБ",
                                        ].includes(p.name)
                                      ? "Требуется проверка на ПК в РФ (Яндекс Браузер / сертификаты Минцифры)"
                                      : "Нет проверок на этом ПК"}
                                </p>
                              </div>
                              <button
                                className="control"
                                disabled={busy}
                                onClick={() => run(p.name)}
                              >
                                <RotateCw />
                                Проверить
                              </button>
                            </div>
                          );
                        })}
                      </section>
                    );
                  }
                  return (
                    <section className="panel block" key={groupName}>
                      <h2>
                        {groupName} ({list.length})
                      </h2>
                      <p>
                        Площадки для ручного поиска и дальнейшего подключения.
                        Ссылки открываются с запросом «{sampleWord || "кадастр"}»
                        там, где сайт поддерживает прямой параметр поиска.
                      </p>
                      {list.map((p) => (
                        <div className="line" key={p.name}>
                          <div>
                            <a
                              href={
                                p.search
                                  ? p.search(encoded)
                                  : "https://" + p.host
                              }
                              target="_blank"
                            >
                              {p.name} <ExternalLink />
                            </a>
                            <p>
                              {p.host} · {p.access}
                            </p>
                          </div>
                          <a
                            className="control"
                            href={
                              p.search ? p.search(encoded) : "https://" + p.host
                            }
                            target="_blank"
                          >
                            Открыть
                            <ExternalLink />
                          </a>
                        </div>
                      ))}
                    </section>
                  );
                })}
              </>
            );
          })()}
          {(view === 4 || view === 5) && (
            <section className="panel block form">
              {view === 4 ? (
                <>
                  <h2>Ежедневный поиск</h2>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={draft.daily}
                      onChange={(e) => H({ ...draft, daily: e.target.checked })}
                    />
                    Запускать каждый день
                  </label>
                  <label>
                    Время на компьютере
                    <input
                      type="time"
                      required
                      value={draft.time}
                      onChange={(e) => H({ ...draft, time: e.target.value })}
                    />
                  </label>
                  <p>
                    Оставьте окно запуска программы открытым. При пропуске
                    времени поиск начнётся при следующем запуске в этот день.
                    Параметры задаются в настройках и разделе «Площадки».
                  </p>
                </>
              ) : (
                <>
                  <h2>Профиль поиска</h2>
                  <p>
                    Для расписания и запуска по умолчанию. Выберите режим —
                    точный поиск по кодам ОКПД2 или по ключевым словам.
                  </p>
                  <div className="work-editor">
                    <span className="work-label">Режим поиска по умолчанию</span>
                    <div className="work-filter">
                      <button
                        type="button"
                        className={
                          "seg " + (draft.searchMode !== "keywords" ? "on" : "")
                        }
                        onClick={() => H({ ...draft, searchMode: "okpd2" })}
                      >
                        По ОКПД2
                      </button>
                      <button
                        type="button"
                        className={
                          "seg " + (draft.searchMode === "keywords" ? "on" : "")
                        }
                        onClick={() => H({ ...draft, searchMode: "keywords" })}
                      >
                        По ключевым словам
                      </button>
                    </div>
                  </div>
                  <label>
                    Коды ОКПД2 через запятую
                    <input
                      placeholder="Например: 71.12.35.110, 71.12.34.190"
                      value={draft.okpd2}
                      onChange={(e) => H({ ...draft, okpd2: e.target.value })}
                    />
                  </label>
                  <div className="okpd-presets">
                    {okpd2Presets.map((p) => {
                      const activeCode = parseOkpd2(draft.okpd2).includes(
                        p.code,
                      );
                      return (
                        <button
                          key={p.code}
                          type="button"
                          className={"seg " + (activeCode ? "on" : "")}
                          title={p.label}
                          onClick={() =>
                            H({ ...draft, okpd2: toggleOkpd(draft.okpd2, p.code) })
                          }
                        >
                          {p.code} · {p.label}
                        </button>
                      );
                    })}
                  </div>
                  {["Регионы расписания", "Категории расписания"].map(
                    (n, i) => (
                      <button
                        key={n}
                        className="control"
                        onClick={() => open(n)}
                      >
                        {i ? "Категории" : "Регионы"}:{" "}
                        {group[n][1].join(", ") || (i ? "по умолчанию" : "все")}{" "}
                        <ChevronDown />
                      </button>
                    ),
                  )}
                  <label>
                    Ключевые слова через запятую (для режима «По ключевым
                    словам»)
                    <input
                      placeholder="Например: межевание, кадастр"
                      value={draft.words}
                      onChange={(e) => H({ ...draft, words: e.target.value })}
                    />
                  </label>
                  <label>
                    Исключить слова
                    <input
                      value={draft.exclude}
                      onChange={(e) => H({ ...draft, exclude: e.target.value })}
                    />
                  </label>
                  <label>
                    Страниц на запрос (1–5)
                    <input
                      type="number"
                      min="1"
                      max="5"
                      value={draft.pages}
                      onChange={(e) =>
                        H({
                          ...draft,
                          pages: Math.min(
                            5,
                            Math.max(1, Math.round(+e.target.value)),
                          ),
                        })
                      }
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={draft.eisFallbackGosplan !== false}
                      onChange={(e) =>
                        H({ ...draft, eisFallbackGosplan: e.target.checked })
                      }
                    />
                    Резерв для ЕИС через ГосПлан API при ошибке или пустом ответе
                    (ключ GOSPLAN_API_KEY в .env — опционально)
                  </label>
                  <h2>Категории и ключевые слова</h2>
                  {Object.entries(draft.groups).map(([name, words]) => (
                    <div className="line" key={name}>
                      <label>
                        {name}
                        <input
                          value={words}
                          onChange={(e) =>
                            H({
                              ...draft,
                              groups: {
                                ...draft.groups,
                                [name]: e.target.value,
                              },
                            })
                          }
                        />
                      </label>
                      <button
                        title="Дублировать"
                        onClick={() =>
                          H({
                            ...draft,
                            groups: {
                              ...draft.groups,
                              [name + " (копия)"]: words,
                            },
                          })
                        }
                      >
                        <Copy />
                      </button>
                      <button
                        title="Удалить"
                        onClick={() => {
                          const groups = { ...draft.groups };
                          delete groups[name];
                          H({
                            ...draft,
                            groups,
                            categories: draft.categories.filter(
                              (c) => c !== name,
                            ),
                          });
                        }}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  ))}
                  <div className="row">
                    <input
                      placeholder="Новая категория"
                      value={newCat}
                      onChange={(e) => NC(e.target.value)}
                    />
                    <input
                      placeholder="Ключевые слова"
                      value={newWords}
                      onChange={(e) => NW(e.target.value)}
                    />
                    <button
                      className="control"
                      disabled={
                        !newCat.trim() ||
                        !newWords.trim() ||
                        !!draft.groups[newCat.trim()]
                      }
                      onClick={() => {
                        H({
                          ...draft,
                          groups: {
                            ...draft.groups,
                            [newCat.trim()]: newWords,
                          },
                        });
                        NC("");
                        NW("");
                      }}
                    >
                      <Plus />
                    </button>
                  </div>
                </>
              )}
              <div className="row actions-row">
                <button
                  className="primary"
                  disabled={!draft.time}
                  onClick={() => config(draft)}
                >
                  <Save />
                  Сохранить
                </button>
                {view === 5 && (
                  <div className="row">
                    {confirmClear && (
                      <button
                        className="control"
                        type="button"
                        onClick={() => CC(false)}
                      >
                        Отмена
                      </button>
                    )}
                    <button
                      className={"control " + (confirmClear ? "danger" : "")}
                      type="button"
                      onClick={clearDatabase}
                    >
                      <Trash2 />
                      {confirmClear
                        ? "Подтвердить очистку"
                        : "Очистить базу"}
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}
          {view === 6 && (
            <section className="panel block">
              <h2>Быстрый старт</h2>
              <p>
                База изначально пуста и заполняется только после первого запуска
                поиска. Проверяйте сроки и условия в первоисточнике.
              </p>
              <h3>1. Выберите площадки</h3>
              <p>
                Откройте «Площадки» и проверьте нужные сайты. Тайм-аут, CAPTCHA
                или ограничение запросов отражаются в истории.
              </p>
              <h3>2. Найдите закупки</h3>
              <p>
                Переключайте режим «По ОКПД2» (точнее для РосТендера, ЕИС и
                ГосПлана) или «По ключевым словам» (подходит также для Портала
                поставщиков). Локальная строка и фильтры мгновенно отбирают
                записи в базе, а «Запустить поиск» обновляет её из сети.
              </p>
              <h3>3. Работайте с результатами</h3>
              <p>
                Нажмите название для просмотра, звезду — для сохранения. Экспорт
                выгружает все отфильтрованные строки в CSV.
              </p>
              <a className="link" href="/manual.txt" download>
                Скачать инструкцию <Download />
              </a>
            </section>
          )}
        </div>
      </main>
      {modal && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) M("");
          }}
        >
          <section className="dialog panel form">
            <div className="row">
              <h2>{modal}</h2>
              <button onClick={() => M("")}>
                <X />
              </button>
            </div>
            {options && (
              <>
                <input
                  autoFocus
                  placeholder="Найти…"
                  value={find}
                  onChange={(e) => F(e.target.value)}
                />
                <div className="choices">
                  {[...new Set([...options[0], ...options[1]])]
                    .filter((a) => a.toLowerCase().includes(find.toLowerCase()))
                    .map((a) => (
                      <label className="check" key={a}>
                        <input
                          type="checkbox"
                          checked={options[1].includes(a)}
                          onChange={() => options[2](toggle(options[1], a))}
                        />
                        {a}
                      </label>
                    ))}
                  {modal.startsWith("Регионы") &&
                    find.trim() &&
                    !options[1].includes(find.trim()) && (
                      <button
                        className="link"
                        onClick={() => {
                          options[2]([...options[1], find.trim()]);
                          F("");
                        }}
                      >
                        + Добавить «{find}»
                      </button>
                    )}
                </div>
                <button className="link" onClick={() => options[2]([])}>
                  Очистить выбор ({options[1].length})
                </button>
              </>
            )}
            {modal === "Цена" && (
              <>
                <label>
                  От, ₽
                  <input
                    type="number"
                    min="0"
                    value={min}
                    onChange={(e) => W(e.target.value)}
                  />
                </label>
                <label>
                  До, ₽
                  <input
                    type="number"
                    min="0"
                    value={max}
                    onChange={(e) => Z(e.target.value)}
                  />
                </label>
              </>
            )}
            {modal === "Дополнительные фильтры" && (
              <>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => O(e.target.checked)}
                  />
                  Только с неистёкшей датой подачи
                </label>
                <label>
                  Закон
                  <select value={law} onChange={(e) => E(e.target.value)}>
                    <option value="">Любой</option>
                    <option>44-ФЗ</option>
                    <option>223-ФЗ</option>
                  </select>
                </label>
                <label>
                  Окончание подачи не позднее
                  <input
                    type="date"
                    value={until}
                    onChange={(e) => Until(e.target.value)}
                  />
                </label>
                <label>
                  Исключить слова
                  <input value={exclude} onChange={(e) => Ex(e.target.value)} />
                </label>
              </>
            )}
            {modal === "Карточка тендера" && detail ? (
              <>
                <div className="row">
                  <span className="tnum">
                    № {detail.id} · {detail.source}
                  </span>
                  {favorite(detail)}
                </div>
                <h3>{detail.title}</h3>
                <h2 className="tnum">{money(detail)}</h2>
                <p className="tnum">
                  {regionNameFromCode(detail.region) ||
                    inferRegion(detail.title) ||
                    "Регион не указан"}
                  {detail.law ? " · " + detail.law : ""}
                  {detail.okpd2 && (
                    <>
                      <br />
                      ОКПД2: {detail.okpd2}
                    </>
                  )}
                  <br />
                  Статус площадки:{" "}
                  <strong className={"status-text " + stageTone(detail.status)}>
                    {detail.status || "Не передан площадкой"}
                  </strong>
                  <br />
                  Дата начала: {fmt(detail.date)}
                  <br />
                  Окончание подачи: {fmt(detail.end)}
                </p>
                <div className="work-editor">
                  <span className="work-label">Моя рабочая метка</span>
                  <div className="work-filter">
                    {(["", ...workStatusList] as WorkStatus[]).map((st) => (
                      <button
                        key={st || "none"}
                        className={
                          "seg " +
                          ((workMap[key(detail)] || "") === st ? "on" : "")
                        }
                        onClick={() => setWorkStatus(detail, st)}
                      >
                        {st || "Без метки"}
                      </button>
                    ))}
                  </div>
                </div>
                <a className="primary" href={detail.url} target="_blank">
                  Открыть на площадке <ArrowRight />
                </a>
              </>
            ) : (
              <button className="primary" onClick={() => M("")}>
                <Check />
                Готово
              </button>
            )}
          </section>
        </div>
      )}
      {msg && (
        <button className="toast" onClick={() => N("")}>
          {msg}
          <X />
        </button>
      )}
    </>
  );
}
