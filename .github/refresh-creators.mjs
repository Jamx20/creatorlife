import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const HOST = "creatorlife.directory";
const ORIGIN = `https://${HOST}`;
const LISTINGS_URL = "https://creatorlife-forms.noteli-cron.workers.dev/listings";
const NICHES = [
  ["cosplay", "Cosplay"],
  ["fitness", "Fitness"],
  ["alt-goth", "Alt/Goth"],
  ["curvy", "Curvy"],
  ["gamer", "Gamer"],
  ["fetish-kink", "Fetish/Kink"],
  ["solo", "Solo"],
  ["couples", "Couples"],
  ["free-trial", "Free Trial"],
];

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeXml(value) {
  return escapeHtml(value);
}

function nicheInfo(name) {
  const value = String(name || "").trim().toLowerCase();
  if (!value) return null;
  const match = NICHES.find(([slug, label]) => slug === value || label.toLowerCase() === value);
  return match ? { slug: match[0], name: match[1] } : null;
}

function slugOf(handle) {
  return String(handle).trim().toLowerCase();
}

function asText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function parseListings(payload) {
  const raw = Array.isArray(payload) ? payload : Array.isArray(payload?.listings) ? payload.listings : null;
  if (!raw) return null;
  const listings = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const handle = asText(item.handle).replace(/^@+/, "");
    if (!/^[A-Za-z0-9._-]+$/.test(handle)) continue;
    let fanslyUrl = asText(item.fansly_url) || asText(item.fanslyUrl) || `https://fansly.com/${handle}`;
    try {
      const parsed = new URL(fanslyUrl);
      if (parsed.hostname.replace(/^www\./i, "") !== "fansly.com") continue;
      fanslyUrl = parsed.toString();
    } catch {
      continue;
    }
    listings.push({
      handle,
      fanslyUrl,
      niche: asText(item.niche),
      pageType: asText(item.page_type) || asText(item.pageType),
      freeTrial: item.free_trial === true || asText(item.free_trial).toLowerCase() === "true" || asText(item.free_trial).toLowerCase() === "yes",
      createdAt: asText(item.created_at) || asText(item.createdAt),
      bio: asText(item.bio),
      badge: item.badge === true || asText(item.badge).toLowerCase() === "true" || asText(item.badge).toLowerCase() === "yes",
    });
  }
  return listings;
}

function fitTitle(full) {
  if (full.length <= 60) return full;
  const suffix = " | CreatorLife";
  const base = full.endsWith(suffix) ? full.slice(0, -suffix.length).trim() : full;
  const budget = 60 - suffix.length;
  const sliced = base.slice(0, budget);
  const cut = sliced.lastIndexOf(" ");
  const head = (cut > 18 ? sliced.slice(0, cut) : sliced).trim();
  return `${head}${suffix}`;
}

function fitDescription(text) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 160) return clean;
  const sliced = clean.slice(0, 157);
  const cut = sliced.lastIndexOf(" ");
  return `${(cut > 80 ? sliced.slice(0, cut) : sliced).trim()}…`;
}

function titleFor(listing) {
  const nicheBit = listing.niche ? `${listing.niche} creator` : "creator";
  return fitTitle(`${listing.handle} on Fansly – ${nicheBit} | CreatorLife`);
}

function descriptionFor(listing) {
  const place = listing.niche ? ` in ${listing.niche}` : "";
  const bio = listing.bio ? ` ${listing.bio}` : "";
  return fitDescription(`${listing.handle} is listed on CreatorLife${place}.${bio} View the Fansly page. 18+ only.`);
}

