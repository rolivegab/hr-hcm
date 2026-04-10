import { Module } from '@nestjs/common';

import { MockHcmController } from './mock-hcm.controller.js';
import { MockHcmService } from './mock-hcm.service.js';

@Module({
  controllers: [MockHcmController],
  providers: [MockHcmService],
})
export class MockHcmModule {}
