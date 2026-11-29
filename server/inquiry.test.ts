import { describe, expect, it, vi } from "vitest";
import {
  buildWhatsAppFallbackUrl,
  prepareInquiryPayload,
  submitInquiry,
  type InquiryFormData,
} from "../client/src/lib/inquiry";

const VALID_FORM: InquiryFormData = {
  name: "  Aarav Sharma  ",
  phone: " +91 98765 43210 ",
  email: " aarav@example.com ",
  message: " Interested in beginner foil trial for 10-year-old ",
  website: "",
};

describe("inquiry helper — prepareInquiryPayload", () => {
  it("trims and normalizes valid form fields", () => {
    const result = prepareInquiryPayload(VALID_FORM, "https://egfa.in/enroll");
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.payload).toEqual({
        name: "Aarav Sharma",
        phone: "+91 98765 43210",
        email: "aarav@example.com",
        message: "Interested in beginner foil trial for 10-year-old",
        website: "",
        source: "https://egfa.in/enroll",
      });
    }
  });

  it("rejects missing required fields or invalid email", () => {
    expect(prepareInquiryPayload({ ...VALID_FORM, name: "   " })).toEqual({
      valid: false,
      error: "Please enter your full name.",
    });
    expect(prepareInquiryPayload({ ...VALID_FORM, phone: "" })).toEqual({
      valid: false,
      error: "Please enter your phone number.",
    });
    expect(prepareInquiryPayload({ ...VALID_FORM, email: "invalid-email" })).toEqual({
      valid: false,
      error: "Please enter a valid email address.",
    });
  });
});

describe("inquiry helper — buildWhatsAppFallbackUrl", () => {
  it("creates a pre-filled WhatsApp link with all submitted details", () => {
    const url = buildWhatsAppFallbackUrl(VALID_FORM);
    expect(url.startsWith("https://wa.me/919356226379?text=")).toBe(true);
    const decoded = decodeURIComponent(url.split("?text=")[1]);
    expect(decoded).toContain("Aarav Sharma");
    expect(decoded).toContain("+91 98765 43210");
    expect(decoded).toContain("aarav@example.com");
    expect(decoded).toContain("Interested in beginner foil trial for 10-year-old");
  });
});

describe("inquiry helper — submitInquiry", () => {
  it("returns a helpful error when endpoint is not configured", async () => {
    const res = await submitInquiry("", VALID_FORM);
    expect(res.ok).toBe(false);
    expect(res.error).toContain("not configured");
  });

  it("posts JSON payload as text/plain and returns ok on success", async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const res = await submitInquiry("https://script.google.com/macros/s/test/exec", VALID_FORM, {
      source: "https://egfa.in/enroll",
      fetchImpl: mockFetch,
    });

    expect(res).toEqual({ ok: true });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = (mockFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(calledUrl).toBe("https://script.google.com/macros/s/test/exec");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "text/plain;charset=utf-8" });
    expect(JSON.parse(init.body)).toEqual({
      name: "Aarav Sharma",
      phone: "+91 98765 43210",
      email: "aarav@example.com",
      message: "Interested in beginner foil trial for 10-year-old",
      website: "",
      source: "https://egfa.in/enroll",
    });
  });

  it("surfaces server error messages and handles network failures", async () => {
    const errorServerFetch = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: false, error: "Email required" }), { status: 200 });
    }) as unknown as typeof fetch;

    const serverErrRes = await submitInquiry("https://script.google.com/macros/s/test/exec", VALID_FORM, {
      fetchImpl: errorServerFetch,
    });
    expect(serverErrRes).toEqual({ ok: false, error: "Email required" });

    const networkFailFetch = vi.fn(async () => {
      throw new Error("Network down");
    }) as unknown as typeof fetch;

    const networkErrRes = await submitInquiry("https://script.google.com/macros/s/test/exec", VALID_FORM, {
      fetchImpl: networkFailFetch,
    });
    expect(networkErrRes.ok).toBe(false);
    expect(networkErrRes.error).toContain("WhatsApp");
  });
});
