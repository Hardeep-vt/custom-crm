import { quoteSettingsBody, quoteSettingsJson } from "./quoteTemplates";

export const approvalLabels = {
  pending: "Awaiting approval",
  approved: "Approved",
  rejected: "Rejected",
} as const;
export type ApprovalStatus = keyof typeof approvalLabels;
export type ApprovalDecision = Exclude<ApprovalStatus, "pending">;

export interface ApprovalRecord {
  id: string;
  attempt: number;
  status: ApprovalStatus;
  requester_name: string;
  request_note: string;
  requested_at: string;
  reviewer_name: string | null;
  review_note: string;
  reviewed_at: string | null;
}

interface QuoteApprovals {
  items: ApprovalRecord[];
  can_request: boolean;
  can_review: boolean;
  can_issue_without_approval: boolean;
}

interface ApprovalPolicy {
  required: boolean;
}

interface PendingApprovals {
  items: {
    quote_id: string;
    title: string;
    number: string | null;
    requester_name: string;
    requested_at: string;
  }[];
  has_more: boolean;
}

const policyPath = "/api/quote-settings/approvals";
const requestsPath = (quoteId: string) => `/api/quote-drafts/${quoteId}/approvals`;
export const approvalQueryKey = ["quote-approvals"];
export const approvalPolicyKey = [...approvalQueryKey, "policy"];

export const fetchApprovalPolicy = (signal: AbortSignal) =>
  quoteSettingsJson<ApprovalPolicy>(policyPath, { signal });
export const saveApprovalPolicy = (required: boolean) =>
  quoteSettingsJson<ApprovalPolicy>(policyPath, quoteSettingsBody("PUT", { required }));
export const fetchPendingApprovals = (offset: number, signal: AbortSignal) =>
  quoteSettingsJson<PendingApprovals>(`/api/quote-approvals/pending?offset=${offset}`, { signal });
export const fetchQuoteApprovals = (quoteId: string, signal: AbortSignal) =>
  quoteSettingsJson<QuoteApprovals>(requestsPath(quoteId), { signal });
export const requestQuoteApproval = (quoteId: string, note: string) =>
  quoteSettingsJson<ApprovalRecord>(requestsPath(quoteId), quoteSettingsBody("POST", { note }));
export const reviewQuoteApproval = (
  quoteId: string,
  approvalId: string,
  decision: ApprovalDecision,
  note: string,
) =>
  quoteSettingsJson<ApprovalRecord>(
    `${requestsPath(quoteId)}/${approvalId}/decision`,
    quoteSettingsBody("POST", { decision, note }),
  );
