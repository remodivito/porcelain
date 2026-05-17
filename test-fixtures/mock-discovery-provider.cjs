process.stdin.resume();
process.stdin.on("end", () => {
  process.stdout.write(JSON.stringify([
    {
      source_type: "search_discovery",
      source_query: "UK retailer Marketplace A Marketplace B Owned store",
      source_url: "https://source.example/strong-retail",
      source_reason: "Search result shows Marketplace A, Marketplace B, and Owned store.",
      source_quality_1_to_5: 4,
      name: "Strong Retail",
      website_url: "https://strong.example",
      marketplace_a_url: "https://www.marketplace_a.com/seller/strong/profile",
      marketplace_b_url: "https://www.marketplace_b.co.uk/str/strong",
      owned_store_url: "https://shop.strong.example",
      country: "United Kingdom"
    },
    {
      source_type: "search_discovery",
      source_query: "UK retailer Marketplace A Marketplace B Owned store",
      source_url: "https://source.example/wedge",
      source_reason: "Search result shows Marketplace A and Owned store.",
      source_quality_1_to_5: 3,
      name: "Wedge Retail",
      marketplace_a_url: "https://www.marketplace_a.com/seller/wedge/profile",
      owned_store_url: "https://wedge.example",
      country: "United Kingdom"
    }
  ]));
});
