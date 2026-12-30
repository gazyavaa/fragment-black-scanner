import "dotenv/config";
import TelegramBot from "node-telegram-bot-api";
import { FragmentCatalog } from "./fragment.js";
import { classifyImage } from "./color.js";
import { openDb } from "./db.js";

const env = process.env;
for (const key of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"]) {
  if (!env[key]) throw new Error(`Missing ${key} in environment`);
}

const bot = new TelegramBot(env.TELEGRAM_BOT_TOKEN, { polling: true });
const chatId = env.TELEGRAM_CHAT_ID;
const catalog = new FragmentCatalog(env.FRAGMENT_COOKIE || "");
const db = openDb(env.DATABASE_PATH || "./data.sqlite");

const interval = Math.max(60, Number(env.SCAN_INTERVAL_SECONDS || 60)) * 1000;
const limit = Math.min(100, Math.max(1, Number(env.PAGE_LIMIT || 50)));
const minPrice = Number(env.MIN_PRICE_TON || 0);
const maxPrice = Number(env.MAX_PRICE_TON || 0);
const lightnessMax = Number(env.BLACK_LIGHTNESS_MAX || 0.25);
const saturationMax = Number(env.BLACK_SATURATION_MAX || 0.40);

function allowedPrice(item) {
  const price = item.price_ton ?? item.min_bid_ton ?? null;
  if (price == null) return true;
  return (minPrice <= 0 || price >= minPrice) && (maxPrice <= 0 || price <= maxPrice);
}

function normalize(item) {
  const slug = String(item.slug || item.username || "").replace(/^@/, "");
  const username = String(item.username || slug).replace(/^@/, "");
  return {
    slug, username: `@${username}`,
    price_ton: item.price_ton == null ? null : Number(item.price_ton),
    min_bid_ton: item.min_bid_ton == null ? null : Number(item.min_bid_ton),
    auction_end: item.auction_end ?? null,
    is_auction: Boolean(item.is_auction),
    status: item.status || "on_auction",
    url: item.url || `https://fragment.com/username/${slug}`,
    image_url: item.image_url || null
  };
}

async function scan() {
  console.log("Scanning Fragment username listings...");
  const response = await catalog.listUsernames({ limit, sort: "price", filter: "all" });
  const items = Array.isArray(response) ? response : (response.items || response.usernames || response.data || []);
  if (!Array.isArray(items)) throw new Error("Unknown Fragment response structure; inspect API response before parsing.");

  for (const raw of items) {
    const item = normalize(raw);
    if (!item.slug) continue;
    const color = await classifyImage(item.image_url, lightnessMax, saturationMax);
    db.upsert({
      ...item, background: color.color, confidence: color.confidence,
      now: new Date().toISOString(), raw: JSON.stringify(raw)
    });
  }

  for (const item of db.pending()) {
    const price = item.price_ton ?? item.min_bid_ton;
    const priceText = price == null ? "не указана" : `${price} TON`;
    const message = [
      "🖤 ЧЁРНЫЙ ЮЗЕРНЕЙМ НА FRAGMENT",
      `Имя: ${item.username}`,
      `Цена: ${priceText}`,
      `Тип: ${item.is_auction ? "Аукцион" : "Продажа"}`,
      item.auction_end ? `Окончание: ${new Date(item.auction_end * 1000).toLocaleString("ru-RU")}` : null,
      `Определение фона: ${Math.round(item.confidence * 100)}%`,
      item.url
    ].filter(Boolean).join("\n");

    if (allowedPrice(item)) {
      await bot.sendMessage(chatId, message, {
        reply_markup: { inline_keyboard: [[{ text: "Открыть на Fragment", url: item.url }]] }
      });
    }
    db.markNotified(item.slug);
  }
  console.log(`Received ${items.length} listings; black saved: ${db.black().length}`);
}

bot.onText(/^\/start$/, msg => {
  if (String(msg.chat.id) !== String(chatId)) return;
  bot.sendMessage(chatId, "Fragment Black Scanner запущен.\n/status — состояние\n/black — чёрные юзернеймы\n/scan — запустить сканирование");
});
bot.onText(/^\/status$/, msg => {
  if (String(msg.chat.id) !== String(chatId)) return;
  bot.sendMessage(chatId, `🟢 Работает\nЧёрных лотов в базе: ${db.black().length}\nИнтервал: ${interval / 1000} сек.`);
});
bot.onText(/^\/black$/, msg => {
  if (String(msg.chat.id) !== String(chatId)) return;
  const rows = db.black().slice(0, 30);
  bot.sendMessage(chatId, rows.length
    ? rows.map(x => `${x.username} — ${x.price_ton ?? x.min_bid_ton ?? "—"} TON\n${x.url}`).join("\n\n")
    : "Чёрных лотов пока нет.", { disable_web_page_preview: true });
});
bot.onText(/^\/scan$/, async msg => {
  if (String(msg.chat.id) !== String(chatId)) return;
  try { await scan(); await bot.sendMessage(chatId, "Сканирование завершено."); }
  catch (e) { await bot.sendMessage(chatId, `Ошибка: ${e.message}`); }
});

let busy = false;
async function tick() {
  if (busy) return;
  busy = true;
  try { await scan(); }
  catch (e) { console.error("Fragment scan error:", e.message); }
  finally { busy = false; }
}

await bot.sendMessage(chatId, "🖤 Fragment Black Scanner запущен.");
await tick();
setInterval(tick, interval);

process.on("SIGTERM", () => { db.close(); process.exit(0); });
process.on("SIGINT", () => { db.close(); process.exit(0); });
