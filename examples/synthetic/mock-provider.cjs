let prompt = "";

function parseInputRow(text) {
  const match = text.match(/Input row:\s*([\s\S]*?)\n\nRequired JSON fields:/);
  if (!match) return {};
  try {
    return JSON.parse(match[1]);
  } catch {
    return {};
  }
}

function tierConfig(tier) {
  if (tier === "p1") {
    return {
      fit: 9,
      confidence: 4,
      sourceType: "competitor_pain_signal",
      sourceQuality: 5,
      evidenceQuality: 4,
      commercial: 5,
      workload: 5,
      willingness: 4,
      urgency: 4,
      ability: 4,
      inventory: 5,
      inventoryScale: "500+ monitored SKUs",
      painSignals: ["pricing_sync", "multi_channel_stock_drift"],
      contact: true,
    };
  }
  if (tier === "p2") {
    return {
      fit: 7,
      confidence: 4,
      sourceType: "manual_seed",
      sourceQuality: 4,
      evidenceQuality: 4,
      commercial: 4,
      workload: 4,
      willingness: 3,
      urgency: 3,
      ability: 4,
      inventory: 4,
      inventoryScale: "150+ public SKUs",
      painSignals: ["pricing_sync"],
      contact: true,
    };
  }
  if (tier === "p3") {
    return {
      fit: 6,
      confidence: 3,
      sourceType: "manual_seed",
      sourceQuality: 3,
      evidenceQuality: 3,
      commercial: 3,
      workload: 3,
      willingness: 2,
      urgency: 2,
      ability: 3,
      inventory: 3,
      inventoryScale: "75+ public SKUs",
      painSignals: ["physical_shop_online_stock_drift"],
      contact: false,
    };
  }
  return {
    fit: 4,
    confidence: 3,
    sourceType: "manual_seed",
    sourceQuality: 2,
    evidenceQuality: 3,
    commercial: 2,
    workload: 2,
    willingness: 1,
    urgency: 1,
    ability: 2,
    inventory: 2,
    inventoryScale: "small catalog",
    painSignals: ["unknown"],
    contact: false,
  };
}

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { prompt += chunk; });
process.stdin.on("end", () => {
  const row = parseInputRow(prompt);
  const tier = String(row.demo_tier || "p3").toLowerCase();
  const config = tierConfig(tier);
  const website = String(row.website_url || "https://example.test").replace(/\/+$/, "");
  const name = String(row.name || "Synthetic Retailer");
  const category = String(row.category || "retail");
  const sourceType = String(row.source_type || config.sourceType);
  const sourceQuality = Number(row.source_quality_1_to_5 || config.sourceQuality);
  const contactUrl = config.contact ? `${website}/contact` : undefined;

  process.stdout.write(JSON.stringify({
    source_type: sourceType,
    source_quality_1_to_5: sourceQuality,
    seller_type: "general_ecommerce_store",
    country_inferred: "United Kingdom",
    has_owned_storefront: true,
    has_physical_shop: true,
    channels_detected: ["Owned store", "Physical shop"],
    evidence_quality_1_to_5: config.evidenceQuality,
    likely_inventory_scale: config.inventoryScale,
    pain_signals: config.painSignals,
    channel_evidence: `${name} has a synthetic ${category} catalog with public price, stock, and availability pages.`,
    commercial_readiness_score_1_to_5: config.commercial,
    willingness_to_pay_signal_1_to_5: config.willingness,
    urgency_signal_1_to_5: config.urgency,
    manual_workload_signal_1_to_5: config.workload,
    ability_to_pay_signal_1_to_5: config.ability,
    inventory_complexity_score_1_to_5: config.inventory,
    commercial_signal_evidence: tier === "watchlist"
      ? `${name} has weak public evidence and belongs in a watchlist rather than immediate review.`
      : `${name} shows public competitor price checks, stock availability review, and repeated catalog monitoring signals.`,
    fit_score_1_to_10: config.fit,
    confidence_1_to_5: config.confidence,
    why_they_might_care: tier === "watchlist"
      ? "The row needs stronger public evidence before review."
      : "The retailer appears to compare competitor prices and stock availability across a public catalog.",
    best_angle: tier === "watchlist" ? "manual_evidence_review" : "competitor_price_stock_monitoring",
    contact_form_url: contactUrl,
    contact_source_url: contactUrl,
    contact_type: contactUrl ? "contact_form" : "none",
    contact_confidence_1_to_5: contactUrl ? 4 : 0,
    research_sources: [{
      url: `${website}/price-watch`,
      reason: "Synthetic public price and stock monitoring evidence"
    }, {
      url: `${website}/stock-status`,
      reason: "Synthetic public availability evidence"
    }]
  }));
});
