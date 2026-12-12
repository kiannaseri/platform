import type { AnalyticsPresentation } from "../analytics/presentation";

function latinDigits(value: string): string {
  return value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[٬،]/g, ",").replace(/٫/g, ".").replace(/٪/g, "%").replace(/−/g, "-")
    .replace(/(\d[\d,.]*)\s*درصد/g, "$1%");
}

function numericTokens(value: string): string[] {
  return latinDigits(value).match(/[-+]?\d[\d,]*(?:\.\d+)?\s*%?/g)?.map((token) => token.replace(/\s/g, "")) ?? [];
}

function canonical(token: string): string {
  const percent = token.endsWith("%");
  const raw = token.replace(/[% ,]/g, "");
  const number = Number(raw);
  return Number.isFinite(number) ? `${number}${percent ? "%" : ""}` : token;
}

function isMaterial(token: string): boolean {
  const normalized = canonical(token);
  const numeric = Number(normalized.replace("%", ""));
  return normalized.endsWith("%") || normalized.includes(".") || Math.abs(numeric) >= 100;
}

export interface NumericVerification {
  ok: boolean;
  unsupported: string[];
}

export function verifyNumericClaims(answer: string, evidence: string): NumericVerification {
  const evidenceTokens = new Set(numericTokens(evidence).map(canonical));
  const unsupported = [...new Set(numericTokens(answer).filter(isMaterial).filter((token) => !evidenceTokens.has(canonical(token))))];
  return { ok: unsupported.length === 0, unsupported };
}

function supportedTokens(value: number, percent = false): string[] {
  const integer = value.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 0 });
  const decimal = value.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 2 });
  return [String(value), integer, decimal, value.toFixed(2), ...(percent ? [decimal + "%", String(Number(value.toFixed(2))) + "%", value.toFixed(2) + "%"] : [])].map(canonical);
}

/** Check the entity/metric binding as well as the presence of a number. */
export function verifyPresentationClaims(answer: string, presentations: readonly AnalyticsPresentation[], question = "", supplementaryEvidence = ""): NumericVerification {
  const allowed = new Set<string>();
  numericTokens(supplementaryEvidence).forEach(value => allowed.add(canonical(value)));
  const ranks = new Map<string, Set<number>>();
  const bindings: Array<{ entity: string; metric: string; values: Set<string>; unit?: string }> = [];
  for (const presentation of presentations) {
    numericTokens(presentation.appliedContext?.period ?? "").forEach((value) => allowed.add(canonical(value)));
    for (const widget of presentation.widgets) {
    if (widget.type === "kpi") {
      const values = new Set(supportedTokens(widget.value, widget.unit === "percent"));
      if (widget.trendPct != null && Number.isFinite(widget.trendPct)) supportedTokens(widget.trendPct, true).forEach(value => values.add(value));
      values.forEach((value) => allowed.add(value));
      bindings.push({ entity: "", metric: widget.title, values, unit: widget.unit });
    }
    if (widget.type === "table") for (const row of widget.rows) {
      const entities = widget.columns.filter((column) => column.unit === "text").map((column) => row[column.key]).filter((value): value is string => typeof value === "string" && value.length >= 2 && value !== "کل");
      entities.forEach((entity) => numericTokens(entity).forEach((value) => allowed.add(canonical(value))));
      if (typeof row.rank === "number") entities.forEach((entity) => { const values = ranks.get(entity) ?? new Set<number>(); values.add(Number(row.rank)); ranks.set(entity, values); });
      for (const column of widget.columns) if (typeof row[column.key] === "number" && column.key !== "rank") {
        const values = new Set(supportedTokens(row[column.key] as number, column.unit === "percent"));
        values.forEach((value) => allowed.add(value));
        for (const entity of entities) bindings.push({ entity, metric: column.label, values, unit: column.unit });
      }
    }
    if (widget.type === "chart") for (const series of widget.series) series.values.forEach((value, index) => {
      const values = new Set(supportedTokens(value, series.unit === "percent"));
      values.forEach((token) => allowed.add(token));
      if (widget.labels[index]) bindings.push({ entity: widget.labels[index], metric: series.name, values, unit: series.unit });
    });
    }
  }
  const unsupported = new Set<string>();
  for (const clause of answer.split(/[\n؛;]|(?<=[.!؟])\s/)) {
    const entityBindings = bindings.filter((binding) => binding.entity && clause.includes(binding.entity));
    const scalarBindings = bindings.filter((binding) => !binding.entity && clause.includes(binding.metric));
    const relevant = entityBindings.length ? entityBindings : scalarBindings;
    const mentionedMetrics = relevant.filter((binding) => clause.includes(binding.metric));
    const candidates = mentionedMetrics.length ? mentionedMetrics : relevant;
    if (/تومان/.test(clause) && candidates.some((binding) => binding.unit === "rial")) unsupported.add("unit:toman-vs-rial");
    if (/ریال/.test(clause) && candidates.length && candidates.every((binding) => binding.unit !== "rial")) unsupported.add("unit:rial");
    const normalizedClause = latinDigits(clause);
    const leadingRank = normalizedClause.match(/^\s*(\d+)[).]/)?.[1];
    const rankWord = clause.match(/(?:رتبه|نفر)\s*(اول|دوم|سوم|چهارم|پنجم)/)?.[1];
    const rank = leadingRank && /رتبه|برتر|اول|پرسود|کمترین|بیشترین/.test(question) ? Number(leadingRank) : rankWord ? ["اول", "دوم", "سوم", "چهارم", "پنجم"].indexOf(rankWord) + 1 : null;
    if (rank !== null && relevant.some((binding) => ranks.has(binding.entity) && !ranks.get(binding.entity)!.has(rank))) unsupported.add("rank:entity-mismatch");
    const mentions = [...new Set(relevant.map((binding) => binding.entity || binding.metric))].map((entity) => ({ entity, at: normalizedClause.indexOf(latinDigits(entity)) })).filter((mention) => mention.at >= 0).sort((a, b) => a.at - b.at || b.entity.length - a.entity.length).filter((mention, index, all) => !all.some((other, otherIndex) => otherIndex < index && mention.at >= other.at && mention.at < other.at + other.entity.length));
    for (const match of normalizedClause.matchAll(/[-+]?\d[\d,]*(?:\.\d+)?\s*%?/g)) {
      const token = match[0].replace(/\s/g, "");
      if (!isMaterial(token) && !candidates.length) continue;
      if (leadingRank && canonical(token) === canonical(leadingRank)) continue;
      if (relevant.some((binding) => numericTokens(binding.entity).some((value) => canonical(value) === canonical(token)))) continue;
      // Period identifiers are context, not amount claims.
      if (/^1[34]\d{2}$/.test(canonical(token)) && clause.includes("سال") && allowed.has(canonical(token))) continue;
      const nearest = mentions.filter((mention) => mention.at <= match.index!).at(-1) ?? mentions[0];
      const localCandidates = nearest ? candidates.filter((binding) => (binding.entity || binding.metric) === nearest.entity) : candidates;
      if (!allowed.has(canonical(token)) || (localCandidates.length && !localCandidates.some((binding) => binding.values.has(canonical(token))))) unsupported.add(token);
    }
  }
  return { ok: unsupported.size === 0, unsupported: [...unsupported] };
}
