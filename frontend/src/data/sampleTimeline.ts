import type { TimelineEvent } from "../api/activities";

function daysAgoIso(days: number, hour = 10, minute = 0): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  date.setUTCHours(hour, minute, 0, 0);
  return date.toISOString();
}

export function buildSampleTimelineEvents({
  scope,
  scopeId,
  entityName,
  companyId,
  contactId,
  dealId,
}: {
  scope: "company" | "contact" | "deal";
  scopeId: string;
  entityName: string;
  companyId?: string;
  contactId?: string;
  dealId?: string;
}): TimelineEvent[] {
  const prefix = `sample-${scope}-${scopeId}`;
  const label = entityName || "Account";

  return [
    {
      id: `${prefix}-1`,
      source_id: "00000000-0000-0000-0000-000000000101",
      kind: "email",
      title: `Initial outreach & intro deck sent to ${label}`,
      summary: "Shared product overview and requested a 20-minute discovery call.",
      details:
        `Sent introductory email covering how our CRM workflow replaces manual spreadsheets ` +
        `for ${label}. Highlighted pipeline tracking, shared notes, and automated follow-ups.`,
      outcome: "Positive reply received within 4 hours",
      next_steps: "Schedule discovery call with key stakeholders",
      direction: "outbound",
      duration_minutes: null,
      occurred_at: daysAgoIso(24, 9, 30),
      actor_id: null,
      actor_name: "Sample Sales Rep",
      company_id: companyId ?? null,
      company_name: scope === "company" ? label : null,
      contact_id: contactId ?? null,
      contact_name: scope === "contact" ? label : "Primary Stakeholder",
      deal_id: dealId ?? null,
      deal_name: scope === "deal" ? label : null,
      can_edit: false,
      is_sample: true,
    },
    {
      id: `${prefix}-2`,
      source_id: "00000000-0000-0000-0000-000000000102",
      kind: "call",
      title: "Qualification & pain-point discovery call",
      summary: "Confirmed team size (25 seats), current bottlenecks, and target Q1 rollout.",
      details:
        "30-minute discovery call covering current sales process, reporting gaps, and deal " +
        "visibility needs. Buyer confirmed budget approval lies with VP of Operations.",
      outcome: "Qualified — strong fit for Sales v1 suite",
      next_steps: "Book live technical demo with presentation team",
      direction: "outbound",
      duration_minutes: 30,
      occurred_at: daysAgoIso(18, 14, 0),
      actor_id: null,
      actor_name: "Sample Sales Rep",
      company_id: companyId ?? null,
      company_name: scope === "company" ? label : null,
      contact_id: contactId ?? null,
      contact_name: scope === "contact" ? label : "Primary Stakeholder",
      deal_id: dealId ?? null,
      deal_name: scope === "deal" ? label : null,
      can_edit: false,
      is_sample: true,
    },
    {
      id: `${prefix}-3`,
      source_id: "00000000-0000-0000-0000-000000000103",
      kind: "meeting",
      title: `Live product walkthrough & demo (${label})`,
      summary: "Demonstrated Kanban pipeline, contact history, and team reminders.",
      details:
        "Walked through end-to-end rep workflow: logging calls, tracking deal stage history, " +
        "and reviewing account notes. Attendees asked about role-based permissions and CSV exports.",
      outcome: "Demo well received; team requested commercial pricing",
      next_steps: "Prepare tiered annual proposal and implementation timeline",
      direction: null,
      duration_minutes: 45,
      occurred_at: daysAgoIso(12, 11, 0),
      actor_id: null,
      actor_name: "Sample Sales Rep",
      company_id: companyId ?? null,
      company_name: scope === "company" ? label : null,
      contact_id: contactId ?? null,
      contact_name: scope === "contact" ? label : "Buying Committee",
      deal_id: dealId ?? null,
      deal_name: scope === "deal" ? label : null,
      can_edit: false,
      is_sample: true,
    },
    {
      id: `${prefix}-4`,
      source_id: "00000000-0000-0000-0000-000000000104",
      kind: "deal_stage",
      title: "Proposal sent & stage moved to Negotiation",
      summary: "Submitted annual subscription quote ($28,000 USD) with onboarding plan.",
      details:
        "Delivered formal proposal with annual seat pricing, SLA summary, and 2-week rollout " +
        "schedule. Procurement requested minor redlines on payment terms.",
      outcome: "Entered Negotiation stage",
      next_steps: "Review legal redlines and confirm sign-off date",
      direction: null,
      duration_minutes: null,
      occurred_at: daysAgoIso(6, 16, 15),
      actor_id: null,
      actor_name: "Sample Sales Lead",
      company_id: companyId ?? null,
      company_name: scope === "company" ? label : null,
      contact_id: contactId ?? null,
      contact_name: scope === "contact" ? label : "Procurement Lead",
      deal_id: dealId ?? null,
      deal_name: scope === "deal" ? label : null,
      can_edit: false,
      is_sample: true,
    },
    {
      id: `${prefix}-5`,
      source_id: "00000000-0000-0000-0000-000000000105",
      kind: "meeting",
      title: "Executive alignment & closing check-in",
      summary: "Finalized onboarding dates and confirmed decision maker sign-off.",
      details:
        "Met with decision maker to finalize contract start date, rep onboarding workshop, " +
        "and success metrics for the first 30 days.",
      outcome: "Verbal commitment confirmed",
      next_steps: "Log next follow-up date and send countersigned order form",
      direction: null,
      duration_minutes: 30,
      occurred_at: daysAgoIso(2, 15, 0),
      actor_id: null,
      actor_name: "Sample Sales Rep",
      company_id: companyId ?? null,
      company_name: scope === "company" ? label : null,
      contact_id: contactId ?? null,
      contact_name: scope === "contact" ? label : "VP Operations",
      deal_id: dealId ?? null,
      deal_name: scope === "deal" ? label : null,
      can_edit: false,
      is_sample: true,
    },
  ];
}
