import type { EmailRecommendedAction, EmailVerificationStatus, PorcelainLead } from "./types.ts";

export interface EmailVerificationInput {
  providerStatus?: EmailVerificationStatus | string | null;
  substatus?: string | null;
  verifiedAt?: string | null;
}

export interface EmailVerificationResult {
  email_verification_status: EmailVerificationStatus;
  email_verification_substatus: string | null;
  email_recommended_action: EmailRecommendedAction;
  email_verified_at: string | null;
}

const STATUS_ACTIONS: Record<EmailVerificationStatus, EmailRecommendedAction> = {
  valid: "ok_to_contact_once",
  invalid: "do_not_contact",
  catch_all: "manual_review",
  accept_all: "manual_review",
  unknown: "manual_review",
  blocked: "manual_review",
  greylisted: "manual_review",
  do_not_mail: "do_not_contact",
  spamtrap: "do_not_contact",
  abuse: "do_not_contact",
  mailbox_not_found: "do_not_contact",
  no_dns_entries: "do_not_contact",
  disposable: "do_not_contact",
  not_verified: "manual_review",
};

function isPublicEmail(value: unknown): boolean {
  const email = String(value ?? "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function normalizeStatus(status: unknown): EmailVerificationStatus {
  const value = String(status ?? "not_verified").trim().toLowerCase();
  if (value === "catch-all") return "catch_all";
  if (value === "accept-all") return "accept_all";
  if (value in STATUS_ACTIONS) return value as EmailVerificationStatus;
  return "unknown";
}

export function shouldVerifyEmail(lead: Pick<PorcelainLead, "fit_score_1_to_10" | "public_email" | "contact_source_url" | "do_not_contact_reason">): boolean {
  const threshold = Number.parseInt(process.env.VERIFY_EMAILS_ONLY_IF_FIT_SCORE_GTE ?? "7", 10);
  return Boolean(
    (lead.fit_score_1_to_10 ?? 0) >= (Number.isFinite(threshold) ? threshold : 7) &&
      isPublicEmail(lead.public_email) &&
      String(lead.contact_source_url ?? "").trim() &&
      !String(lead.do_not_contact_reason ?? "").trim()
  );
}

export function evaluateEmailVerification(email: string | null | undefined, input: EmailVerificationInput = {}): EmailVerificationResult {
  if (!String(email ?? "").trim()) {
    return {
      email_verification_status: "not_verified",
      email_verification_substatus: input.substatus ?? null,
      email_recommended_action: "manual_review",
      email_verified_at: input.verifiedAt ?? new Date(0).toISOString(),
    };
  }
  const syntaxOk = isPublicEmail(email);
  const status = syntaxOk ? normalizeStatus(input.providerStatus) : "invalid";
  return {
    email_verification_status: status,
    email_verification_substatus: input.substatus ?? (syntaxOk ? null : "syntax"),
    email_recommended_action: STATUS_ACTIONS[status],
    email_verified_at: input.verifiedAt ?? new Date(0).toISOString(),
  };
}
