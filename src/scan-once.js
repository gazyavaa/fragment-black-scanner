import "dotenv/config";
import { mkdirSync } from "node:fs";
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

async function sendTelegram(text, url) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: env.TELEGRAM_CHAT_ID,
      text,
      disable_web_page_preview: false,
      ...(url ? { reply_markup: { inline_keyboard: [[{ text: "Открыть на Fragment", url }]] } } : {})
    }),
    signal: AbortSignal.timeout(20000)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(`Telegram API error: ${JSON.stringify(result).slice(0, 300)}`);
}

function normalize(item) {
  const slug = String(item.slug || item.username || "").replace(/^@/, "");
  const username = String(item.username || slug).replace(/^@/, "");
  return {
    slug,
    username: `@${username}`,
    price_ton: item.price_ton == null ? null : Number(item.price_ton),
    min_bid_ton: item.min_bid_ton == null ? null : Number(item.min_bid_ton),
    auction_end: item.auction_end ?? null,
    is_auction: Boolean(item.is_auction),
    status: item.status || "on_auction",
    url: item.url || `https://fragment.com/username/${slug}`,
    image_url: item.image_url || null
  };
}

function allowedPrice(item) {
  const price = item.price_ton ?? item.min_bid_ton ?? null;
  if (price == null) return true;
  return (minPrice <= 0 || price >= minPrice) && (maxPrice <= 0 || price <= maxPrice);
}

try {
  console.log("Starting one-time Fragment scan...");
  const response = await catalog.listUsernames({ limit, sort: "price", filter: "all" });
  const items = Array.isArray(response)
    ? response
    : (response?.items || response?.usernames || response?.data || []);
  if (!Array.isArray(items)) {
    throw new Error(`Unknown Fragment response structure: ${JSON.stringify(response).slice(0, 500)}`);
  }

  for (const raw of items) {
    const item = normalize(raw);
    if (!item.slug) continue;
    const color = await classifyImage(item.image_url, lightnessMax, saturationMax);
    db.upsert({
      ...item,
      background: color.color,
      confidence: color.confidence,
      now: new Date().toISOString(),
      raw: JSON.stringify(raw)
    });
  }

  let sent = 0;
  for (const item of db.pending()) {
    if (!allowedPrice(item)) continue;
    const price = item.price_ton ?? item.min_bid_ton;
    const priceText = price == null ? "не указана" : `${price} TON`;
    const message = [
      "🖤 ЧЁРНЫЙ ЮЗЕРНЕЙМ НА FRAGMENT",
      `Имя: ${item.username}`,
      `Цена: ${priceText}`,
      `Тип: ${item.is_auction ? "Аукцион" : "Продажа"}`,
      item.auction_end ? `Окончание: ${new Date(Number(item.auction_end) * 1000).toLocaleString("ru-RU")}` : null,
      `Определение фона: ${Math.round((item.confidence || 0) * 100)}%`,
      item.url
    ].filter(Boolean).join("\n");
    await sendTelegram(message, item.url);
    db.markNotified(item.slug);
    sent++;
  }

  console.log(`Fragment items received: ${items.length}; black in database: ${db.black().length}; notifications sent: ${sent}`);
} finally {
  db.close();
}
