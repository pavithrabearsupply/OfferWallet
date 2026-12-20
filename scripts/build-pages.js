// Generates static, crawlable SEO pages from offers.json.
// Run from the repo root:  node scripts/build-pages.js
// Output: banks/<bank>/, banks/<bank>/<category>/, categories/<category>/, amex-offers/, ending-soon/, sitemap.xml, robots.txt
const fs = require("fs");
const path = require("path");
const SITE = "https://offerwallet.online";
const ROOT = path.resolve(__dirname, "..");
const data = JSON.parse(fs.readFileSync(path.join(ROOT, "offers.json"), "utf8"));

const BANKS = {
  boc:{name:"Bank of Ceylon",short:"BOC",color:"#9a7400",page:"https://www.boc.lk/personal-banking/card-offers",cards:[["Visa Classic","visa","classic"],["Visa Gold","visa","gold"],["Visa Platinum","visa","platinum"],["Mastercard Titanium","mc","titanium"],["World Mastercard","mc","world"]]},
  combank:{name:"Commercial Bank",short:"ComBank",color:"#1f5aa6",page:"https://www.combank.lk/rewards-promotions",cards:[["Visa Classic / Gold","visa","gold"],["Mastercard Gold","mc","gold"],["Visa Platinum","visa","platinum"],["Mastercard Platinum","mc","platinum"],["Visa Signature","visa","signature"],["World Mastercard","mc","world"],["Visa Infinite","visa","infinite"]]},
  sampath:{name:"Sampath Bank",short:"Sampath",color:"#d9650a",page:"https://www.sampath.lk/sampath-cards/credit-card-offer",cards:[["Mastercard Credit","mc","gold"],["Visa Credit","visa","gold"],["Visa Platinum","visa","platinum"],["Visa Signature","visa","signature"],["World Mastercard","mc","world"],["Visa Infinite","visa","infinite"],["Amex Platinum Ultramiles","amex","platinum"],["Amex Everyday","amex","classic"]]},
  hnb:{name:"HNB (Hatton National Bank)",short:"HNB",color:"#0060af",page:"https://www.hnb.lk/personal/promotions/card-promotions",cards:[["Visa Credit","visa","gold"],["Mastercard Credit","mc","gold"],["Visa Platinum","visa","platinum"],["Visa Signature","visa","signature"]]},
  seylan:{name:"Seylan Bank",short:"Seylan",color:"#b3123a",page:"https://www.seylan.lk/promotions",cards:[["Visa Gold","visa","gold"],["Mastercard Freedom","mc","gold"],["Visa Platinum","visa","platinum"],["World Mastercard","mc","world"],["Visa Signature","visa","signature"],["Visa Infinite","visa","infinite"]]},
  ntb:{name:"Nations Trust Bank (NTB Amex)",short:"NTB",color:"#5a2d82",page:"https://www.nationstrust.com/promotions",cards:[["American Express Gold / Blue","amex","gold"],["American Express Platinum","amex","platinum"],["Mastercard Credit","mc","world"],["Private Banking Card","mc","world",1]]},
  dfcc:{name:"DFCC Bank",short:"DFCC",color:"#c8102e",page:"https://www.dfcc.lk/en/visa-offers",cards:[["Visa Classic / Gold","visa","gold"],["Visa Platinum","visa","platinum"],["Visa Signature","visa","signature"],["Visa Infinite","visa","infinite"],["SriLankan Airlines Visa Platinum","visa","platinum",0,"sla"]]},
  ndb:{name:"NDB Bank",short:"NDB",color:"#00843d",page:"https://www.ndbbank.com/cards/card-offers",cards:[["Visa Classic / Gold","visa","gold"],["Visa Platinum","visa","platinum"],["Visa Signature","visa","signature"],["Visa Infinite","visa","infinite"],["Privilege Banking Card","visa","signature",1]]},
  peoples:{name:"People's Bank",short:"People's",color:"#8a1c3b",page:"https://www.peoplesbank.lk/promotions/",cards:[["Visa Classic / Gold","visa","gold"],["Mastercard Gold","mc","gold"],["Visa Platinum","visa","platinum"],["Visa Signature","visa","signature"]]},
};
const CATS = {dining:["dining","Dining & restaurant"],supermarket:["supermarkets","Supermarket"],fashion:["fashion","Fashion & clothing"],hotels:["hotels","Hotel & travel"],wellness:["health-wellness","Health & wellness"],online:["online","Online shopping"],home:["home-electronics","Home & electronics"],jewellery:["jewellery","Jewellery"],auto:["automobile","Automobile"],plans:["instalment-plans","0% instalment plan"],other:["other","Other"]};
const ELIG={all:b=>`All ${b} credit cards`,mc:b=>`${b} Mastercard credit cards`,visa:b=>`${b} Visa cards`,mcvisa:b=>`${b} Mastercard & Visa credit cards`,plat:b=>`${b} Platinum, Signature & Infinite`,sigworld:b=>`${b} Signature, World & Infinite`,siginf:b=>`${b} Visa Signature & Infinite`,inf:b=>`${b} Visa Infinite only`,pb:b=>`${b} Private Banking cards`,ultra:b=>`${b} Mastercard & Visa credit, Amex Platinum Ultramiles`,sigamex:b=>`${b} Signature, World, Infinite & Amex Ultramiles`,sla:b=>`SriLankan Airlines ${b} Visa Platinum only`,amex:b=>`${b} American Express cards`};
function fits(card,elig){const [,net,tier,pb]=card;switch(elig){case"all":return true;case"mc":return net==="mc";case"visa":return net==="visa";case"mcvisa":return net==="mc"||net==="visa";case"plat":return["platinum","signature","infinite","world"].includes(tier);case"sigworld":return["signature","world","infinite"].includes(tier);case"siginf":return tier==="signature"||tier==="infinite";case"inf":return tier==="infinite";case"pb":return!!pb;case"ultra":return net==="mc"||net==="visa"||(net==="amex"&&tier==="platinum");case"sigamex":return["signature","world","infinite"].includes(tier)||(net==="amex"&&tier==="platinum");case"sla":return card[4]==="sla";case"amex":return net==="amex";}return false}

