process.stdin.resume();
process.stdin.on("end", () => {
  process.stdout.write(JSON.stringify({
    seller_type: "specialty_retailer",
    country_inferred: "United Kingdom",
    has_marketplace_a: true,
    has_marketplace_b: false,
    has_owned_storefront: true,
    has_physical_shop: false,
    channels_detected: ["Marketplace A", "Own webstore"],
    channel_evidence: "Marketplace A profile and Owned store store.",
    likely_inventory_scale: "1000+ listings",
    pain_signals: ["multi_channel_stock_drift"],
    fit_score_1_to_10: 8,
    confidence_1_to_5: 4,
    why_they_might_care: "Marketplace A and Owned store stock may need one source of truth.",
    best_angle: "marketplace_a_to_owned_store_stock",
    research_sources: [{ url: "https://source.example/wedge", reason: "Search result showed Marketplace A and Owned store" }]
  }));
});
