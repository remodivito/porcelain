process.stdin.resume();
process.stdin.on("end", () => {
  process.stdout.write(JSON.stringify({
    seller_type: "marketplace_only_seller",
    country_inferred: "United Kingdom",
    has_marketplace_a: true,
    has_marketplace_b: false,
    has_owned_storefront: false,
    has_physical_shop: false,
    channels_detected: ["Marketplace A"],
    channel_evidence: "Marketplace A profile only.",
    likely_inventory_scale: "Unknown",
    pain_signals: [],
    fit_score_1_to_10: 4,
    confidence_1_to_5: 3,
    why_they_might_care: "",
    best_angle: "ignore",
    research_sources: [{ url: "https://www.marketplace_a.com/seller/only/profile", reason: "Seller profile" }]
  }));
});