// today in Asia/Colombo
const today = new Date(new Date().toLocaleString("en-US",{timeZone:"Asia/Colombo"})); today.setHours(0,0,0,0);
const dleft = d => Math.round((new Date(d+"T00:00:00") - today)/864e5);
const offers = data.offers.filter(o => !o.ends || dleft(o.ends) >= 0 && !/^All .* offers$/.test(o.merchant)).filter(o=>!/^All .* offers$/.test(o.merchant)).map(o => {
  const m = o.disc.match(/(\d+(?:\.\d+)?)%/); return {...o, pct: m && !/^0%/.test(o.disc) ? parseFloat(m[1]) : 0};
});
const upd = new Date((data.updated||new Date().toISOString().slice(0,10))+"T00:00:00");
const MONTH = upd.toLocaleDateString("en-GB",{month:"long",year:"numeric"});
const UPDTXT = upd.toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"});
const ISO = data.updated;
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const fmt = d => new Date(d+"T00:00:00").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"});
const sortOffers = list => list.slice().sort((a,b)=>b.pct-a.pct || (a.ends||"9999").localeCompare(b.ends||"9999"));

function ticket(o, showBank=true){
  const b=BANKS[o.bank], dl=o.ends?dleft(o.ends):null;
  const date = o.ends ? (dl===0?"Ends today":dl<=3?`Ends in ${dl} day${dl>1?"s":""}`:`Valid until ${fmt(o.ends)}`) : "See bank for dates";
  return `<li class="t"><div class="h"><span class="d">${esc(o.disc)}</span>${showBank?`<span class="bk" style="background:${b.color}">${esc(b.short)}</span>`:""}</div>
<h3>${esc(o.merchant)}</h3>${o.detail?`<p>${esc(o.detail)}</p>`:""}<p class="el">${esc(ELIG[o.elig](b.short))}</p>
<div class="f"><span class="${dl!==null&&dl<=3?"soon":""}">${date}</span><a href="${esc(o.url)}" rel="nofollow noopener" target="_blank">View on ${esc(b.short)} site ↗</a></div></li>`;
}
const BANKLINKS = Object.entries(BANKS).map(([k,b])=>`<a href="/banks/${k}/">${esc(b.name.replace(/ \(.*\)/,""))}</a>`).join("");
const CATLINKS = Object.entries(CATS).filter(([k])=>k!=="other").map(([k,[s,l]])=>`<a href="/categories/${s}/">${esc(l)} offers</a>`).join("");

