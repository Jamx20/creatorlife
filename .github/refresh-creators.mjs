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
  const niche = nicheInfo(listing.niche);
  const nicheBit = niche ? niche.name : listing.niche || "Fansly";
  const full = `${listing.handle} Fansly – ${nicheBit} Creator Profile | CreatorLife`;
  if (full.length <= 60) return full;
  const shorter = `${listing.handle} Fansly – ${nicheBit} Profile | CreatorLife`;
  if (shorter.length <= 60) return shorter;
  return `${listing.handle} Fansly Profile | CreatorLife`;
}

function descriptionFor(listing) {
  const niche = nicheInfo(listing.niche);
  const place = niche ? ` ${niche.name}` : listing.niche ? ` ${listing.niche}` : "";
  const kind = listing.pageType ? ` This is a ${listing.pageType} page.` : "";
  return fitDescription(`${listing.handle} is a${place} Fansly creator listed on CreatorLife.${kind} Read the profile facts and open the Fansly page. 18+ only.`);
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

function pageTypeLabel(listing) {
  const value = listing.pageType.toLowerCase();
  if (!value) return "Not stated on this listing";
  if (value === "free") return "Free page";
  if (value === "paid") return "Paid page";
  if (value === "trial" || value === "free-trial" || value === "free_trial" || value === "free trial") return "Free trial";
  return listing.pageType;
}

function supportCopy(listing) {
  const name = escapeHtml(listing.handle);
  const kind = listing.pageType.toLowerCase();
  if (kind === "free") {
    return `${name} is listed as a free Fansly page. A free page is not the same thing as a free trial. Open the Fansly profile and read the current offer before you follow or subscribe. If the page later shows a paid tier, the price on Fansly is the one that counts.`;
  }
  if (kind === "paid") {
    return `${name} is listed as a paid Fansly page. Read the subscription price on Fansly before you pay. A subscription, a locked post, and a tip are different purchases. This directory does not set the price and cannot unlock content.`;
  }
  if (kind === "trial" || kind === "free-trial" || kind === "free_trial" || kind === "free trial") {
    return `${name} is listed with a free trial. A trial is a short look, not a forever-free page. Read the price the page becomes when the trial ends, and cancel on Fansly if you do not want that charge.`;
  }
  return `${name} is listed on CreatorLife, and the listing does not state a page type. Open the Fansly profile and read whether the page is free, paid, or offering a trial before you subscribe.`;
}

function profileHtml(listing, peers) {
  const niche = nicheInfo(listing.niche);
  const tags = [
    listing.niche
      ? `<li>${niche ? `<a href="/category/${niche.slug}/">${escapeHtml(niche.name)}</a>` : escapeHtml(listing.niche)}</li>`
      : "",
    listing.pageType ? `<li>${escapeHtml(listing.pageType)}</li>` : "",
    listing.badge ? "<li>Badge</li>" : "",
  ].filter(Boolean);
  const more = niche
    ? `<a class="text-cyan underline" href="/category/${niche.slug}/">More ${escapeHtml(niche.name)} creators</a>`
    : `<a class="text-cyan underline" href="/directory/">Browse the directory</a>`;
  const categoryFact = niche
    ? `<a href="/category/${niche.slug}/">${escapeHtml(niche.name)}</a>`
    : "No category on this listing";
  const peerBlock =
    peers.length === 0
      ? ""
      : `<section class="mt-10"><h2 class="font-display text-2xl font-extrabold">Other ${escapeHtml(niche?.name || listing.niche || "listed")} creators</h2><ul class="mt-4 grid list-none gap-2 p-0 sm:grid-cols-2">${peers
          .map(
            (peer) =>
              `<li><a class="post-card" href="/creator/${slugOf(peer.handle)}/"><p class="post-title">${escapeHtml(peer.handle)}</p>${peer.niche ? `<p class="text-sm text-fog">${escapeHtml(peer.niche)}</p>` : ""}</a></li>`,
          )
          .join("")}</ul></section>`;
  const bio = listing.bio
    ? `<p class="lede mt-4 max-w-2xl">${escapeHtml(listing.bio)}</p>`
    : `<p class="lede mt-4 max-w-2xl">${escapeHtml(listing.handle)} has not published a bio on this listing. Use the Fansly profile for the creator’s own description.</p>`;
  return `${crumbsHtml(listing)}
          <p class="eyebrow mt-6">Fansly creator</p>
          <h1 class="mt-3 font-display text-4xl font-extrabold tracking-tight md:text-5xl">${escapeHtml(listing.handle)}</h1>
          <p class="mt-2 text-sm text-fog">@${escapeHtml(listing.handle)}</p>
          <ul class="tag-row mt-4">${tags.join("")}</ul>
          ${bio}
          <div class="mt-6 flex flex-col gap-3 sm:max-w-xs"><a class="btn btn-primary" href="${escapeHtml(listing.fanslyUrl)}" rel="nofollow sponsored noopener" target="_blank">View ${escapeHtml(listing.handle)} on Fansly</a></div>
          <section class="content mt-8 max-w-3xl">
            <h2>Quick profile facts</h2>
            <ul>
              <li>Handle: ${escapeHtml(listing.handle)}</li>
              <li>Category: ${niche ? escapeHtml(niche.name) : escapeHtml(listing.niche || "Not stated")}</li>
              <li>Page type: ${escapeHtml(pageTypeLabel(listing))}</li>
              <li>Directory status: Listed on CreatorLife</li>
              <li>Related category: ${categoryFact}</li>
            </ul>
            <h2>How to follow and support ${escapeHtml(listing.handle)} on Fansly</h2>
            <p>${supportCopy(listing)}</p>
            <p>CreatorLife is an independent directory. It does not host the Fansly page, and it cannot see private messages, locked posts, or account settings. If the profile will not open, read <a href="/fixes/fansly-blocked-or-cant-find-creator/">can’t find a creator on Fansly</a>. For the fan basics, start with <a href="/guides/how-does-fansly-work/">how Fansly works</a>, then <a href="/guides/how-to-support-a-fansly-creator/">how to support a Fansly creator</a>. Locked posts are explained in <a href="/guides/fansly-ppv-explained/">Fansly PPV explained for fans</a>.</p>
            <p>Use the category link to see other listed creators in the same niche. Come back to the <a href="/directory/">directory</a> if you want to compare handles. Always confirm the current price and page type on Fansly, because a listing can change after this page was written.</p>
          </section>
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

const NICHE_TILES = {
  cosplay: {
    tone: "peach",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="9" cy="12" r="4.2"/><circle cx="15" cy="12" r="4.2"/></svg>',
    label: "Cosplay",
  },
  fitness: {
    tone: "sand",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 10v4M7 8v8M17 8v8M20 10v4M7 12h10"/></svg>',
    label: "Fitness",
  },
  "alt-goth": {
    tone: "lilac",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M16 4.5a7.5 7.5 0 1 0 3.4 10.2A6 6 0 0 1 16 4.5Z"/></svg>',
    label: "Alt/Goth",
  },
  curvy: {
    tone: "rose",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="6.5"/></svg>',
    label: "Curvy",
  },
  gamer: {
    tone: "mint",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3.5" y="8" width="17" height="8" rx="4"/><path d="M8 12h2.5M9.2 10.8v2.4M15.2 11.2h.1M17.2 13.2h.1"/></svg>',
    label: "Gamer",
  },
  "fetish-kink": {
    tone: "sky",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3.5 14 9h5.5L15.2 12.6 17 18.5 12 15.2 7 18.5l1.8-5.9L4.5 9H10Z"/></svg>',
    label: "Fetish/Kink",
  },
  solo: {
    tone: "lemon",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="2.4"/><path d="M7.5 18.5c.6-2.6 2.4-4 4.5-4s3.9 1.4 4.5 4"/></svg>',
    label: "Solo",
  },
  couples: {
    tone: "aqua",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="9" cy="9" r="2.2"/><circle cx="15.5" cy="9" r="2.2"/><path d="M4.8 18c.5-2.3 2-3.5 4.2-3.5 1.3 0 2.3.4 3 .9.7-.5 1.7-.9 3-.9 2.2 0 3.7 1.2 4.2 3.5"/></svg>',
    label: "Couples",
  },
  "free-trial": {
    tone: "cream",
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 8.5h11.5l4 3.5-4 3.5H4V8.5Z"/><circle cx="8" cy="12" r="1"/></svg>',
    label: "Free Trial",
  },
};

const NICHE_CARDS = {
  cosplay: "Build diaries, character sets, and convention-season pages.",
  fitness: "Training notes, form checks, and studio sets.",
  "alt-goth": "Makeup notes, dark fashion, and moody editorials.",
  curvy: "Fashion diaries and fitness pages aimed at curvy audiences.",
  gamer: "Game clips, setup tours, co-op streams, and cosplay crossovers.",
  "fetish-kink": "Themed pages that label the lane and the limits up front.",
  solo: "One-person pages across niches, from daily posts to weekly sets.",
  couples: "Duos, joint Q&amp;As, and shared photo or stream series.",
  "free-trial": "Pages that let you preview the feed before the first charge.",
};

function categoryIsIndexed(slug) {
  const file = path.join(ROOT, "category", slug, "index.html");
  if (!fs.existsSync(file)) return false;
  const html = fs.readFileSync(file, "utf8");
  return /<meta name="robots" content="index, follow">/.test(html);
}

function nicheMarkerKind(html, start, inner) {
  const before = html.slice(Math.max(0, start - 240), start);
  if (inner.includes("niche-tile") || before.includes("niche-grid")) return "tile";
  if (inner.includes("post-card") || before.includes("lg:grid-cols-3")) return "card";
  if (inner.includes("tag-link") || before.includes("Other niches") || before.includes("flex-wrap")) return "related";
  return "footer";
}

function nicheLinkMarkup(kind, slug, label) {
  if (kind === "tile") {
    const tile = NICHE_TILES[slug];
    return `<a class="niche-tile" data-tone="${tile.tone}" href="/category/${slug}/">${tile.svg}<span>${tile.label}</span></a>`;
  }
  if (kind === "card") {
    return `<li><a class="post-card" href="/category/${slug}/"><p class="eyebrow">Free to list</p><p class="post-title">${label}</p><p class="text-sm text-fog">${NICHE_CARDS[slug]}</p></a></li>`;
  }
  if (kind === "related") {
    return `<li><a class="tag-link" href="/category/${slug}/">${label}</a></li>`;
  }
  return `<li><a href="/category/${slug}/">${label}</a></li>`;
}

function nicheUnlinkedMarkup(kind, slug, label) {
  if (kind === "tile") {
    const tile = NICHE_TILES[slug];
    return `<div class="niche-tile" data-tone="${tile.tone}">${tile.svg}<span>${tile.label}</span></div>`;
  }
  if (kind === "card") {
    return `<li><div class="post-card"><p class="eyebrow">Free to list</p><p class="post-title">${label}</p><p class="text-sm text-fog">${NICHE_CARDS[slug]}</p></div></li>`;
  }
  return "";
}

function syncNicheLinks() {
  const files = walkHtml(ROOT);
  const extra = [path.join(ROOT, ".github", "creator-template.html"), path.join(ROOT, "404.html")];
  for (const file of extra) {
    if (fs.existsSync(file) && !files.includes(file)) files.push(file);
  }
  const indexed = Object.fromEntries(NICHES.map(([slug]) => [slug, categoryIsIndexed(slug)]));
  for (const file of files) {
    let html = fs.readFileSync(file, "utf8");
    if (!html.includes("<!--NICHE:")) continue;
    for (const [slug, label] of NICHES) {
      const open = `<!--NICHE:${slug}-->`;
      const close = `<!--/NICHE:${slug}-->`;
      let cursor = 0;
      let next = "";
      while (true) {
        const start = html.indexOf(open, cursor);
        if (start < 0) {
          next += html.slice(cursor);
          break;
        }
        const innerStart = start + open.length;
        const end = html.indexOf(close, innerStart);
        if (end < 0) {
          next += html.slice(cursor);
          break;
        }
        const inner = html.slice(innerStart, end);
        const kind = nicheMarkerKind(html, start, inner);
        const desired = indexed[slug] ? nicheLinkMarkup(kind, slug, label) : nicheUnlinkedMarkup(kind, slug, label);
        next += html.slice(cursor, innerStart) + desired;
        cursor = end;
      }
      html = next;
    }
    if (file.endsWith(`${path.sep}niches${path.sep}index.html`) || file.endsWith("/niches/index.html")) {
      const items = NICHES.filter(([slug]) => indexed[slug]).map(([slug, label], index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: label,
        url: `${ORIGIN}/category/${slug}/`,
      }));
      html = html.replace(
        /<script type="application\/ld\+json">\{"@context":"https:\/\/schema.org","@type":"ItemList","name":"CreatorLife niches"[\s\S]*?<\/script>/,
        `<script type="application/ld+json">${JSON.stringify({
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: "CreatorLife niches",
          itemListElement: items,
        }).replace(/</g, "\\u003c")}</script>`,
      );
    }
    writeIfChanged(file, html);
  }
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
  syncNicheLinks();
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
    if (html.includes("<!--LIVE-HANDLES-->")) {
      const niche = /id="live-creators" data-niche="([^"]*)"/.exec(html)?.[1] || "all";
      const subset = niche === "all" ? listings : niche === "free-trial" ? listings.filter(isFreeTrialListing) : listings.filter((listing) => nicheInfo(listing.niche)?.slug === niche);
      const names = subset.map((listing) => escapeHtml(listing.handle)).join(", ");
      const block = names
        ? `<!--LIVE-HANDLES--><p class="wrap pb-8 text-sm text-fog">Listed creators: ${names}</p><!--/LIVE-HANDLES-->`
        : `<!--LIVE-HANDLES--><!--/LIVE-HANDLES-->`;
      html = html.replace(/<!--LIVE-HANDLES-->[\s\S]*?<!--\/LIVE-HANDLES-->/, block);
    }
    writeIfChanged(file, html);
  }
  console.log(`listings ${listings.length}; changed ${changed.length}`);
  for (const url of changed) console.log(`INDEXNOW ${url}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
