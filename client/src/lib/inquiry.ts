export interface InquiryFormData {
  name: string;
  phone: string;
  email: string;
  message: string;
  /** Hidden honeypot field — should remain empty for human visitors. */
  website: string;
}

export interface InquirySubmissionResult {
  ok: boolean;
  error?: string;
}

export const ACADEMY_WHATSAPP_NUMBER = "919356226379";
export const INQUIRY_TIMEOUT_MS = 15_000;

/**
 * Validates and normalizes enquiry form fields before sending.
 */
export function prepareInquiryPayload(
  form: InquiryFormData,
  source?: string
): { valid: true; payload: InquiryFormData & { source: string } } | { valid: false; error: string } {
  const name = form.name.trim();
  const phone = form.phone.trim();
  const email = form.email.trim();
  const message = form.message.trim();
  const website = form.website.trim();

  if (!name) {
    return { valid: false, error: "Please enter your full name." };
  }
  if (!phone) {
    return { valid: false, error: "Please enter your phone number." };
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, error: "Please enter a valid email address." };
  }

  return {
    valid: true,
    payload: {
      name: name.slice(0, 120),
      phone: phone.slice(0, 30),
      email: email.slice(0, 160),
      message: message.slice(0, 2000),
      website,
      source: source || "",
    },
  };
}

/**
 * Builds a pre-filled WhatsApp fallback link so no enquiry is lost if a network request fails.
 */
export function buildWhatsAppFallbackUrl(form: Pick<InquiryFormData, "name" | "phone" | "email" | "message">): string {
  const lines = [
    "Hi En Garde Fencing Academy, I'd like to book a Free Trial / enquire:",
    `Name: ${form.name.trim() || "-"}`,
    `Phone: ${form.phone.trim() || "-"}`,
    `Email: ${form.email.trim() || "-"}`,
  ];
  if (form.message.trim()) {
    lines.push(`Message: ${form.message.trim()}`);
  }
  return `https://wa.me/${ACADEMY_WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join("\n"))}`;
}

/**
 * Submits an enquiry payload to the configured Google Apps Script Web App endpoint.
 * Uses text/plain to avoid CORS preflight requests against Google Apps Script.
 */
export async function submitInquiry(
  endpoint: string,
  form: InquiryFormData,
  options?: {
    source?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<InquirySubmissionResult> {
  const trimmedEndpoint = endpoint.trim();
  if (!trimmedEndpoint) {
    return {
      ok: false,
      error: "Inquiry service is not configured yet. Please reach us directly via WhatsApp or phone.",
    };
  }

  const prepared = prepareInquiryPayload(form, options?.source);
  if (!prepared.valid) {
    return { ok: false, error: prepared.error };
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? INQUIRY_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(trimmedEndpoint, {
      method: "POST",
      // text/plain keeps this a CORS simple request (no OPTIONS preflight), which Google Apps Script requires.
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      body: JSON.stringify(prepared.payload),
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsed: InquirySubmissionResult | null = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as InquirySubmissionResult;
      } catch {
        parsed = null;
      }
    }

    if (!response.ok || !parsed?.ok) {
      return {
        ok: false,
        error: parsed?.error || `Submission failed (status ${response.status}). Please try again or use WhatsApp.`,
      };
    }

    return { ok: true };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return {
        ok: false,
        error: "The request timed out. Please try again or send your enquiry via WhatsApp.",
      };
    }
    return {
      ok: false,
      error: "Could not submit your enquiry due to a network issue. Please try again or send via WhatsApp.",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