function page({url, title, desc, h1, intro, body, crumbs, faq, appLink, itemList}){
  const ld=[{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":crumbs.map((c,i)=>({"@type":"ListItem","position":i+1,"name":c[0],"item":SITE+c[1]}))}];
  if(itemList) ld.push({"@context":"https://schema.org","@type":"ItemList","name":h1,"numberOfItems":itemList.length,"itemListElement":itemList.slice(0,50).map((o,i)=>({"@type":"ListItem","position":i+1,"name":`${o.disc} at ${o.merchant} with ${BANKS[o.bank].name} cards`}))});
  if(faq&&faq.length) ld.push({"@context":"https://schema.org","@type":"FAQPage","mainEntity":faq.map(([q,a])=>({"@type":"Question","name":q,"acceptedAnswer":{"@type":"Answer","text":a}}))});
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${SITE}${url}">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${SITE}${url}"><meta property="og:image" content="${SITE}/og.png"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon-32.png" sizes="32x32"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="theme-color" content="#0e4a57">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,800&family=Inter:wght@400;600;700&display=swap">
<link rel="stylesheet" href="/assets/pages.css">
<script async src="https://www.googletagmanager.com/gtag/js?id=G-WB9LKB3WFP"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','G-WB9LKB3WFP');</script>
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g,"\\u003c")}</script>
</head><body>
<header class="hero"><div class="in"><a class="logo" href="/"><svg viewBox="0 0 32 32" aria-hidden="true"><rect x="3" y="8" width="26" height="19" rx="4" fill="#f2a33a"/><rect x="6" y="4" width="18" height="8" rx="2" fill="#fff" opacity=".85" transform="rotate(-8 15 8)"/><rect x="18" y="14" width="11" height="7" rx="3" fill="#0e4a57"/><circle cx="22" cy="17.5" r="1.6" fill="#f2a33a"/></svg>Offer<b>Wallet</b></a>
<nav class="crumbs">${crumbs.map((c,i)=>i<crumbs.length-1?`<a href="${c[1]}">${esc(c[0])}</a> ›`:`<span>${esc(c[0])}</span>`).join(" ")}</nav>
<h1>${esc(h1)}</h1><p>${intro}</p><p class="u">Updated ${UPDTXT} · checked daily</p>
${appLink?`<a class="cta" href="${appLink}">Find offers for your exact card →</a>`:""}</div></header>
<main class="in">${body}
${faq&&faq.length?`<section class="faq"><h2>Questions</h2>${faq.map(([q,a])=>`<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</section>`:""}
<section class="links"><h2>Card offers by bank</h2><div>${BANKLINKS}</div><h2>Card offers by category</h2><div>${CATLINKS}<a href="/amex-offers/">American Express offers</a><a href="/ending-soon/">Offers ending this week</a></div><h2>Invest money</h2><div><a href="/invest/">FD rates, unit trusts and investment calculator</a></div></section>
</main><footer class="in"><p>OfferWallet collects public credit card offers from Sri Lankan banks every day. We're not affiliated with any bank. Offers, minimum bills and caps can change, so check the bank's terms before you pay.</p><p><a href="/">Open OfferWallet</a> · <a href="/invest/">Invest money: FD rates and calculator</a></p></footer>
</body></html>`;
}
function write(rel, html){const f=path.join(ROOT,rel,"index.html");fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,html);urls.push(rel?`/${rel}/`:"/")}
const urls=[];
function grouped(list, showBank){
  const by={}; list.forEach(o=>(by[o.cat]=by[o.cat]||[]).push(o));
  return Object.entries(CATS).filter(([k])=>by[k]).map(([k,[s,l]])=>`<section><h2>${esc(l)} offers <small>${by[k].length}</small></h2><ul class="grid">${sortOffers(by[k]).map(o=>ticket(o,showBank)).join("")}</ul></section>`).join("");
}
const topTxt = list => sortOffers(list).filter(o=>o.pct).slice(0,3).map(o=>`${esc(o.disc)} at ${esc(o.merchant)}`).join(", ");