function peersFor(listings, listing) {
  const niche = nicheInfo(listing.niche);
  return listings
    .filter((item) => slugOf(item.handle) !== slugOf(listing.handle))
    .filter((item) => (niche ? nicheInfo(item.niche)?.slug === niche.slug : item.niche.toLowerCase() === listing.niche.toLowerCase()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.handle.localeCompare(b.handle))
    .slice(0, 6);
}

function crumbsHtml(listing) {
  const niche = nicheInfo(listing.niche);
  const parts = [
    `<li><a href="/">Home</a><span aria-hidden="true">/</span></li>`,
    `<li><a href="/directory/">Directory</a><span aria-hidden="true">/</span></li>`,
  ];
  if (niche) parts.push(`<li><a href="/category/${niche.slug}/">${escapeHtml(niche.name)}</a><span aria-hidden="true">/</span></li>`);
  parts.push(`<li><span aria-current="page">${escapeHtml(listing.handle)}</span></li>`);
  return `<nav class="crumbs" aria-label="Breadcrumb"><ol>${parts.join("")}</ol></nav>`;
}

function profileHtml(listing, peers) {
  const niche = nicheInfo(listing.niche);
  const tags = [
    listing.niche
      ? `<li>${niche ? `<a href="/category/${niche.slug}/">${escapeHtml(listing.niche)}</a>` : escapeHtml(listing.niche)}</li>`
      : "",
    listing.pageType ? `<li>${escapeHtml(listing.pageType)}</li>` : "",
    listing.badge ? "<li>Badge</li>" : "",
  ].filter(Boolean);
  const more = niche
    ? `<a class="text-cyan underline" href="/category/${niche.slug}/">More ${escapeHtml(niche.name)} creators</a>`
    : `<a class="text-cyan underline" href="/directory/">Browse the directory</a>`;
  const peerBlock =
    peers.length === 0
      ? ""
      : `<section class="mt-10"><h2 class="font-display text-2xl font-extrabold">Other ${escapeHtml(listing.niche || "listed")} creators</h2><ul class="mt-4 grid list-none gap-2 p-0 sm:grid-cols-2">${peers
          .map(
            (peer) =>
              `<li><a class="post-card" href="/creator/${slugOf(peer.handle)}/"><p class="post-title">${escapeHtml(peer.handle)}</p>${peer.niche ? `<p class="text-sm text-fog">${escapeHtml(peer.niche)}</p>` : ""}</a></li>`,
          )
          .join("")}</ul></section>`;
  return `${crumbsHtml(listing)}
          <p class="eyebrow mt-6">Fansly creator</p>
          <h1 class="mt-3 font-display text-4xl font-extrabold tracking-tight md:text-5xl">${escapeHtml(listing.handle)}</h1>
          <p class="mt-2 text-sm text-fog">@${escapeHtml(listing.handle)}</p>
          <ul class="tag-row mt-4">${tags.join("")}</ul>
          ${listing.bio ? `<p class="lede mt-4 max-w-2xl">${escapeHtml(listing.bio)}</p>` : ""}
          <div class="mt-6 flex flex-col gap-3 sm:max-w-xs"><a class="btn btn-primary" href="${escapeHtml(listing.fanslyUrl)}" rel="nofollow sponsored noopener" target="_blank">View on Fansly</a></div>
          <p class="mt-6 text-sm">${more}</p>
          ${peerBlock}
          <p class="mt-8 text-sm"><a class="text-cyan underline" href="/#list">Are you a creator? List free</a></p>`;
}

function profileLd(listing) {
  const slug = slugOf(listing.handle);
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: `${ORIGIN}/creator/${slug}/`,
    mainEntity: { "@type": "Person", name: listing.handle, url: listing.fanslyUrl },
  };
}

function breadcrumbLd(listing) {
  const niche = nicheInfo(listing.niche);
  const slug = slugOf(listing.handle);
  const items = [
    { name: "Home", path: "/" },
    { name: "Directory", path: "/directory/" },
  ];
  if (niche) items.push({ name: niche.name, path: `/category/${niche.slug}/` });
  items.push({ name: listing.handle, path: `/creator/${slug}/` });
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: `${ORIGIN}${item.path === "/" ? "/" : item.path}`,
    })),
  };
}

function setAttr(html, pattern, value) {
  return html.replace(pattern, `$1${escapeHtml(value)}$2`);
}

