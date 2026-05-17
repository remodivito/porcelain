import type { PorcelainLead } from "../../lib/porcelain/types.ts";
import { summarizePorcelainRows } from "../../lib/porcelain/table.ts";
import { buildActionQueueRows } from "../sinks/actionQueue.ts";
import { buildSourceMetricsRows } from "../sinks/sourceMetrics.ts";

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function list(values: unknown[] | undefined): string {
  const items = (values ?? []).map((value) => `<li>${escapeHtml(value)}</li>`).join("");
  return items ? `<ul>${items}</ul>` : "<p class=\"muted\">None recorded.</p>";
}

function sourceList(lead: PorcelainLead): string {
  const sources = (lead.research_sources ?? []).map((source) =>
    `<li><a href="${escapeHtml(source.url)}">${escapeHtml(source.url)}</a><span>${escapeHtml(source.reason)}${source.snippet ? ` - ${escapeHtml(source.snippet)}` : ""}</span></li>`
  );
  return sources.length > 0 ? `<ul>${sources.join("")}</ul>` : "<p class=\"muted\">No sources recorded.</p>";
}

function leadCard(lead: PorcelainLead): string {
  return `<article class="lead">
    <header>
      <h3>${escapeHtml(lead.name || lead.website_url || lead.lead_id)}</h3>
      <span>Fit ${escapeHtml(lead.fit_score_1_to_10 ?? 0)} / Confidence ${escapeHtml(lead.confidence_1_to_5 ?? 0)}</span>
    </header>
    <dl>
      <dt>Best angle</dt><dd>${escapeHtml(lead.best_angle)}</dd>
      <dt>Priority</dt><dd>${escapeHtml(lead.priority_bucket)} ${escapeHtml(lead.priority_score_1_to_100)} - ${escapeHtml(lead.why_ranked_here)}</dd>
      <dt>Commercial readiness</dt><dd>${escapeHtml(lead.commercial_readiness_score_1_to_5 ?? "")} / 5 - ${escapeHtml(lead.commercial_signal_evidence)}</dd>
      <dt>Commercial flags</dt><dd>${escapeHtml((lead.disqualification_flags ?? []).join(", "))}</dd>
      <dt>Why care</dt><dd>${escapeHtml(lead.why_they_might_care)}</dd>
      <dt>Evidence</dt><dd>${escapeHtml(lead.channel_evidence)}</dd>
      <dt>Public route</dt><dd>${escapeHtml(lead.public_email || lead.contact_form_url || "No public route")}</dd>
      <dt>Warnings</dt><dd>${escapeHtml([lead.do_not_contact_reason, ...(lead.errors ?? [])].filter(Boolean).join("\n"))}</dd>
    </dl>
    <h4>Research sources</h4>
    ${sourceList(lead)}
  </article>`;
}

function section(title: string, leads: PorcelainLead[]): string {
  return `<section>
    <h2>${escapeHtml(title)}</h2>
    ${leads.length > 0 ? leads.map(leadCard).join("") : "<p class=\"muted\">No leads in this section.</p>"}
  </section>`;
}

export function renderPorcelainHtmlReport(leads: PorcelainLead[], generatedAt = new Date().toISOString()): string {
  const actionQueue = buildActionQueueRows(leads);
  const sourceMetrics = buildSourceMetricsRows(leads);
  const strong = leads.filter((lead) => (lead.fit_score_1_to_10 ?? 0) >= 8 && !lead.do_not_contact_reason);
  const ownedStorefront = leads.filter((lead) => lead.has_owned_storefront && !lead.do_not_contact_reason);
  const review = leads.filter((lead) => lead.human_review_required && !lead.do_not_contact_reason);
  const doNotContact = leads.filter((lead) => Boolean(lead.do_not_contact_reason));
  const errors = leads.filter((lead) => (lead.errors ?? []).length > 0);
  const summary = summarizePorcelainRows(leads);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Porcelain Lead Report</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 32px; color: #1f2933; background: #f7f8fa; }
    main { max-width: 1120px; margin: 0 auto; }
    h1, h2, h3 { margin: 0 0 12px; }
    section { margin: 28px 0; }
    .summary, .lead { background: #fff; border: 1px solid #d9dee7; border-radius: 8px; padding: 16px; margin: 12px 0; }
    .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
    .summary div { border-left: 3px solid #2f6f73; padding-left: 10px; }
    .lead header { display: flex; justify-content: space-between; gap: 16px; border-bottom: 1px solid #e4e7ec; margin-bottom: 12px; }
    dt { font-weight: 700; margin-top: 10px; }
    dd { margin: 2px 0 0; white-space: pre-wrap; }
    a { color: #265d87; }
    .muted { color: #697586; }
  </style>
</head>
<body>
<main>
  <h1>Porcelain Lead Report</h1>
  <p class="muted">Generated ${escapeHtml(generatedAt)}. Static local report only. No secrets are included.</p>
  <section>
    <h2>Run Summary</h2>
    <div class="summary">${summary.map((row) => `<div><strong>${escapeHtml(row.value)}</strong><br>${escapeHtml(row.metric)}</div>`).join("")}</div>
  </section>
  <section>
    <h2>Action Queue</h2>
    <div class="summary">${actionQueue.slice(0, 20).map((row) => `<div><strong>${escapeHtml(row.name)}</strong><br>${escapeHtml(row.why_this_lead)}<br>${escapeHtml(row.contact_route)}<br>${escapeHtml(row.lead_status)}</div>`).join("")}</div>
  </section>
  <section>
    <h2>Source Metrics</h2>
    <div class="summary">${sourceMetrics.map((row) => `<div><strong>${escapeHtml(row.source_type)}</strong><br>${escapeHtml(row.source_query)}<br>P1 ${escapeHtml(row.p1_count)} / P2 ${escapeHtml(row.p2_count)}<br>Avg priority ${escapeHtml(row.average_priority_score)}</div>`).join("")}</div>
  </section>
  ${section("Top Strong Leads", strong)}
  ${section("Owned Storefront Leads", ownedStorefront)}
  ${section("Needs Review", review)}
  ${section("Do Not Contact", doNotContact)}
  <section>
    <h2>Cost/Token Summary</h2>
    ${list(summary.filter((row) => /cost|token/i.test(row.metric)).map((row) => `${row.metric}: ${row.value}`))}
  </section>
  ${section("Errors", errors)}
</main>
</body>
</html>`;
}
