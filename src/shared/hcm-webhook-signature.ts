import { createHmac, timingSafeEqual } from 'node:crypto';

export function signHcmWebhookPayload(input: {
  secret: string;
  timestamp: string;
  rawBody: string;
}): string {
  return createHmac('sha256', input.secret)
    .update(buildSigningPayload(input.timestamp, input.rawBody))
    .digest('hex');
}

export function verifyHcmWebhookPayloadSignature(input: {
  secret: string;
  timestamp: string;
  rawBody: string;
  signature: string;
}): boolean {
  const expected = signHcmWebhookPayload(input);
  const left = Buffer.from(expected);
  const right = Buffer.from(input.signature);

  if (left.length !== right.length) {
    return false;
  }

  return timingSafeEqual(left, right);
}

function buildSigningPayload(timestamp: string, rawBody: string): string {
  return `${timestamp}.${rawBody}`;
}