// clear old generated dirs
for (const d of ["banks","categories","amex-offers","ending-soon"]) fs.rmSync(path.join(ROOT,d),{recursive:true,force:true});

// Bank pages
for (const [k,b] of Object.entries(BANKS)) {
  const list = offers.filter(o=>o.bank===k); if(!list.length) continue;
  const bn=b.name.replace(/ \(.*\)/,""); const ending=list.filter(o=>o.ends&&dleft(o.ends)<=7).length;
  const cats=[...new Set(list.map(o=>CATS[o.cat][1].toLowerCase()))].slice(0,4).join(", ");
  const amex=b.cards.filter(c=>c[1]==="amex");
  const faq=[
    [`How many ${bn} credit card offers are there right now?`,`There are ${list.length} live ${bn} credit card offers as of ${UPDTXT}, covering ${cats} and more. ${ending} of them end within the next 7 days.`],
    [`Which ${bn} cards get these offers?`,`It depends on the offer. Each offer above lists the eligible ${b.short} cards. ${b.short} cards covered on OfferWallet: ${b.cards.map(c=>c[0]).join(", ")}. Pick your card on OfferWallet to see only the offers it qualifies for.`],
    ...(amex.length?[[`Are there ${bn} American Express offers?`,`Yes. ${list.filter(o=>amex.some(c=>fits(c,o.elig))).length} of the current ${b.short} offers include ${amex.map(c=>c[0]).join(" or ")} cards.`]]:[]),
    [`Is this the official ${bn} website?`,`No. OfferWallet is an independent site that lists offers from every major Sri Lankan bank in one place. Every offer links to ${bn}'s own page, which has the full terms.`],
  ];
  write(`banks/${k}`, page({url:`/banks/${k}/`,
    title:`${bn} Credit Card Offers (${MONTH}) – ${list.length} Live Deals | OfferWallet`,
    desc:`All ${list.length} current ${bn} credit card offers in one list: ${topTxt(list).replace(/&amp;/g,"&")}. Updated daily, with eligible cards and expiry dates.`,
    h1:`${bn} credit card offers`, intro:`Every live ${bn} card offer, sorted by discount. Top deals right now: ${topTxt(list)}.`,
    body:grouped(list,false), crumbs:[["OfferWallet","/"],["Banks","/"],[bn,`/banks/${k}/`]], faq, appLink:`/?bank=${k}`, itemList:sortOffers(list)}));
  // bank x category pages (only when there are at least 3)
  const byc={}; list.forEach(o=>(byc[o.cat]=byc[o.cat]||[]).push(o));
  for (const [c,l2] of Object.entries(byc)) { if(l2.length<3||c==="other") continue; const [s,lab]=CATS[c];
    write(`banks/${k}/${s}`, page({url:`/banks/${k}/${s}/`,
      title:`${bn} ${lab} Offers (${MONTH}) – ${l2.length} Card Deals | OfferWallet`,
      desc:`${l2.length} ${bn} credit card ${lab.toLowerCase()} offers: ${topTxt(l2).replace(/&amp;/g,"&")}. Eligible cards and expiry dates, updated daily.`,
      h1:`${bn} ${lab.toLowerCase()} offers`, intro:`Current ${bn} credit card ${lab.toLowerCase()} offers. Top picks: ${topTxt(l2)}.`,
      body:`<ul class="grid">${sortOffers(l2).map(o=>ticket(o,false)).join("")}</ul><p class="more"><a href="/banks/${k}/">See all ${list.length} ${bn} offers</a> · <a href="/categories/${s}/">${esc(lab)} offers from every bank</a></p>`,
      crumbs:[["OfferWallet","/"],[bn,`/banks/${k}/`],[lab,`/banks/${k}/${s}/`]], appLink:`/?bank=${k}`, itemList:sortOffers(l2)}));
  }
}
// Category pages
for (const [c,[s,lab]] of Object.entries(CATS)) {
  const list=offers.filter(o=>o.cat===c); if(!list.length||c==="other") continue;
  const by={}; list.forEach(o=>(by[o.bank]=by[o.bank]||[]).push(o));
  const body=Object.entries(BANKS).filter(([k])=>by[k]).map(([k,b])=>`<section><h2>${esc(b.name.replace(/ \(.*\)/,""))} <small>${by[k].length}</small></h2><ul class="grid">${sortOffers(by[k]).map(o=>ticket(o,true)).join("")}</ul></section>`).join("");
  write(`categories/${s}`, page({url:`/categories/${s}/`,
    title:`${lab} Credit Card Offers in Sri Lanka (${MONTH}) – ${list.length} Deals | OfferWallet`,
    desc:`${list.length} ${lab.toLowerCase()} credit card offers from ${Object.keys(by).length} Sri Lankan banks: ${topTxt(list).replace(/&amp;/g,"&")}. Compare every bank, updated daily.`,
    h1:`${lab} credit card offers in Sri Lanka`, intro:`${list.length} ${lab.toLowerCase()} offers from ${Object.keys(by).length} banks, compared in one place. Biggest right now: ${topTxt(list)}.`,
    body, crumbs:[["OfferWallet","/"],[`${lab} offers`,`/categories/${s}/`]], appLink:`/`, itemList:sortOffers(list),
    faq:[[`Which bank has the best ${lab.toLowerCase()} card offers?`,`It changes daily. Right now the biggest are ${topTxt(list).replace(/&amp;/g,"&")}. Use OfferWallet's Compare tab to see the same merchant across banks.`]]}));
}
// Amex page
{ const list=offers.filter(o=>BANKS[o.bank].cards.some(c=>c[1]==="amex"&&fits(c,o.elig)));
  write("amex-offers", page({url:"/amex-offers/", title:`American Express Card Offers in Sri Lanka (${MONTH}) – ${list.length} Deals | OfferWallet`,
    desc:`${list.length} current Amex offers in Sri Lanka from Nations Trust Bank and Sampath Bank American Express cards. Updated daily.`,
    h1:"American Express card offers in Sri Lanka", intro:`Offers that work with NTB American Express and Sampath Amex Platinum Ultramiles cards. Top deals: ${topTxt(list)}.`,
    body:grouped(list,true), crumbs:[["OfferWallet","/"],["Amex offers","/amex-offers/"]], appLink:"/", itemList:sortOffers(list)})); }
