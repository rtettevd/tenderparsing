# ТендерСкан

Локальный мониторинг закупок с сохранением данных в JSON-файл (`data/store.json`) — PostgreSQL и `.env` не требуются.

## Запуск на Windows
1. Установите Node.js 22.19+ или 24 LTS.
2. Запустите `install.cmd`, затем `start.cmd` — откроется `http://127.0.0.1:3000`.
3. Файл `.env` нужен только при необходимости указать `YANDEX_BROWSER` или `GOSPLAN_API_KEY`.

Подробная справка по работе, расписанию и проверкам: [public/manual.txt](public/manual.txt).

## Стек и структура
- **React 19 + Vite + Express (`server.ts`)**, **Cheerio**, **Playwright Core**
- `src/db/index.ts` — локальное JSON-хранилище (`data/store.json`, атомарная запись через временный файл)
- `src/collect.ts` — запросы и фильтрация
- `src/parse.ts` — извлечение полей
- `src/snapshot.json` — начальная подборка
- `src/App.tsx` — интерфейс приложения

Не выставляйте приложение в публичную сеть: оно рассчитано на одного пользователя без авторизации.
