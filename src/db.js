import Database from "better-sqlite3";

export function openDb(path) {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS usernames (
      slug TEXT PRIMARY KEY, username TEXT NOT NULL, price_ton REAL,
      min_bid_ton REAL, auction_end INTEGER, is_auction INTEGER,
      status TEXT, url TEXT, image_url TEXT, background TEXT,
      confidence REAL, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL,
      notified INTEGER DEFAULT 0, raw TEXT
    );
  `);

  const upsert = db.prepare(`
    INSERT INTO usernames (
      slug,username,price_ton,min_bid_ton,auction_end,is_auction,status,url,
      image_url,background,confidence,first_seen,last_seen,raw
    ) VALUES (
      @slug,@username,@price_ton,@min_bid_ton,@auction_end,@is_auction,@status,@url,
      @image_url,@background,@confidence,@now,@now,@raw
    )
    ON CONFLICT(slug) DO UPDATE SET
      username=excluded.username,price_ton=excluded.price_ton,
      min_bid_ton=excluded.min_bid_ton,auction_end=excluded.auction_end,
      is_auction=excluded.is_auction,status=excluded.status,url=excluded.url,
      image_url=excluded.image_url,background=excluded.background,
      confidence=excluded.confidence,last_seen=excluded.last_seen,raw=excluded.raw
  `);

  return {
    upsert: row => upsert.run({ ...row, is_auction: row.is_auction ? 1 : 0 }),
    get: slug => db.prepare("SELECT * FROM usernames WHERE slug=?").get(slug),
    markNotified: slug => db.prepare("UPDATE usernames SET notified=1 WHERE slug=?").run(slug),
    black: () => db.prepare("SELECT * FROM usernames WHERE background='black' ORDER BY price_ton ASC").all(),
    pending: () => db.prepare("SELECT * FROM usernames WHERE background='black' AND notified=0 ORDER BY first_seen ASC").all(),
    close: () => db.close()
  };
}
