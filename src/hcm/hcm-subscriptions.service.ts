import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { HcmWebhookSubscriptionsRepository } from '../database/hcm-webhook-subscriptions.repository.js';
import { verifyHcmWebhookPayloadSignature } from '../shared/hcm-webhook-signature.js';
import { HcmClient } from './hcm.client.js';

const HCM_PROVIDER = 'mock-hcm';
const WEBHOOK_MAX_AGE_MS = 5 * 60 * 1000;

@Injectable()
export class HcmSubscriptionsService {
  public constructor(
    private readonly hcmClient: HcmClient,
    private readonly subscriptionsRepository: HcmWebhookSubscriptionsRepository,
  ) {}

  public async subscribeToBalanceWebhooks(callbackUrl: string): Promise<{
    provider: string;
    subscriptionId: string;
    callbackUrl: string;
  }> {
    const created = await this.hcmClient.createWebhookSubscription({
      callbackUrl,
      eventTypes: ['balance.updated'],
    });

    const stored = this.subscriptionsRepository.upsert({
      provider: HCM_PROVIDER,
      subscriptionId: created.subscriptionId,
      secret: created.secret,
      callbackUrl,
    });

    return {
      provider: stored.provider,
      subscriptionId: stored.subscriptionId,
      callbackUrl: stored.callbackUrl,
    };
  }

  public verifyIncomingWebhook(input: {
    subscriptionId: string | undefined;
    timestamp: string | undefined;
    signatureHeader: string | undefined;
    rawBody: string;
  }): void {
    if (!input.subscriptionId) {
      throw new UnauthorizedException('X-HCM-Subscription-Id header is required.');
    }

    if (!input.timestamp) {
      throw new UnauthorizedException('X-HCM-Timestamp header is required.');
    }

    if (!input.signatureHeader) {
      throw new UnauthorizedException('X-HCM-Signature header is required.');
    }

    const timestampMs = Date.parse(input.timestamp);
    if (Number.isNaN(timestampMs)) {
      throw new UnauthorizedException('X-HCM-Timestamp header is invalid.');
    }

    if (Math.abs(Date.now() - timestampMs) > WEBHOOK_MAX_AGE_MS) {
      throw new UnauthorizedException('HCM webhook timestamp is too old.');
    }

    const subscription = this.subscriptionsRepository.findBySubscriptionId(
      input.subscriptionId,
    );
    if (!subscription) {
      throw new UnauthorizedException('Unknown HCM webhook subscription.');
    }

    const signature = normalizeSignature(input.signatureHeader);
    const isValid = verifyHcmWebhookPayloadSignature({
      secret: subscription.secret,
      timestamp: input.timestamp,
      rawBody: input.rawBody,
      signature,
    });

    if (!isValid) {
      throw new UnauthorizedException('Invalid HCM webhook signature.');
    }
  }
}

function normalizeSignature(signatureHeader: string): string {
  if (signatureHeader.startsWith('sha256=')) {
    return signatureHeader.slice('sha256='.length);
  }

  if (!/^[a-f0-9]+$/i.test(signatureHeader)) {
    throw new UnauthorizedException('Invalid HCM webhook signature format.');
  }

  return signatureHeader;
}
