import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { FragmentCatalog } from "./fragment.js";
import { classifyImage } from "./color.js";
import { openDb } from "./db.js";

const env = process.env;
for (const key of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"]) {
  if (!env[key]) throw new Error(`Missing ${key} in environment`);
}
const dbPath = env.DATABASE_PATH || "./.scanner/data.sqlite";
mkdirSync(dirname(dbPath), { recursive: true });
const catalog = new FragmentCatalog(env.FRAGMENT_COOKIE || "");
const db = openDb(dbPath);
const limit = Math.min(100, Math.max(1, Number(env.PAGE_LIMIT || 50)));
const minPrice = Number(env.MIN_PRICE_TON || 0);
const maxPrice = Number(env.MAX_PRICE_TON || 0);
const lightnessMax = Number(env.BLACK_LIGHTNESS_MAX || 0.25);
const saturationMax = Number(env.BLACK_SATURATION_MAX || 0.40);

async function sendAppButton() {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: env.TELEGRAM_CHAT_ID,
      text: "🖤 Fragment Black Scanner готов. Открывай каталог и настраивай цену:",
      reply_markup: {
        inline_keyboard: [[{
          text: "🚀 Открыть Fragment Black Scanner",
          web_app: { url: "https://gazyavaa.github.io/fragment-black-scanner/" }
        }]]
      }
    }),
    signal: AbortSignal.timeout(20000)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(`Telegram Mini App button error: ${JSON.stringify(result).slice(0, 300)}`);
}

async function sendTelegram(message, url) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: env.TELEGRAM_CHAT_ID, text: message,
      disable_web_page_preview: false,
      ...(url ? { reply_markup: { inline_keyboard: [[{ text: "Открыть на Fragment", url }]] } } : {})
    }),
    signal: AbortSignal.timeout(20000)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(`Telegram API error: ${JSON.stringify(result).slice(0, 300)}`);
}

function allowedPrice(item) {
  const price = item.price_ton ?? item.min_bid_ton;
  return price == null || ((minPrice <= 0 || price >= minPrice) && (maxPrice <= 0 || price <= maxPrice));
}

try {
  console.log("Starting public Fragment username scan...");
  const result = await catalog.listUsernames({ limit, sort: "price", filter: "all" });
  const items = result.items;
  console.log("Fragment diagnostics:", JSON.stringify(result.diagnostics));
  console.log(`Parsed username listings: ${items.length}`);
  if (items.length) console.log("Sample listings:", JSON.stringify(items.slice(0, 3)));

  for (const item of items) {
    const color = await classifyImage(item.image_url, lightnessMax, saturationMax);
    db.upsert({
      ...item, username: `@${item.username}`,
      background: color.color, confidence: color.confidence,
      now: new Date().toISOString(), raw: JSON.stringify(item)
    });
  }

  let sent = 0;
  for (const item of db.pending()) {
    if (!allowedPrice(item)) continue;
    const price = item.price_ton ?? item.min_bid_ton;
    const message = [
      "🖤 ЧЁРНЫЙ ЮЗЕРНЕЙМ НА FRAGMENT",
      `Имя: ${item.username}`,
      `Цена: ${price == null ? "не указана" : price + " TON"}`,
      `Тип: ${item.is_auction ? "Аукцион" : "Продажа"}`,
      item.auction_end ? `Окончание: ${new Date(Number(item.auction_end) * 1000).toLocaleString("ru-RU")}` : null,
      `Определение фона: ${Math.round((item.confidence || 0) * 100)}%`,
      item.url
    ].filter(Boolean).join("\n");
    await sendTelegram(message, item.url);
    db.markNotified(item.slug);
    sent++;
  }
  const blackLots = db.black();
  mkdirSync("public", { recursive: true });
  writeFileSync("public/data.json", JSON.stringify({
    updated_at: new Date().toISOString(),
    total: blackLots.length,
    items: blackLots
  }, null, 2));
  await sendAppButton();
  console.log(`SUMMARY listings=${items.length} black=${blackLots.length} notifications=${sent}`);
  if (items.length === 0) throw new Error("Fragment returned no parsed username rows. See diagnostics; parser must not report an empty catalog as a successful scan.");
} finally {
  db.close();
}