function render(template, listing, peers) {
  const title = titleFor(listing);
  const description = descriptionFor(listing);
  const canonical = `${ORIGIN}/creator/${slugOf(listing.handle)}/`;
  let html = template;
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`);
  html = setAttr(html, /(<meta name="description" content=")[^"]*(")/, description);
  html = setAttr(html, /(<meta property="og:title" content=")[^"]*(")/, title);
  html = setAttr(html, /(<meta property="og:description" content=")[^"]*(")/, description);
  html = setAttr(html, /(<meta property="og:url" content=")[^"]*(")/, canonical);
  html = setAttr(html, /(<meta name="twitter:title" content=")[^"]*(")/, title);
  html = setAttr(html, /(<meta name="twitter:description" content=")[^"]*(")/, description);
  html = setAttr(html, /(<link rel="canonical" href=")[^"]*(")/, canonical);
  html = html.replace(/<!--PROFILE-->[\s\S]*?<!--\/PROFILE-->/, `<!--PROFILE-->${profileHtml(listing, peers)}<!--/PROFILE-->`);
  html = html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (full, json) => {
    let data;
    try {
      data = JSON.parse(json);
    } catch {
      return full;
    }
    if (data["@type"] === "ProfilePage") return `<script type="application/ld+json">${JSON.stringify(profileLd(listing)).replace(/</g, "\\u003c")}</script>`;
    if (data["@type"] === "BreadcrumbList") return `<script type="application/ld+json">${JSON.stringify(breadcrumbLd(listing)).replace(/</g, "\\u003c")}</script>`;
    return full;
  });
  return html;
}

function itemList(name, listings) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    itemListElement: listings.map((listing, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: listing.handle,
      url: `${ORIGIN}/creator/${slugOf(listing.handle)}/`,
    })),
  };
}

function walkHtml(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === ".github") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkHtml(full, out);
    else if (entry.name.endsWith(".html")) out.push(full);
  }
  return out;
}

function writeIfChanged(file, next) {
  const previous = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  if (previous === next) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next);
  return true;
}

function isFreeTrialListing(listing) {
  const pageType = listing.pageType.toLowerCase();
  return listing.freeTrial || pageType === "free" || pageType === "free_trial" || pageType === "free-trial" || pageType === "trial" || pageType === "free trial";
}

function categoryHasListing(slug, listings) {
  if (slug === "free-trial") return listings.some(isFreeTrialListing);
  return listings.some((listing) => nicheInfo(listing.niche)?.slug === slug);
}

function setRobots(html, value) {
  return html.replace(/<meta name="robots" content="[^"]*">/, `<meta name="robots" content="${value}">`);
}

function syncCategoryIndexing(listings, changed) {
  const sitemapPath = path.join(ROOT, "sitemap.xml");
  let xml = fs.existsSync(sitemapPath) ? fs.readFileSync(sitemapPath, "utf8") : "";
  const today = new Date().toISOString().slice(0, 10);
  for (const [slug] of NICHES) {
    const file = path.join(ROOT, "category", slug, "index.html");
    if (!fs.existsSync(file)) continue;
    const indexed = categoryHasListing(slug, listings);
    const html = fs.readFileSync(file, "utf8");
    const next = setRobots(html, indexed ? "index, follow" : "noindex, follow");
    const loc = `${ORIGIN}/category/${slug}/`;
    if (writeIfChanged(file, next)) changed.push(loc);
    if (!xml) continue;
    const present = xml.includes(`<loc>${loc}</loc>`);
    if (indexed && !present) {
      xml = xml.replace("</urlset>", `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${today}</lastmod>\n  </url>\n</urlset>`);
    } else if (!indexed && present) {
      const escaped = loc.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      xml = xml.replace(new RegExp(`\\n  <url>\\n    <loc>${escaped}<\\/loc>[\\s\\S]*?\\n  <\\/url>`), "");
    }
  }
  if (xml) writeIfChanged(sitemapPath, xml);
}

async function main() {
  const response = await fetch(LISTINGS_URL, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) {
    console.error(`listings fetch failed: ${response.status}`);
    process.exit(1);
  }
  const listings = parseListings(await response.json());
  if (!listings) {
    console.error("listings payload was not an array");
    process.exit(1);
  }
  const templatePath = path.join(ROOT, ".github", "creator-template.html");
  if (!fs.existsSync(templatePath)) {
    console.error("missing .github/creator-template.html");
    process.exit(1);
  }
  const template = fs.readFileSync(templatePath, "utf8");
  const live = new Set(listings.map((listing) => slugOf(listing.handle)));
  const changed = [];
  for (const listing of listings) {
    const slug = slugOf(listing.handle);
    const file = path.join(ROOT, "creator", slug, "index.html");
    const html = render(template, listing, peersFor(listings, listing));
    if (writeIfChanged(file, html)) changed.push(`${ORIGIN}/creator/${slug}/`);
  }
  const creatorRoot = path.join(ROOT, "creator");
  if (fs.existsSync(creatorRoot)) {
    for (const entry of fs.readdirSync(creatorRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (live.has(entry.name)) continue;
      const file = path.join(creatorRoot, entry.name, "index.html");
      const html = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
      if (html.includes('http-equiv="refresh"') || html.includes("http-equiv='refresh'")) continue;
      fs.rmSync(path.join(creatorRoot, entry.name), { recursive: true, force: true });
      changed.push(`${ORIGIN}/creator/${entry.name}/`);
    }
  }
  const sitemapPath = path.join(ROOT, "sitemap.xml");
  if (fs.existsSync(sitemapPath)) {
    let xml = fs.readFileSync(sitemapPath, "utf8");
    xml = xml.replace(/\n  <url>\n    <loc>https:\/\/creatorlife\.directory\/creator\/[^<]+<\/loc>[\s\S]*?\n  <\/url>/g, "");
    const today = new Date().toISOString().slice(0, 10);
    const blocks = listings
      .map(
        (listing) =>
          `  <url>\n    <loc>${ORIGIN}/creator/${slugOf(listing.handle)}/</loc>\n    <lastmod>${(listing.createdAt || today).slice(0, 10)}</lastmod>\n  </url>`,
      )
      .join("\n");
    xml = xml.replace("</urlset>", `${blocks}\n</urlset>`);
    writeIfChanged(sitemapPath, xml);
  }
  syncCategoryIndexing(listings, changed);
  const rssPath = path.join(ROOT, "rss.xml");
  if (fs.existsSync(rssPath)) {
    const rssItems = listings
      .map((listing) => {
        const link = `${ORIGIN}/creator/${slugOf(listing.handle)}/`;
        const when = new Date(listing.createdAt || Date.now());
        return `    <item>\n      <title>${escapeXml(listing.handle)} on Fansly</title>\n      <link>${link}</link>\n      <guid>${link}</guid>\n      <pubDate>${when.toUTCString()}</pubDate>\n      <description>${escapeXml(listing.bio || `${listing.handle} is listed on CreatorLife.`)}</description>\n    </item>`;
      })
      .join("\n");
    let rss = fs.readFileSync(rssPath, "utf8");
    rss = rss.replace(/<!--LIVE-CREATORS-->[\s\S]*?<!--\/LIVE-CREATORS-->/, `<!--LIVE-CREATORS-->\n${rssItems}\n<!--/LIVE-CREATORS-->`);
    writeIfChanged(rssPath, rss);
  }
  for (const file of walkHtml(ROOT)) {
    let html = fs.readFileSync(file, "utf8");
    if (!html.includes('id="live-creators"')) continue;
    html = html.replace(/<script type="application\/ld\+json" id="live-creators"([^>]*)>([\s\S]*?)<\/script>/g, (full, attrs) => {
      const niche = /data-niche="([^"]*)"/.exec(attrs)?.[1] || "all";
      const subset = niche === "all" ? listings : listings.filter((listing) => nicheInfo(listing.niche)?.slug === niche);
      const name = niche === "all" ? "CreatorLife directory" : `${NICHES.find(([slug]) => slug === niche)?.[1] || niche} on CreatorLife`;
      return `<script type="application/ld+json" id="live-creators"${attrs}>${JSON.stringify(itemList(name, subset)).replace(/</g, "\\u003c")}</script>`;
    });
    writeIfChanged(file, html);
  }
  console.log(`listings ${listings.length}; changed ${changed.length}`);
  for (const url of changed) console.log(`INDEXNOW ${url}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