// Ending soon
{ const list=offers.filter(o=>o.ends&&dleft(o.ends)<=7).sort((a,b)=>a.ends.localeCompare(b.ends)||b.pct-a.pct);
  write("ending-soon", page({url:"/ending-soon/", title:`Credit Card Offers Ending This Week in Sri Lanka – ${list.length} Deals | OfferWallet`,
    desc:`${list.length} Sri Lankan credit card offers that end in the next 7 days. Use them before they expire.`,
    h1:"Card offers ending this week", intro:`${list.length} offers from Sri Lankan banks that end within 7 days, soonest first.`,
    body:`<ul class="grid">${list.map(o=>ticket(o,true)).join("")}</ul>`, crumbs:[["OfferWallet","/"],["Ending soon","/ending-soon/"]], appLink:"/#ending", itemList:list})); }

// sitemap + robots
const all=["/","/invest/",...urls];
fs.writeFileSync(path.join(ROOT,"sitemap.xml"),`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all.map(u=>`<url><loc>${SITE}${u}</loc><lastmod>${ISO}</lastmod><changefreq>daily</changefreq></url>`).join("\n")}\n</urlset>\n`);
fs.writeFileSync(path.join(ROOT,"robots.txt"),`User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
console.log(`Built ${urls.length} pages from ${offers.length} live offers`);
