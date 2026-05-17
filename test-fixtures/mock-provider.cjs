process.stdin.resume();
process.stdin.on("end", () => {
  process.stdout.write(JSON.stringify({
    seller_type: "specialty_retailer",
    country_inferred: "United Kingdom",
    has_marketplace_a: true,
    has_marketplace_b: true,
    has_owned_storefront: true,
    has_physical_shop: true,
    likely_inventory_scale: "1000+ listings",
    pain_signals: ["multi_channel_stock_drift"],
    fit_score_1_to_10: 9,
    confidence_1_to_5: 4,
    why_they_might_care: "They sell across Marketplace A, Marketplace B, and their own store.",
    best_angle: "one_inventory_across_online_channels",
    research_sources: [{ url: "https://strong-retail.example", reason: "Public shop website" }]
  }));
});
