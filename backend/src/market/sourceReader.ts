export type AudienceObservation = {
  score: number | null; ratingCount: number | null; reviewCount: number | null;
  hasDescription: boolean; hasImage: boolean; hasReturnPolicy: boolean;
};
export type Observation = { status: "available" | "unavailable" | "listed"; amount: number | null; audience?: AudienceObservation };
export type WatchTarget = { id: string; url: string; name: string };
const agent = "MindWayMarketMonitor";
const asObject = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const normalized = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[يى]/g, "ی").replace(/ك/g, "ک")
  .replace(/[۰-۹٠-٩]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩".indexOf(digit) % 10))
  .replace(/[\s\u200c\u200e\u200f-]/g, "");

function matchedProducts(html: string, target: WatchTarget) {
  const found: Record<string, unknown>[] = [];
  function visit(value: unknown, depth = 0) {
    if (depth > 8) return;
    if (Array.isArray(value)) { value.forEach((item) => visit(item, depth + 1)); return; }
    const node = asObject(value);
    if (!node) return;
    if (node["@graph"]) visit(node["@graph"], depth + 1);
    const types = [node["@type"]].flat();
    if (!types.includes("Product") || typeof node.name !== "string"
      || !normalized(node.name).includes(normalized(target.name))) return;
    found.push(node);
  }
  for (const [, json] of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visit(JSON.parse(json)); } catch { /* Unrelated or invalid JSON-LD script. */ }
  }
  return found;
}

function offersFor(products: Record<string, unknown>[]): Observation | null {
  const found: Observation[] = [];
  for (const node of products) {
    for (const candidate of [node.offers].flat()) {
      const offer = asObject(candidate);
      if (!offer || [offer["@type"]].flat().includes("AggregateOffer")) continue;
      const availability = typeof offer.availability === "string" ? offer.availability.split("/").at(-1) : "";
      if (["OutOfStock", "SoldOut", "Discontinued"].includes(availability ?? "")) {
        found.push({ status: "unavailable", amount: null });
        continue;
      }
      if (availability !== "InStock" && availability !== "LimitedAvailability") continue;
      const specs = offer.price !== undefined ? [offer] : [offer.priceSpecification].flat().map(asObject)
        .filter((spec) => spec?.["@type"] === "UnitPriceSpecification");
      for (const spec of specs) {
        const price = spec?.price;
        const currency = spec?.priceCurrency;
        if ((typeof price !== "number" && (typeof price !== "string" || !/^\d+(?:\.\d+)?$/.test(price))) || !["IRR", "IRT"].includes(String(currency))) continue;
        const amount = Number(price) / (currency === "IRR" ? 10 : 1);
        if (Number.isSafeInteger(amount) && amount > 0 && amount <= 1e10) found.push({ status: "available", amount });
      }
    }
  }
  return found.length && found.every((value) => value.status === found[0].status && value.amount === found[0].amount)
    ? found[0] : null;
}

export function extractOffer(html: string, target: WatchTarget) {
  return offersFor(matchedProducts(html, target));
}

const numeric = (value: unknown) => typeof value === "number" || (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim())) ? Number(value) : NaN;
function count(value: unknown) {
  const n = numeric(value);
  return Number.isSafeInteger(n) && n >= 0 && n <= 100_000_000 ? n : null;
}

export function extractObservation(html: string, target: WatchTarget): Observation | null {
  const products = matchedProducts(html, target);
  if (!products.length) return null;
  const ratingRows = products.flatMap((product) => [product.aggregateRating].flat().map(asObject)).filter((row) => row !== null);
  const ratings = ratingRows.map((row) => {
    const ratingCount = count(row.ratingCount);
    const reviewCount = count(row.reviewCount);
    const value = numeric(row.ratingValue);
    const best = row.bestRating === undefined ? 5 : numeric(row.bestRating);
    const worst = row.worstRating === undefined ? 1 : numeric(row.worstRating);
    const score = Number.isFinite(value) && best > 0 && value <= best && value >= worst && (ratingCount || reviewCount)
      ? Math.round((value / best) * 500) / 100 : null;
    return { score, ratingCount, reviewCount };
  });
  const stable = ratings[0] && ratings.every((next) => next.score === ratings[0].score
    && next.ratingCount === ratings[0].ratingCount && next.reviewCount === ratings[0].reviewCount) ? ratings[0]
    : { score: null, ratingCount: null, reviewCount: null };
  const policy = (value: unknown) => {
    const entry = asObject(value);
    return entry !== null && [entry["@type"]].flat().includes("MerchantReturnPolicy")
      && typeof entry.returnPolicyCategory === "string" && entry.returnPolicyCategory.length > 0;
  };
  const audience: AudienceObservation = {
    ...stable,
    hasDescription: products.some(({ description }) => typeof description === "string" && description.trim().length > 0),
    hasImage: products.some(({ image }) => [image].flat().some((value) => {
      const link = typeof value === "string" ? value : asObject(value)?.url;
      return typeof link === "string" && /^https:\/\//.test(link);
    })),
    hasReturnPolicy: products.some(({ hasMerchantReturnPolicy, offers }) =>
      [hasMerchantReturnPolicy, ...[offers].flat().map((offer) => asObject(offer)?.hasMerchantReturnPolicy)].flat().some(policy)),
  };
  return { ...(offersFor(products) ?? { status: "listed" as const, amount: null }), audience };
}

