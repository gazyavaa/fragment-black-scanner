const BASE = "https://fragment.com";
const TIMEOUT_MS = 25000;

const ROW_RE = /<tr\b[^>]*\btm-row-selectable\b[^>]*>([\s\S]*?)<\/tr>/gi;
const USERNAME_HREF_RE = /href=["']\/username\/([^"'?#\s]+)["']/i;
const DISPLAY_RE = /class=["'][^"']*table-cell-value\s+tm-value[^"']*["'][^>]*>\s*([^<]+?)\s*<\/div>/i;
const PRICE_RE = /class=["'][^"']*table-cell-value[^"']*icon-ton[^"']*["'][^>]*>\s*([\d,]+(?:\.\d+)?)\s*<\/div>/i;
const TIME_RE = /<time\b[^>]*datetime=["']([^"']+)["']/i;
const IMAGE_RE = /<img\b[^>]*src=["']([^"']+)["']/i;

function decodeHtml(value = "") {
  return value
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
    .trim();
}
function toTimestamp(value) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}
function absoluteUrl(value) {
  if (!value) return null;
  try { return new URL(value, BASE).href; } catch { return null; }
}

export class FragmentCatalog {
  constructor(cookie = "") { this.cookie = cookie; }

  async fetchHtml(url) {
    const headers = {
      accept: "text/html,application/xhtml+xml",
      "user-agent": "Mozilla/5.0 (compatible; FragmentBlackScanner/1.0)",
      referer: BASE + "/"
    };
    if (this.cookie) headers.cookie = this.cookie;
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const html = await response.text();
    if (response.status === 403 || response.status === 429) {
      throw new Error(`Fragment denied the public page (HTTP ${response.status}); scanner will not bypass access controls.`);
    }
    if (!response.ok) throw new Error(`Fragment HTTP ${response.status}: ${html.slice(0, 180)}`);
    if (!html.includes("tm-row-selectable") && !html.includes("/username/")) {
      throw new Error(`Fragment page markup not recognized (HTTP ${response.status}, ${html.length} chars).`);
    }
    return html;
  }

  parseUsernameRows(html, limit = 50, expected = "all") {
    const rows = [];
    const seen = new Set();
    for (const match of html.matchAll(ROW_RE)) {
      const block = match[1];
      const href = block.match(USERNAME_HREF_RE);
      if (!href) continue;
      const slug = decodeHtml(href[1]).replace(/\/$/, "");
      if (!slug || seen.has(slug)) continue;
      const priceMatch = block.match(PRICE_RE);
      if (!priceMatch) continue;
      const price = Number(priceMatch[1].replace(/,/g, ""));
      if (!Number.isFinite(price)) continue;
      const displayMatch = block.match(DISPLAY_RE);
      const timeMatch = block.match(TIME_RE);
      const imageMatch = block.match(IMAGE_RE);
      const isForSale = /tm-status-avail/.test(block);
      const isAuction = !isForSale;
      if (expected === "auction" && !isAuction) continue;
      if (expected === "sale" && isAuction) continue;
      seen.add(slug);
      const username = decodeHtml(displayMatch?.[1] || slug).replace(/^@/, "");
      rows.push({
        slug, username,
        price_ton: price,
        min_bid_ton: isAuction ? price : null,
        auction_end: isAuction ? toTimestamp(timeMatch?.[1]) : null,
        is_auction: isAuction,
        status: isAuction ? "on_auction" : "for_sale",
        url: `${BASE}/username/${slug}`,
        image_url: absoluteUrl(imageMatch?.[1]) || `https://nft.fragment.com/username/${slug}.webp`
      });
      if (rows.length >= limit) break;
    }
    return rows;
  }

  async listUsernames({ limit = 50, sort = "price", filter = "all" } = {}) {
    const sortParam = sort === "recent" ? "recent" : "price";
    const filters = filter === "all" ? ["auction", "sale"] : [filter];
    const collected = [];
    const seen = new Set();
    const diagnostics = [];
    for (const currentFilter of filters) {
      if (!["auction", "sale"].includes(currentFilter)) {
        throw new Error(`Unsupported username filter: ${currentFilter}`);
      }
      const url = `${BASE}/usernames?sort=${sortParam}&filter=${currentFilter}`;
      const html = await this.fetchHtml(url);
      const rows = this.parseUsernameRows(html, limit, currentFilter);
      diagnostics.push({ filter: currentFilter, htmlChars: html.length, parsedRows: rows.length });
      for (const item of rows) {
        if (seen.has(item.slug)) continue;
        seen.add(item.slug);
        collected.push(item);
      }
    }
    if (sortParam === "price") collected.sort((a,b) => a.price_ton - b.price_ton);
    return { items: collected.slice(0, limit), diagnostics };
  }
}
