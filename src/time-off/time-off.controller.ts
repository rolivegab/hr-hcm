import { Body, Controller, Param, Post } from '@nestjs/common';

import { CreateTimeOffRequestDto } from './dto/create-time-off-request.dto.js';
import { TimeOffService } from './time-off.service.js';

@Controller('time-off')
export class TimeOffController {
  public constructor(private readonly timeOffService: TimeOffService) {}

  @Post()
  public createRequest(@Body() body: CreateTimeOffRequestDto) {
    return this.timeOffService.createRequest(body);
  }

  @Post(':id/approve')
  public approveRequest(@Param('id') id: string) {
    return this.timeOffService.approveRequest(id);
  }

  @Post(':id/reject')
  public rejectRequest(@Param('id') id: string) {
    return this.timeOffService.rejectRequest(id);
  }

  @Post(':id/cancel')
  public cancelRequest(@Param('id') id: string) {
    return this.timeOffService.cancelRequest(id);
  }
}
