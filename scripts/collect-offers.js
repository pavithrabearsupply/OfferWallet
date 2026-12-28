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
// Overseas merchants whose names don't mention a country (mostly Visa Thailand / Asia campaigns).
const OVERSEAS_MERCHANT = /sukhumvit|siam paragon|siam center|siam discovery|chidlom|emquartier|king power|everrich|\bbo\.?lan\b|apsara cruise|okura cruise|health land|airportels|primex fast track|pullman hotel g|lanserhof|lotte world|centara|^(grab|central|central department stores|paragon department store|(the )?oasis spa)$/i;
const FOREIGN_MONEY = /\b(thb|twd|sgd|myr|aed|hkd|jpy|krw|baht)\b/i;
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAYS = ["sunday","monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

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
  if (/private banking|privilege banking|\bprvs?\b/.test(t)) return "pb";
  // "20% on Infinite cards and 15% on other credit cards" is open to everyone (the detail says more)
  const tiered = /(infinite|signature)[^.]*\band\s+\d+(\.\d+)?%?\s*(off|savings?|discount)?\s*(on\s+)?(other\s+|all\s+)?(credit|debit)/.test(t);
  const onlyInfinite = !tiered && /infinite/.test(t) && !/(signature|platinum|world|gold|classic|titanium|all |jcb)/.test(t);
  if (onlyInfinite) return "inf";
  if (tiered) return "all";
  if (/visa infinite/.test(t) && /visa signature/.test(t) && !/(world|mastercard|platinum|ultramiles)/.test(t)) return "siginf";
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
  m = n.match(/\brs\.?\s*([\d,]{3,})\s*(\/-)?\s*off\b/i);
  if (m) return `Rs ${Number(m[1].replace(/,/g, "")).toLocaleString("en-US")} off`;
  if (/buy\s*1\s*get\s*1|buy one get one|bogo/i.test(n)) return "Buy 1 get 1";
  if (/chance to win|\band win\b/i.test(n)) return "Spend & win";
  if (/cashback/i.test(n)) return "Cashback";
  return "Special offer";
}

