const BASE = "https://fragment.com";

export class FragmentCatalog {
  constructor(cookie = "") {
    this.cookie = cookie;
  }

  async request(path, params = {}) {
    const url = new URL(path, BASE);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }

    const headers = {
      "accept": "application/json, text/plain, */*",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36",
      "referer": `${BASE}/`
    };
    if (this.cookie) headers.cookie = this.cookie;

    const res = await fetch(url, { headers, signal: AbortSignal.timeout(25000) });
    const text = await res.text();

    if (res.status === 403 || res.status === 429) {
      throw new Error(`Fragment blocked the request (HTTP ${res.status}). Slow down or verify access in a browser.`);
    }
    if (!res.ok) throw new Error(`Fragment HTTP ${res.status}: ${text.slice(0, 250)}`);

    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`Fragment returned HTML instead of JSON for ${url.pathname}. The unofficial endpoint may have changed or require verification.`);
    }
  }

  async listUsernames({ limit = 50, sort = "price", filter = "all" } = {}) {
    // Unofficial/undocumented request shape: verify against an allowed public response before production use.
    return this.request("/api", {
      method: "getUsernames",
      type: "username",
      sort,
      filter,
      limit
    });
  }

  async getAuctionInfo(slug) {
    return this.request("/api", { method: "getAuctionInfo", type: "username", slug });
  }
}
