// OfferWallet daily collector.
// Reads the public card-offers.lk sitemap, opens only offer pages it has not seen before
// (politely: one request at a time, ~1 per second, identified as OfferWalletBot),
// and rebuilds offers.json. Run from the repo root:  node scripts/collect-offers.js
// Options: --parse-file <path> <bank>   parse one saved page and print the result (for testing)
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const OFFERS = path.join(ROOT, "offers.json");
const CACHE = path.join(ROOT, "data", "collector-cache.json");
const SITEMAP = "https://card-offers.lk/sitemap.xml";
const UA = "OfferWalletBot/1.0 (+https://offerwallet.online)";
const BANKS = ["boc", "ntb", "dfcc", "seylan", "sampath", "combank", "hnb", "ndb", "peoples"];
const DELAY_MS = 1000;
const MAX_NEW_PER_RUN = 4000;
const MIN_SITEMAP_OFFERS = 500; // below this, assume something is wrong and change nothing
const LISTING = {
  sampath: "https://www.sampath.lk/sampath-cards/credit-card-offer",
  combank: "https://www.combank.lk/rewards-promotions",
  hnb: "https://www.hnb.lk/personal/promotions/card-promotions",
  ndb: "https://www.ndbbank.com/cards/card-offers",
  peoples: "https://www.peoplesbank.lk/promotions/",
  boc: "https://www.boc.lk/personal-banking/card-offers",
  ntb: "https://www.nationstrust.com/promotions",
  dfcc: "https://www.dfcc.lk/en/visa-offers",
  seylan: "https://www.seylan.lk/promotions",
};
const OVERSEAS = /\b(singapore|thailand|bangkok|malaysia|kuala lumpur|maldives|dubai|abu dhabi|uae|qatar|india|chennai|mumbai|delhi|japan|tokyo|korea|seoul|taiwan|china|hong kong|vietnam|indonesia|bali|australia|london|uk|europe|usa|overseas|abroad)\b/i;
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const decode = s => String(s || "")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#0?39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&nbsp;/g, " ");
const text = s => decode(String(s || "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const todayColombo = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

async function get(url, tries = 2) {
  for (let t = 0; t < tries; t++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en" }, redirect: "follow", signal: AbortSignal.timeout(40000) });
      if (r.status === 429) { await sleep(60000); continue; }
      if (!r.ok) return { status: r.status, body: "" };
      return { status: r.status, body: await r.text() };
    } catch (e) { if (t === tries - 1) return { status: 0, body: "" }; await sleep(5000); }
  }
  return { status: 429, body: "" };
}

function category(ldCat, name) {
  const c = (ldCat || "").toLowerCase(), n = (name || "").toLowerCase();
  const pct = /\b\d+(\.\d+)?%/.test(n.replace(/\b0%/g, ""));
  if (/0%/.test(n) && /(instal|install|settlement|easy payment|epp|months)/.test(n) && !pct) return "plans";
  if (/dining|restaurant|food/.test(c)) return "dining";
  if (/supermarket|grocer/.test(c)) return "supermarket";
  if (/hotel|resort|travel|leisure|airline/.test(c)) return "hotels";
  if (/fashion|clothing|apparel|shopping|lifestyle/.test(c)) return "fashion";
  if (/online|e-?commerce|app/.test(c)) return "online";
  if (/electronic|home|furniture|appliance/.test(c)) return "home";
  if (/health|wellness|beauty|spa|salon|medical/.test(c)) return "wellness";
  if (/jewel/.test(c)) return "jewellery";
  if (/auto|vehicle|fuel|tyre/.test(c)) return "auto";
  if (/0%/.test(n) && /(instal|install|settlement)/.test(n) && !pct) return "plans";
  return "other";
}

function eligibility(bank, cards, eligText) {
  const t = (eligText || "").toLowerCase();
  const premium = /premium/i.test(cards);
  const visa = /visa/i.test(cards), mc = /mastercard/i.test(cards), amex = /\bamex\b|american express/i.test(cards);
  if (/private banking|privilege banking/.test(t)) return "pb";
  const onlyInfinite = /infinite/.test(t) && !/(signature|platinum|world|gold|classic|titanium|all )/.test(t);
  if (onlyInfinite) return "inf";
  if (bank === "sampath") {
    if (/ultramiles/.test(t)) return /(signature|infinite|world)/.test(t) && !/(mastercard, visa credit|visa credit card|all sampath)/.test(t) ? "sigamex" : "ultra";
    if (premium) return "sigworld";
    if (mc && !visa) return "mc";
    if (visa && !mc) return "visa";
    return "mcvisa";
  }
  if (premium) return "sigworld";
  const nets = [visa, mc, amex].filter(Boolean).length;
  if (nets === 1) return mc ? "mc" : visa ? "visa" : "amex";
  if (nets === 2 && !amex && (bank === "ntb" || bank === "sampath")) return "mcvisa";
  return "all";
}

function discount(bigDeal, name) {
  if (bigDeal) return bigDeal.replace(/\s*off\b.*$/i, "").replace(/^up to/i, "Up to").trim() || bigDeal;
  const n = name || "";
  let m = n.match(/(up to\s*)?\d+(\.\d+)?%/i);
  if (m && !/^0%/.test(m[0].replace(/up to\s*/i, ""))) return (m[1] ? "Up to " : "") + m[0].replace(/up to\s*/i, "");
  m = n.match(/(up to\s*)?(\d+)\s*months?\s*0%|0%[^.]{0,40}?(\d+)\s*months?/i);
  if (m) return `0% up to ${m[2] || m[3]} months`;
  if (/buy\s*1\s*get\s*1|buy one get one|bogo/i.test(n)) return "Buy 1 get 1";
  if (/cashback/i.test(n)) return "Cashback";
  return "Special offer";
}

function parse(html, bank) {
  const lds = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) { try { lds.push(JSON.parse(m[1])); } catch (e) {} }
  const ld = lds.find(x => x["@type"] === "Offer");
  if (!ld) return { skip: "no-offer-data" };
  const facts = {};
  const ul = (html.match(/<ul class="facts">([\s\S]*?)<\/ul>/) || [])[1] || "";
  for (const m of ul.matchAll(/<li><span>([\s\S]*?)<\/span><span>([\s\S]*?)<\/span><\/li>/g)) facts[text(m[1])] = text(m[2]);
  const name = decode(ld.name || "");
  const cards = facts["Cards"] || "";
  if (cards && !/credit/i.test(cards)) return { skip: "debit-only" };
  const merchant = decode((ld.seller && ld.seller.name) || (name.split(/ at /i).pop()) || name).trim();
  if (OVERSEAS.test(merchant) || OVERSEAS.test(name)) return { skip: "overseas" };
  const ends = (ld.validThrough || "").slice(0, 10) || null;
  const big = (html.match(/class="big-deal">([^<]*)</) || [])[1];
  const src = (html.match(/href="(https?:\/\/(?!card-offers\.lk)[^"]+)"[^>]*>\s*View on/) || [])[1];
  const summary = text((html.match(/<p class="summary">([\s\S]*?)<\/p>/) || [])[1]);
  const termsStart = html.indexOf("full terms");
  const terms = termsStart > 0 ? text(html.slice(termsStart, termsStart + 12000)).slice(0, 3000) : "";
  const elig = (terms.match(/Eligible Card[^:]*:\s*([^.]{0,250})/i) || [])[1] || terms.match(/valid (?:only )?for ([^.]{0,200}card[^.]{0,80})/i)?.[1] || "";
  const scan = (summary + " " + terms).toLowerCase();
  const days = DAYS.map((d, i) => new RegExp(`(every|on|all)\\s+${d}s?\\b|\\b${d}s\\b`).test(scan) ? i : -1).filter(i => i >= 0);
  const bits = [];
  if (facts["Valid on"]) bits.push("On " + facts["Valid on"]);
  if (facts["Applies to"]) bits.push(facts["Applies to"]);
  if (facts["Minimum spend"]) bits.push("Min bill " + facts["Minimum spend"]);
  if (facts["Maximum saving"]) bits.push("Max saving " + facts["Maximum saving"]);
  if (/premium/i.test(cards) && bank !== "sampath") bits.push("Premium cards only");
  return {
    offer: {
      bank, merchant, cat: category(ld.category, name), disc: discount(big, name),
      detail: bits.join(" · ").slice(0, 160), ends: ends && /^\d{4}-\d{2}-\d{2}$/.test(ends) ? ends : null,
      url: src || (ld.offeredBy && ld.offeredBy.url) || LISTING[bank], elig: eligibility(bank, cards, elig || name), days: days.length === 7 ? [] : days,
    },
  };
}

