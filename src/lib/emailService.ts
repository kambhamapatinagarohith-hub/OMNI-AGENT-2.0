/**
 * Transactional email delivery helper for verification and password recovery codes.
 * Uses Resend HTTPS API strictly when RESEND_API_KEY and EMAIL_FROM are configured in process.env.
 * When no outbound email provider is configured, reports preview mode transparently
 * rather than simulating email delivery.
 */

export interface EmailDeliveryResult {
  delivered: boolean;
  mode: 'email' | 'preview';
  message: string;
}

export function isEmailDeliveryConfigured(): boolean {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  return Boolean(apiKey && apiKey.length > 0 && from && from.includes('@'));
}

async function sendViaResend(params: {
  to: string;
  subject: string;
  text: string;
}): Promise<EmailDeliveryResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from) {
    return {
      delivered: false,
      mode: 'preview',
      message:
        'Outbound email service is not configured (set RESEND_API_KEY and EMAIL_FROM in server Secrets for live email delivery).',
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [params.to],
          subject: params.subject,
          text: params.text,
        }),
      });
      if (!res.ok) {
        return {
          delivered: false,
          mode: 'email',
          message: `Email provider rejected delivery (HTTP ${res.status}).`,
        };
      }
      return {
        delivered: true,
        mode: 'email',
        message: 'Verification email sent.',
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return {
      delivered: false,
      mode: 'email',
      message: 'Could not reach outbound email service. Please try again shortly.',
    };
  }
}

export async function sendVerificationCodeEmail(params: {
  to: string;
  displayName: string;
  code: string;
  ttlMinutes: number;
}): Promise<EmailDeliveryResult> {
  if (!isEmailDeliveryConfigured()) {
    return {
      delivered: false,
      mode: 'preview',
      message:
        'No outbound email server is configured in this environment. Use the single-use verification code shown below.',
    };
  }
  return sendViaResend({
    to: params.to,
    subject: 'OMNI AGENT 2.0 — Verify your email address',
    text: [
      `Hello ${params.displayName},`,
      '',
      'Welcome to OMNI AGENT 2.0.',
      `Your single-use email verification code is: ${params.code}`,
      '',
      `This code expires in ${params.ttlMinutes} minutes. If you did not create this account, you can safely ignore this message.`,
      '',
      'OMNI AGENT 2.0 — Simple Outside. Powerful Inside.',
      'An Independent AI Innovation by K. Naga Rohith',
    ].join('\n'),
  });
}

export async function sendPasswordResetCodeEmail(params: {
  to: string;
  displayName: string;
  code: string;
  ttlMinutes: number;
}): Promise<EmailDeliveryResult> {
  if (!isEmailDeliveryConfigured()) {
    return {
      delivered: false,
      mode: 'preview',
      message:
        'No outbound email server is configured in this environment. Use the single-use recovery code shown below.',
    };
  }
  return sendViaResend({
    to: params.to,
    subject: 'OMNI AGENT 2.0 — Password recovery code',
    text: [
      `Hello ${params.displayName},`,
      '',
      'A password reset was requested for your OMNI AGENT 2.0 account.',
      `Your single-use password recovery code is: ${params.code}`,
      '',
      `This code expires in ${params.ttlMinutes} minutes. If you did not request a reset, ignore this email and your password will remain unchanged.`,
      '',
      'OMNI AGENT 2.0 — Simple Outside. Powerful Inside.',
    ].join('\n'),
  });
}