export function allowedByRobots(body: string, pathname: string) {
  const groups: { names: string[]; rules: { allowed: boolean; path: string }[] }[] = [];
  let group: (typeof groups)[number] | undefined;
  for (const line of body.split(/\r?\n/)) {
    const [, field, raw] = line.split("#")[0].match(/^\s*([\w-]+):\s*(.*?)\s*$/) ?? [];
    if (!field) continue;
    const key = field.toLowerCase();
    if (key === "user-agent") {
      if (!group || group.rules.length) { group = { names: [], rules: [] }; groups.push(group); }
      group.names.push(raw.toLowerCase());
    } else if (group && raw && (key === "allow" || key === "disallow")) {
      group.rules.push({ allowed: key === "allow", path: raw });
    }
  }
  const named = groups.filter(({ names }) => names.includes(agent.toLowerCase()));
  const normalizedPath = pathname.replace(/%[\da-f]{2}/gi, (encoded) => encoded.toUpperCase());
  const rules = (named.length ? named : groups.filter(({ names }) => names.includes("*"))).flatMap(({ rules }) => rules)
    .map(({ allowed, path }) => {
      const encoded = path.replace(/[^\x00-\x7f]+/g, (value) => encodeURIComponent(value)).replace(/%[\da-f]{2}/gi, (value) => value.toUpperCase());
      const end = encoded.endsWith("$");
      const pattern = (end ? encoded.slice(0, -1) : encoded).split("*").map((part) => part.replace(/[|\\{}()[\]^$+?.]/g, "\\$&")).join(".*");
      return { allowed, weight: encoded.replace(/[*$]/g, "").length, match: new RegExp("^" + pattern + (end ? "$" : "")).test(normalizedPath) };
    }).filter(({ match }) => match).sort((a, b) => b.weight - a.weight || Number(b.allowed) - Number(a.allowed));
  return rules[0]?.allowed ?? true;
}

export function createSourceReader(fetcher: typeof fetch = fetch) {
  const robots = new Map<string, Promise<string>>();
  async function get(url: URL, max: number, accept: string) {
    const response = await fetcher(url, { redirect: "error", signal: AbortSignal.timeout(9000),
      headers: { "User-Agent": `${agent}/1.0`, Accept: accept } });
    if (!response.ok) {
      await response.body?.cancel();
      return { status: response.status, text: "" };
    }
    if (Number(response.headers.get("content-length")) > max || !response.body) {
      await response.body?.cancel();
      throw new Error("response-size");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let text = "";
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return { status: response.status, text: text + decoder.decode() };
      size += chunk.value.byteLength;
      if (size > max) { await reader.cancel(); throw new Error("response-size"); }
      text += decoder.decode(chunk.value, { stream: true });
    }
  }
  return async (target: WatchTarget) => {
    const url = new URL(target.url);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("source-not-allowed");
    if (!robots.has(url.origin)) robots.set(url.origin, get(new URL("/robots.txt", url), 100_000, "text/plain").then(({ status, text }) => {
      if (status === 404 || status === 410) return "";
      if (status !== 200 || /^\s*</.test(text)) throw new Error("robots-unavailable");
      return text;
    }));
    if (!allowedByRobots(await robots.get(url.origin)!, url.pathname + url.search)) throw new Error("robots-disallowed");
    const { status, text } = await get(url, 2_500_000, "text/html");
    if (status !== 200) throw new Error(`http-${status}`);
    const observation = extractObservation(text, target);
    if (!observation) throw new Error("offer-not-confirmed");
    return observation;
  };
}
