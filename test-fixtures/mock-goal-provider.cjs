process.stdin.setEncoding("utf8");
let prompt = "";
process.stdin.on("data", (chunk) => {
  prompt += chunk;
});
process.stdin.on("end", () => {
  if (/Return strict JSON array only/i.test(prompt)) {
    process.stdout.write(JSON.stringify([
      {
        source_type: "search_discovery",
        source_query: "UK retailer Marketplace A Marketplace B Owned store",
        source_url: "https://source.example/goal-strong-a",
        source_reason: "Search result shows Marketplace A, Marketplace B, and Owned store.",
        source_quality_1_to_5: 4,
        name: "Goal Strong A",
        website_url: "https://goal-strong-a.example",
        marketplace_a_url: "https://www.marketplace_a.com/seller/goalstronga/profile",
        marketplace_b_url: "https://www.marketplace_b.co.uk/str/goalstronga",
        owned_store_url: "https://shop.goal-strong-a.example",
        country: "United Kingdom"
      },
      {
        source_type: "search_discovery",
        source_query: "UK retailer Marketplace A Marketplace B Owned store",
        source_url: "https://source.example/goal-strong-b",
        source_reason: "Search result shows Marketplace A, Marketplace B, and Owned store.",
        source_quality_1_to_5: 4,
        name: "Goal Strong B",
        website_url: "https://goal-strong-b.example",
        marketplace_a_url: "https://www.marketplace_a.com/seller/goalstrongb/profile",
        marketplace_b_url: "https://www.marketplace_b.co.uk/str/goalstrongb",
        owned_store_url: "https://shop.goal-strong-b.example",
        country: "United Kingdom"
      }
    ]));
    return;
  }

  process.stdout.write(JSON.stringify({
    seller_type: "specialty_retailer",
    country_inferred: "United Kingdom",
    has_marketplace_a: true,
    has_marketplace_b: true,
    has_owned_storefront: true,
    has_physical_shop: true,
    channels_detected: ["Marketplace A", "Marketplace B", "Owned store"],
    channel_evidence: "Marketplace A, Marketplace B, and Owned store evidence from public sources.",
    likely_inventory_scale: "1000+ listings",
    pain_signals: ["multi_channel_stock_drift"],
    fit_score_1_to_10: 10,
    confidence_1_to_5: 5,
    why_they_might_care: "They sell across Marketplace A, Marketplace B, and their own store.",
    best_angle: "one_inventory_across_online_channels",
    public_email: "info@example.test",
    contact_source_url: "https://goal-strong-a.example/contact",
    research_sources: [{ url: "https://goal-strong-a.example", reason: "Public shop website" }]
  }));
});
