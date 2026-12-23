import { format } from "date-fns";
import type {
  ArtFinalOutput,
  EngineeringOutput,
  EtoRequest,
  ProductionOutput,
} from "@workspace/api-client-react";
import { formatMoney } from "@/lib/money";
import { formatStepDueDate } from "@/lib/review-step-dates";
import { detailValue } from "@/lib/detail-value";
import { stageLabels } from "@/components/StagePill";

export interface EtoSummaryReportInput {
  eto: EtoRequest & {
    submittedByName?: string;
    assigneeName?: string | null;
    stickyEngineerName?: string | null;
    declineReason?: string | null;
  };
  artFinalOutput?: ArtFinalOutput | null;
  engineeringOutput?: EngineeringOutput | null;
  productionOutput?: ProductionOutput | null;
  showDepartmentOutputs: boolean;
}

function escapeHtml(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDate(value: string | Date | null | undefined, pattern = "MMMM d, yyyy"): string {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : format(d, pattern);
}

function formatMeasurement(value: string | null | undefined, unit: string | null | undefined): string {
  if (!value?.trim()) return "N/A";
  return /(?:k?N|lbs?|lbf|mm|in(?:ches)?)\s*$/i.test(value.trim())
    ? value.trim()
    : `${value.trim()} ${unit ?? ""}`.trim();
}

function renderFieldRow(fields: Array<{ label: string; value: string; fullWidth?: boolean }>): string {
  return `<div class="kv-grid">${fields
    .map(
      (f) => `<div class="kv-cell${f.fullWidth ? " kv-full" : ""}">
        <div class="kv-label">${escapeHtml(f.label)}</div>
        <div class="kv-value">${escapeHtml(f.value || "N/A").replace(/\r?\n/g, "<br>")}</div>
      </div>`,
    )
    .join("")}</div>`;
}

export function buildEtoSummaryHtml(input: EtoSummaryReportInput): string {
  const {
    eto,
    artFinalOutput,
    engineeringOutput,
    productionOutput,
    showDepartmentOutputs,
  } = input;

  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
  const logoUrl = `${window.location.origin}${basePath}/tinius-olsen-logo.png`;
  const etoTitle = eto.etoNumber || `Draft #${eto.id}`;
  const proposalNum = eto.quoteNumber
    ? `${eto.quoteNumber}${eto.quoteRevision ? ` Rev ${eto.quoteRevision}` : ""}`
    : "—";
  const stageName = stageLabels[eto.stage] ?? eto.stage;
  const printedDate = format(new Date(), "MMMM d, yyyy");

  let sectionNum = 0;
  const nextSection = (title: string) => {
    sectionNum += 1;
    return `<div class="section-bar"><span class="section-num">Section ${sectionNum}</span><span class="section-title">${escapeHtml(title)}</span></div>`;
  };

  const finalPrice = artFinalOutput?.marketPrice
    ? formatMoney(artFinalOutput.marketPrice, artFinalOutput.marketPriceCurrency ?? "USD")
    : "Not recorded";
  const finalLeadTime = artFinalOutput?.marketLeadtime
    ? `${artFinalOutput.marketLeadtime} weeks`
    : "Not recorded";

  const finalProposalSection = `
    <section class="report-section">
      ${nextSection("Final ETO Proposal")}
      <div class="description-block" style="margin-top:0;">
        <div class="desc-label">ETO Description</div>
        <div class="desc-body">${escapeHtml(artFinalOutput?.quoteDescription || "Not recorded").replace(/\r?\n/g, "<br>")}</div>
      </div>
      ${artFinalOutput?.notes?.trim() ? `
      <div class="description-block notes-block">
        <div class="desc-label">ETO Notes</div>
        <div class="desc-body">${escapeHtml(artFinalOutput.notes).replace(/\r?\n/g, "<br>")}</div>
      </div>` : ""}
      <div class="proposal-top-grid">
        <div class="kv-cell">
          <div class="kv-label">Market Lead Time</div>
          <div class="kv-value">${escapeHtml(finalLeadTime)}</div>
        </div>
        <div class="kv-cell">
          <div class="kv-label">Final ETO Price</div>
          <div class="kv-value price-value">${escapeHtml(finalPrice)}</div>
        </div>
      </div>
    </section>`;

  const requestDetailsSection = `
    <section class="report-section">
      ${nextSection("Request Details")}
      ${renderFieldRow([
        { label: "Customer Name", value: detailValue(eto.customerName) },
        { label: "Proposal Number", value: proposalNum },
        { label: "Distributor", value: detailValue(eto.distributor) },
        { label: "Request Type", value: detailValue(eto.requestType) },
        { label: "System Type", value: detailValue(eto.machineType) },
        { label: "Specimen Dimensions", value: detailValue(eto.specimenDimensions) },
        { label: "Expected Force Range", value: formatMeasurement(eto.expectedForceRange, eto.expectedForceUnit) },
        { label: "Expected Displacement", value: formatMeasurement(eto.expectedDisplacement, eto.expectedDisplacementUnit) },
        { label: "Materials to be Tested", value: detailValue(eto.materials) },
        { label: "Results Required", value: detailValue(eto.resultsRequired) },
        { label: "Relevant Standard", value: detailValue(eto.relevantStandards) },
        { label: "Customer Budget", value: eto.budgetRange ? formatMoney(eto.budgetRange, eto.budgetCurrency ?? "USD") : "N/A" },
        { label: "Customer Lead Time", value: detailValue(eto.acceptableLeadTime) },
        { label: "Similar Parts / Machines", value: detailValue(eto.similarParts) },
        { label: "Custom Requests", value: detailValue(eto.customDetails), fullWidth: true },
      ])}
    </section>`;

  const artReviewSection = `
    <section class="report-section">
      ${nextSection("ART Review Summary")}
      ${renderFieldRow([
        { label: "Entity", value: detailValue(eto.entity) },
        { label: "ART Review Completed By", value: eto.artReviewEnteredByName ?? "Not recorded" },
        { label: "ART Review Accepted On", value: eto.artReviewAcceptedDate ? formatStepDueDate(eto.artReviewAcceptedDate) : "Not set" },
        { label: "Overall Due Date", value: eto.dueDate ? formatStepDueDate(eto.dueDate) : "Not set" },
      ])}
    </section>`;

  const engineeringSection = showDepartmentOutputs && engineeringOutput ? `
    <section class="report-section">
      ${nextSection("Engineering Review Summary")}
      ${renderFieldRow([
        { label: "Completed By", value: eto.engineeringEnteredByName ? `${eto.engineeringEnteredByName}${eto.engineeringEnteredAt ? ` · ${formatDate(eto.engineeringEnteredAt)}` : ""}` : "Not recorded" },
        { label: "Estimated Design Hours", value: engineeringOutput.estimatedDesignHours ? `${engineeringOutput.estimatedDesignHours} hrs` : "N/A" },
        { label: "Design Lead Time", value: engineeringOutput.designLeadTimeWeeks ? `${engineeringOutput.designLeadTimeWeeks} weeks` : "N/A" },
        { label: "Risk Score", value: detailValue(engineeringOutput.riskScore) },
        { label: "P/N Guidance", value: detailValue(engineeringOutput.pnGuidance), fullWidth: true },
        ...(engineeringOutput.riskNotes?.trim() ? [{ label: "Risk Explanation", value: engineeringOutput.riskNotes, fullWidth: true }] : []),
        ...(engineeringOutput.notes?.trim() ? [{ label: "Engineering Notes", value: engineeringOutput.notes, fullWidth: true }] : []),
      ])}
    </section>` : "";

  const productionSection = showDepartmentOutputs && productionOutput ? `
    <section class="report-section">
      ${nextSection("Production Review Summary")}
      ${renderFieldRow([
        { label: "Completed By", value: eto.productionEnteredByName ? `${eto.productionEnteredByName}${eto.productionEnteredAt ? ` · ${formatDate(eto.productionEnteredAt)}` : ""}` : "Not recorded" },
        { label: "Procurement Lead Time", value: productionOutput.procurementLeadTime ? `${productionOutput.procurementLeadTime} weeks` : "N/A" },
        { label: "Assembly Time", value: productionOutput.assemblyTimeHours ? `${productionOutput.assemblyTimeHours} hrs` : "N/A" },
        { label: "Assembly Lead Time", value: productionOutput.assemblyLeadTimeWeeks ? `${productionOutput.assemblyLeadTimeWeeks} weeks` : "N/A" },
        { label: "Risk Score", value: detailValue(productionOutput.riskScore), fullWidth: true },
        ...(productionOutput.riskNotes?.trim() ? [{ label: "Risk Explanation", value: productionOutput.riskNotes, fullWidth: true }] : []),
        ...(productionOutput.notes?.trim() ? [{ label: "Production Notes", value: productionOutput.notes, fullWidth: true }] : []),
      ])}
    </section>` : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>ETO Request Summary — ${escapeHtml(etoTitle)}</title>
  <style>
    @page { size: letter; margin: 0.55in 0.55in 0.65in; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      color: #111D18;
      background: #F5F6F4;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 24px;
      background: #00291D;
      color: #FFFFFF;
      box-shadow: 0 2px 6px rgba(0,0,0,0.12);
    }
    .toolbar-title { font-size: 13px; font-weight: 600; letter-spacing: 0.01em; }
    .toolbar-actions { display: flex; gap: 8px; }
    .btn-print {
      background: #00523D;
      color: #FFFFFF;
      border: 1px solid rgba(255,255,255,0.2);
      border-radius: 5px;
      padding: 7px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-print:hover { background: #006B4F; }
    .btn-close {
      background: transparent;
      color: #D1DFD9;
      border: 1px solid rgba(255,255,255,0.25);
      border-radius: 5px;
      padding: 7px 12px;
      font-size: 13px;
      cursor: pointer;
    }
    .btn-close:hover { background: rgba(255,255,255,0.1); color: #FFFFFF; }
    .page {
      max-width: 820px;
      margin: 24px auto;
      background: #FFFFFF;
      padding: 36px 40px 32px;
      box-shadow: 0 2px 12px rgba(0,0,0,0.08);
    }
    .letterhead {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      padding-bottom: 14px;
      border-bottom: 2px solid #00291D;
    }
    .letterhead img { height: 40px; width: auto; display: block; }
    .doc-id-block { text-align: right; }
    .doc-kicker {
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.14em;
      color: #5C6963;
      text-transform: uppercase;
    }
    .doc-number {
      font-size: 24px;
      font-weight: 700;
      color: #00291D;
      line-height: 1.15;
      margin-top: 2px;
    }
    .doc-status {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.12em;
      color: #00523D;
      text-transform: uppercase;
      margin-top: 3px;
    }
    .hero-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      border: 1px solid #D9DFD9;
      margin-top: 16px;
      margin-bottom: 20px;
    }
    .hero-dark {
      background: #00291D;
      color: #FFFFFF;
      padding: 14px 16px;
    }
    .hero-dark .hero-label { color: #22C55E; }
    .hero-dark .hero-main { font-size: 15px; font-weight: 600; color: #FFFFFF; margin-top: 6px; }
    .hero-sage {
      background: #EEF2EE;
      padding: 14px 16px;
      border-left: 1px solid #D9DFD9;
    }
    .hero-stone {
      background: #F7F8F6;
      padding: 12px 16px;
      border-top: 1px solid #D9DFD9;
    }
    .hero-white {
      background: #FFFFFF;
      padding: 12px 16px;
      border-top: 1px solid #D9DFD9;
      border-left: 1px solid #D9DFD9;
    }
    .hero-label {
      font-size: 8.5px;
      font-weight: 700;
      letter-spacing: 0.1em;
      color: #5C6963;
      text-transform: uppercase;
    }
    .hero-main { font-size: 13px; font-weight: 700; color: #111D18; margin-top: 4px; }
    .hero-sub { font-size: 11px; color: #4A5550; margin-top: 3px; line-height: 1.4; }
    .brand-link { color: #C83E37; font-size: 11px; font-weight: 500; margin-top: 2px; }
    .report-section { margin-bottom: 18px; break-inside: avoid; }
    .section-bar {
      display: flex;
      align-items: baseline;
      gap: 10px;
      background: #00291D;
      color: #FFFFFF;
      padding: 8px 12px;
      margin-bottom: 10px;
    }
    .section-num { font-size: 11.5px; font-weight: 700; color: #22C55E; }
    .section-title { font-size: 12px; font-weight: 500; color: #FFFFFF; }
    .kv-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      border-top: 1px solid #E2E5E1;
      border-left: 1px solid #E2E5E1;
    }
    .kv-cell {
      padding: 7px 10px;
      border-right: 1px solid #E2E5E1;
      border-bottom: 1px solid #E2E5E1;
    }
    .kv-full { grid-column: 1 / -1; }
    .kv-label {
      font-size: 8.5px;
      font-weight: 600;
      letter-spacing: 0.06em;
      color: #5C6963;
      text-transform: uppercase;
      margin-bottom: 2px;
    }
    .kv-value {
      font-size: 11.5px;
      color: #111D18;
      line-height: 1.4;
      word-break: break-word;
    }
    .description-block {
      margin-top: 10px;
      padding: 8px 12px;
      border-left: 2.5px solid #00523D;
      background: #F7F8F6;
    }
    .notes-block { border-left-color: #94A39D; }
    .desc-label {
      font-size: 8.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #00523D;
      text-transform: uppercase;
      margin-bottom: 4px;
    }
    .desc-body { font-size: 11.5px; line-height: 1.5; color: #111D18; }
    .proposal-top-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      margin-top: 10px;
      border-top: 1px solid #E2E5E1;
      border-left: 1px solid #E2E5E1;
    }
    .price-value { font-weight: 700; color: #00523D; font-variant-numeric: tabular-nums; }
    .doc-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 24px;
      padding-top: 10px;
      border-top: 1px solid #D9DFD9;
      font-size: 9.5px;
      color: #5C6963;
    }
    .doc-footer .footer-brand { color: #C83E37; font-weight: 500; }
    @media print {
      body { background: #FFFFFF; }
      .no-print { display: none !important; }
      .page { max-width: none; margin: 0; padding: 0; box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <span class="toolbar-title">ETO Request Summary — ${escapeHtml(etoTitle)}</span>
    <div class="toolbar-actions">
      <button type="button" class="btn-print" onclick="window.print()">Print / Save as PDF</button>
      <button type="button" class="btn-close" onclick="window.close()">Close</button>
    </div>
  </div>
  <div class="page">
    <header class="letterhead">
      <img src="${escapeHtml(logoUrl)}" alt="Tinius Olsen" />
      <div class="doc-id-block">
        <div class="doc-kicker">ETO Request Summary</div>
        <div class="doc-number">${escapeHtml(etoTitle)}</div>
        <div class="doc-status">${escapeHtml(stageName)}</div>
      </div>
    </header>

    <div class="hero-grid">
      <div class="hero-dark">
        <div class="hero-label">Customer</div>
        <div class="hero-main">${escapeHtml(eto.customerName || "—")}</div>
      </div>
      <div class="hero-sage">
        <div class="hero-label">Submitted By</div>
        <div class="hero-main">${escapeHtml(eto.submittedByName || "—")}</div>
        <div class="hero-sub">Tinius Olsen</div>
        <div class="brand-link">tiniusolsen.com</div>
      </div>
      <div class="hero-stone">
        <div class="hero-sub" style="margin-top:0;">
          <strong>System:</strong> ${escapeHtml(detailValue(eto.machineType))}<br />
          <strong>Request Type:</strong> ${escapeHtml(detailValue(eto.requestType))} · <strong>Distributor:</strong> ${escapeHtml(detailValue(eto.distributor))}
        </div>
      </div>
      <div class="hero-white">
        <div class="hero-label">Proposal Number</div>
        <div class="hero-main">${escapeHtml(proposalNum)}</div>
      </div>
    </div>

    ${finalProposalSection}
    ${requestDetailsSection}
    ${artReviewSection}
    ${engineeringSection}
    ${productionSection}

    <footer class="doc-footer">
      <span class="footer-brand">tiniusolsen.com</span>
      <span>ETO Request Summary — ${escapeHtml(etoTitle)}</span>
      <span>Printed ${escapeHtml(printedDate)}</span>
    </footer>
  </div>
</body>
</html>`;
}

export function printEtoRequestSummary(input: EtoSummaryReportInput): void {
  const html = buildEtoSummaryHtml(input);
  const popup = window.open("", "_blank");
  if (popup) {
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    popup.focus();
    // Allow logo image to finish loading before triggering the print dialog.
    popup.addEventListener("load", () => {
      setTimeout(() => popup.print(), 250);
    });
    return;
  }

  // Fallback when pop-ups are blocked: print directly via a hidden same-origin iframe.
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.onload = () => {
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 1000);
    }, 250);
  };
  document.body.appendChild(iframe);
  iframe.contentDocument?.open();
  iframe.contentDocument?.write(html);
  iframe.contentDocument?.close();
}
