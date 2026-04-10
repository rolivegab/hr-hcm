import { DynamicModule, Module } from '@nestjs/common';

import { BalancesController } from './balances/balances.controller.js';
import { BalancesService } from './balances/balances.service.js';
import { type AppConfig, APP_CONFIG } from './config/app-config.js';
import { BalancesRepository } from './database/balances.repository.js';
import { DatabaseService } from './database/database.service.js';
import { TimeOffRequestsRepository } from './database/time-off-requests.repository.js';
import { HcmClient } from './hcm/hcm.client.js';
import { TimeOffController } from './time-off/time-off.controller.js';
import { TimeOffService } from './time-off/time-off.service.js';
import { HcmWebhooksController } from './webhooks/hcm-webhooks.controller.js';

@Module({})
export class AppModule {
  public static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [BalancesController, TimeOffController, HcmWebhooksController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        DatabaseService,
        BalancesRepository,
        TimeOffRequestsRepository,
        HcmClient,
        BalancesService,
        TimeOffService,
      ],
    };
  }
}
