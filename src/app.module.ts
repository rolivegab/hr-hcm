import { DynamicModule, Module } from '@nestjs/common';

import { BalancesController } from './balances/balances.controller.js';
import { BalancesService } from './balances/balances.service.js';
import { type AppConfig, APP_CONFIG } from './config/app-config.js';
import { BalancesRepository } from './database/balances.repository.js';
import { DatabaseService } from './database/database.service.js';
import { HcmWebhookSubscriptionsRepository } from './database/hcm-webhook-subscriptions.repository.js';
import { ManagerAssignmentsRepository } from './database/manager-assignments.repository.js';
import { TimeOffRequestsRepository } from './database/time-off-requests.repository.js';
import { HcmClient } from './hcm/hcm.client.js';
import { HcmIntegrationsController } from './hcm/hcm-integrations.controller.js';
import { HcmSubscriptionsService } from './hcm/hcm-subscriptions.service.js';
import { ManagerAssignmentsController } from './manager-assignments/manager-assignments.controller.js';
import { TimeOffController } from './time-off/time-off.controller.js';
import { TimeOffService } from './time-off/time-off.service.js';
import { HcmWebhooksController } from './webhooks/hcm-webhooks.controller.js';

@Module({})
export class AppModule {
  public static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        BalancesController,
        TimeOffController,
        HcmWebhooksController,
        HcmIntegrationsController,
        ManagerAssignmentsController,
      ],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        DatabaseService,
        BalancesRepository,
        HcmWebhookSubscriptionsRepository,
        ManagerAssignmentsRepository,
        TimeOffRequestsRepository,
        HcmClient,
        HcmSubscriptionsService,
        BalancesService,
        TimeOffService,
      ],
    };
  }
}