async function main() {
  if (process.argv[2] === "--parse-file") {
    console.log(JSON.stringify(parse(fs.readFileSync(process.argv[3], "utf8"), process.argv[4] || "sampath"), null, 1));
    return;
  }
  const today = todayColombo();
  const sm = await get(SITEMAP);
  const urls = [...sm.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]).filter(u => /\/offers\//.test(u));
  const ours = urls.filter(u => BANKS.includes(u.split("/offers/")[1].split("-")[0]))
    .filter(u => { const s = u.split("/offers/")[1]; return !/debit/.test(s) || /credit/.test(s); });
  if (ours.length < MIN_SITEMAP_OFFERS) { console.log(`Sitemap gave only ${ours.length} offers (HTTP ${sm.status}); leaving offers.json unchanged.`); process.exitCode = 0; return; }

  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(CACHE, "utf8")); } catch (e) {}
  const live = new Set(ours);
  let removed = 0;
  for (const u of Object.keys(cache)) if (!live.has(u)) { delete cache[u]; removed++; }
  const todo = ours.filter(u => !(u in cache)).slice(0, MAX_NEW_PER_RUN);
  let fetched = 0, failed = 0;
  for (const u of todo) {
    const bank = u.split("/offers/")[1].split("-")[0];
    const r = await get(u);
    if (r.status === 200 && r.body) { const p = parse(r.body, bank); cache[u] = p.offer ? p.offer : { skip: p.skip }; fetched++; }
    else failed++;
    await sleep(DELAY_MS);
  }
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, JSON.stringify(cache).replace(/\},"/g, '},\n"'));

  const cur = JSON.parse(fs.readFileSync(OFFERS, "utf8"));
  const manual = cur.offers.filter(o => o.elig === "sla" || /^All .+ offers$/.test(o.merchant));
  const collected = Object.values(cache).filter(o => o && o.bank && (!o.ends || o.ends >= today));
  const seen = new Set(), out = [];
  for (const o of [...collected, ...manual]) {
    const k = [o.bank, o.merchant, o.disc, o.ends].join("|").toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push(o); }
  }
  const before = new Set(cur.offers.map(o => [o.bank, o.merchant, o.disc, o.ends].join("|").toLowerCase()));
  const added = out.filter(o => !before.has([o.bank, o.merchant, o.disc, o.ends].join("|").toLowerCase())).length;
  fs.writeFileSync(OFFERS, JSON.stringify({ updated: today, offers: out }).replace(/\},\{/g, "},\n{"));
  const per = {}; out.forEach(o => per[o.bank] = (per[o.bank] || 0) + 1);
  console.log(`Sitemap offers: ${ours.length}. New pages read: ${fetched} (failed ${failed}, left for tomorrow ${Math.max(0, ours.filter(u => !(u in cache)).length)}). Gone from sitemap: ${removed}.`);
  console.log(`offers.json: ${out.length} live offers (${added} new vs yesterday). Per bank: ${JSON.stringify(per)}`);
}
main().catch(e => { console.error(e); process.exit(1); });
