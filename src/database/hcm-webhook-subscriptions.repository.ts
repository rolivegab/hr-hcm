import { Injectable } from '@nestjs/common';

import type { HcmWebhookSubscriptionRecord } from '../shared/domain.js';
import { nowIso } from '../shared/time.js';
import { DatabaseService } from './database.service.js';

interface HcmWebhookSubscriptionRow {
  provider: string;
  subscription_id: string;
  secret: string;
  callback_url: string;
  created_at: string;
  updated_at: string;
}

@Injectable()
export class HcmWebhookSubscriptionsRepository {
  public constructor(private readonly databaseService: DatabaseService) {}

  public upsert(input: {
    provider: string;
    subscriptionId: string;
    secret: string;
    callbackUrl: string;
  }): HcmWebhookSubscriptionRecord {
    const timestamp = nowIso();

    this.databaseService.connection
      .prepare(
        `
          INSERT INTO hcm_webhook_subscriptions (
            provider,
            subscription_id,
            secret,
            callback_url,
            created_at,
            updated_at
          )
          VALUES (
            @provider,
            @subscriptionId,
            @secret,
            @callbackUrl,
            @timestamp,
            @timestamp
          )
          ON CONFLICT(provider) DO UPDATE SET
            subscription_id = excluded.subscription_id,
            secret = excluded.secret,
            callback_url = excluded.callback_url,
            updated_at = excluded.updated_at
        `,
      )
      .run({
        provider: input.provider,
        subscriptionId: input.subscriptionId,
        secret: input.secret,
        callbackUrl: input.callbackUrl,
        timestamp,
      });

    const subscription = this.findByProvider(input.provider);
    if (!subscription) {
      throw new Error('Webhook subscription persistence failed unexpectedly.');
    }

    return subscription;
  }

  public findByProvider(provider: string): HcmWebhookSubscriptionRecord | null {
    const row = this.databaseService.connection
      .prepare(
        `
          SELECT
            provider,
            subscription_id,
            secret,
            callback_url,
            created_at,
            updated_at
          FROM hcm_webhook_subscriptions
          WHERE provider = ?
        `,
      )
      .get(provider) as HcmWebhookSubscriptionRow | undefined;

    return row ? mapRow(row) : null;
  }

  public findBySubscriptionId(
    subscriptionId: string,
  ): HcmWebhookSubscriptionRecord | null {
    const row = this.databaseService.connection
      .prepare(
        `
          SELECT
            provider,
            subscription_id,
            secret,
            callback_url,
            created_at,
            updated_at
          FROM hcm_webhook_subscriptions
          WHERE subscription_id = ?
        `,
      )
      .get(subscriptionId) as HcmWebhookSubscriptionRow | undefined;

    return row ? mapRow(row) : null;
  }
}

function mapRow(row: HcmWebhookSubscriptionRow): HcmWebhookSubscriptionRecord {
  return {
    provider: row.provider,
    subscriptionId: row.subscription_id,
    secret: row.secret,
    callbackUrl: row.callback_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