// Last date written in the text ("31st December 2026", "31.12.2026", "31/12/2026"), for pages with no validThrough.
function endDateFromText(s) {
  const found = [];
  const re1 = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTHS.join("|")}|${MONTHS.map(x => x.slice(0, 3)).join("|")})\\.?,?\\s+(20\\d\\d)\\b`, "gi");
  for (const m of s.matchAll(re1)) found.push([+m[3], MONTHS.findIndex(x => x.startsWith(m[2].toLowerCase().slice(0, 3))) + 1, +m[1]]);
  for (const m of s.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d\d)\b/g)) found.push([+m[3], +m[2], +m[1]]);
  const ok = found.filter(([y, mo, d]) => mo >= 1 && mo <= 12 && d >= 1 && d <= 31)
    .map(([y, mo, d]) => `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`).sort();
  return ok.length ? ok[ok.length - 1] : null;
}

// Clean-ups applied to every offer, including ones already in the cache (pages are read only once).
// Returns null for things that are not local credit-card offers.
function tidy(o, key) {
  if (!o || !o.bank) return o;
  const slug = String(key || "").split("/offers/").pop();
  if (/general-terms-and-condition/.test(slug) || /^t\s*&\s*c$/i.test(o.merchant)) return null;
  if (OVERSEAS.test(o.merchant) || OVERSEAS_MERCHANT.test(o.merchant.trim()) || FOREIGN_MONEY.test(slug.replace(/-/g, " "))) return null;
  o = { ...o };
  let m = o.merchant.replace(/Ã‚Â|Â|Ã‚/g, "").replace(/\s+/g, " ").replace(/\s+\(/g, " (").trim();
  let x;
  if ((x = m.match(/\bwith (.+?) using ComBank\b/i))) m = x[1];
  else if ((x = m.match(/\bpay using the (.+?)(?: app)?$/i))) m = x[1];
  if (/ and win$/i.test(m)) { m = m.replace(/ and win$/i, ""); if (o.disc === "Special offer") o.disc = "Spend & win"; }
  if ((x = m.match(/^(?:exclusive offers|enjoy exclusive savings) in (.+)$/i))) m = `Selected merchants in ${x[1]}`;
  m = m.replace(/^Exlusice\b/, "Exclusive").replace(/\s+Promo$/i, "");
  if (/^HNB, VISA$/i.test(m)) m = "Visa cardholder offers";
  if (o.bank === "hnb") m = m.replace(/\s+new$/i, ""); // HNB's "New" badge glued to the name
  if (/^HNB Credit Cards$/i.test(m)) {
    const at = [[/any-solar-merchant/, "Solar merchants"], [/at-bansons/, "Bansons"], [/wanigarathna-trade/, "Wanigarathna Trade Centre"], [/for-any-hnb-credit-card/, "Any merchant"]].find(([r]) => r.test(slug));
    if (at) m = at[1];
  }
  if ((x = m.match(/0% (?:interest )?(?:Easy Payment|Extended Settlement) Plans? (?:plan )?(?:on|at|for) (.+?)(?: over Rs\.?[\d,\/-]*)?(?: with (?:DFCC|Sampath).*)?\.?$/i))) m = x[1].charAt(0).toUpperCase() + x[1].slice(1);
  const TITLES = [[/^Make your Online Payments with ComBank/i, "Online payments"], [/^Elegance made easy with ComBank/i, "Selected jewellers"],
    [/^Settle your hospital bills with ComBank/i, "Hospital bills"], [/^Pay for your Education with ComBank/i, "Education payments"],
    [/^Explore your dream holiday destination/i, "Holiday bookings"], [/^Pay your Insurance Premiums/i, "Insurance premiums"],
    [/^Go solar and go green/i, "Solar payments"], [/^Buy now and pay later with ComBank/i, "Selected merchants"],
    [/AICPA and CIMA/i, "AICPA & CIMA fees"], [/Student of ACCA/i, "ACCA fees"], [/Expressway Toll Payments with Q\+/i, "Expressway tolls (Q+ app)"],
    [/^Enjoy Up to 50% off Exclusive for Anagi/i, "Anagi card offers"], [/Pay Later with the new Anagi/i, "Anagi card instalments"],
    [/^Powering Sri Lanka with Smarter Technology eWis/i, "eWis"], [/^KCC - You Might Just Buy It All$/i, "Kandy City Centre (KCC)"]];
  for (const [r, v] of TITLES) if (r.test(m)) { m = v; break; }
  if (/^visa$/i.test(m) && /agoda/.test(slug)) m = "Agoda";
  o.merchant = /^(your|selected)\b/.test(m) ? m.charAt(0).toUpperCase() + m.slice(1) : m;
  // discounts
  if (o.disc === "Special offer") {
    if ((x = slug.match(/(?:^|-)rs-(\d[\d-]*?)-off\b/))) o.disc = `Rs ${Number(x[1].replace(/-/g, "")).toLocaleString("en-US")} off`;
    else if (/chance-to-win/.test(slug)) o.disc = "Spend & win";
  }
  if (/fuel-surcharge/.test(slug) && /^0% instal/i.test(o.disc)) { o.disc = "Fuel surcharge rebate"; o.cat = "auto"; }
  // categories
  if (/^0%/.test(o.disc) && !/surcharge/i.test(o.disc)) o.cat = "plans";
  else if (/salon|estheti|clinic|hospital/i.test(o.merchant) && o.cat === "hotels") o.cat = "wellness";
  else if (/jets|travel|tours|airline|fare\b/i.test(o.merchant) && o.cat === "fashion") o.cat = "hotels";
  else if (/homemart|hardware|\btiles\b/i.test(o.merchant) && o.cat === "fashion") o.cat = "home";
  else if (/lounge ?key|dragonpass/i.test(o.merchant)) o.cat = "hotels";
  else if (/online payments|mytickets/i.test(o.merchant)) o.cat = "online";
  else if (o.disc === "Spend & win" && o.cat === "jewellery") o.cat = "fashion";
  else if (o.cat === "other" && /dine-in only/i.test(o.detail || "")) o.cat = "dining";
  else if (/^(www\.)?(daraz|takas|wasi|kapruka)\.(lk|com)$|^daraz$/i.test(o.merchant)) o.cat = "online";
  else if (/beach|resort|hotel|villa\b|glamping|bungalow|cabana/i.test(o.merchant) && o.cat === "fashion") o.cat = "hotels";
  // "On 30 Jun" that is just the end date of a long-running offer, not a single valid day
  if (o.ends && (x = (o.detail || "").match(/^On (\d{1,2}) ([A-Z][a-z]{2})(?: · |$)/))) {
    const [y, mo, d] = o.ends.split("-").map(Number);
    if (+x[1] === d && MONTHS[mo - 1].startsWith(x[2].toLowerCase()) && new Date(o.ends) - Date.now() > 31 * 864e5) o.detail = o.detail.replace(/^On [^·]+(· )?/, "").trim();
  }
  // eligibility
  if (/(^|-)prvs?(-|$)|(^|-)priority-circle(-|$)/.test(slug)) o.elig = "pb";
  if (/jcb/.test(slug) && o.elig === "inf") o.elig = "all";
  if (/(infinite|signature)-[a-z-]*cards?-and-\d+-savings/.test(slug)) o.elig = "all";
  if ((o.bank === "hnb" || o.bank === "peoples") && o.elig === "sigworld" && /signature(-lk|-h-sports)?\/?$/.test(slug)) o.elig = "all";
  if (/visa infinite and visa signature/i.test(o.merchant) && o.elig === "sigworld") o.elig = "siginf";
  return o;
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
  const big = (html.match(/class="big-deal">([^<]*)</) || [])[1];
  const src = (html.match(/href="(https?:\/\/(?!card-offers\.lk)[^"]+)"[^>]*>\s*View on/) || [])[1];
  const summary = text((html.match(/<p class="summary">([\s\S]*?)<\/p>/) || [])[1]);
  const termsStart = html.indexOf("full terms");
  const terms = termsStart > 0 ? text(html.slice(termsStart, termsStart + 12000)).slice(0, 3000) : "";
  const elig = (terms.match(/Eligible Card[^:]*:\s*([^.]{0,250})/i) || [])[1] || terms.match(/valid (?:only )?for ([^.]{0,200}card[^.]{0,80})/i)?.[1] || "";
  const scan = (summary + " " + terms).toLowerCase();
  if (FOREIGN_MONEY.test(name + " " + summary)) return { skip: "overseas" };
  const ends = (ld.validThrough || "").slice(0, 10) || endDateFromText(summary + " " + terms);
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
  if (process.argv[2] === "--tidy-only") { // re-apply tidy() to the cache and offers.json without fetching anything
    const cache = JSON.parse(fs.readFileSync(CACHE, "utf8"));
    for (const u of Object.keys(cache)) if (cache[u] && cache[u].bank) cache[u] = tidy(cache[u], u) || { skip: "not-local-offer" };
    fs.writeFileSync(CACHE, JSON.stringify(cache).replace(/\},"/g, '},\n"'));
    const cur = JSON.parse(fs.readFileSync(OFFERS, "utf8"));
    const manual = cur.offers.filter(o => o.elig === "sla" || /^All .+ offers$/.test(o.merchant));
    const seen = new Set(), out = [];
    for (const o of [...Object.values(cache).filter(o => o && o.bank && (!o.ends || o.ends >= cur.updated)), ...manual]) {
      const k = [o.bank, o.merchant, o.disc, o.ends].join("|").toLowerCase();
      if (!seen.has(k)) { seen.add(k); out.push(o); }
    }
    fs.writeFileSync(OFFERS, JSON.stringify({ updated: cur.updated, offers: out }).replace(/\},\{/g, "},\n{"));
    console.log(`offers.json: ${cur.offers.length} -> ${out.length}`);
    return;
  }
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
    if (r.status === 200 && r.body) { const p = parse(r.body, bank); cache[u] = p.offer ? (tidy(p.offer, u) || { skip: "not-local-offer" }) : { skip: p.skip }; fetched++; }
    else failed++;
    await sleep(DELAY_MS);
  }
  for (const u of Object.keys(cache)) if (cache[u] && cache[u].bank) cache[u] = tidy(cache[u], u) || { skip: "not-local-offer" };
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
