# Fragment Black Scanner

Отдельный проект для мониторинга Telegram collectible usernames на Fragment.com и уведомлений о лотах с чёрным фоном.

## Статус и ограничение

**Это стартовая заготовка, не подтверждённый рабочий парсер.** У Fragment не подтверждён официальный стабильный публичный API для полного каталога лотов. Запрос в `src/fragment.js` использует предположительную неофициальную схему и может перестать работать или вернуть HTML вместо JSON. Перед эксплуатацией нужно проверить фактический публичный ответ и адаптировать клиент. Не обходите CAPTCHA, ограничения доступа или защиту Fragment.

## Установка

1. Установить Node.js 20 или новее.
2. Скопировать `.env.example` в `.env`.
3. Заполнить `TELEGRAM_BOT_TOKEN` и `TELEGRAM_CHAT_ID`.
4. Выполнить `npm install`.
5. Запустить `npm start`.

## Настройки

- `SCAN_INTERVAL_SECONDS` — интервал сканирования (не ниже 60 секунд).
- `PAGE_LIMIT` — размер выборки.
- `MIN_PRICE_TON` / `MAX_PRICE_TON` — диапазон цены.
- `BLACK_LIGHTNESS_MAX` / `BLACK_SATURATION_MAX` — эвристические пороги цвета.
- `DATABASE_PATH` — путь SQLite.
- `FRAGMENT_COOKIE` — необязательная сессионная cookie; не добавлять реальную cookie в GitHub.

Не добавляйте `.env`, токены, cookies или seed phrase в репозиторий. Парсеру не нужна seed phrase.

## Render

Использовать Background Worker:
- Build command: `npm install`
- Start command: `npm start`

Для SQLite нужен Persistent Disk; задайте `DATABASE_PATH=/var/data/data.sqlite`.

## Распознавание цвета

Цвет определяется эвристически по пикселям изображения. Пороговые значения требуют проверки на реальных карточках Fragment; возможны ошибки классификации.
