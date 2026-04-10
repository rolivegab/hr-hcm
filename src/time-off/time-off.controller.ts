import { Body, Controller, Param, Post } from '@nestjs/common';

import { CurrentEmployeeId } from '../auth/current-employee-id.decorator.js';
import { CreateTimeOffRequestDto } from './dto/create-time-off-request.dto.js';
import { TimeOffService } from './time-off.service.js';

@Controller('time-off')
export class TimeOffController {
  public constructor(private readonly timeOffService: TimeOffService) {}

  @Post()
  public createRequest(
    @CurrentEmployeeId() employeeId: string,
    @Body() body: CreateTimeOffRequestDto,
  ) {
    return this.timeOffService.createRequest(employeeId, body);
  }

  @Post(':id/approve')
  public approveRequest(
    @CurrentEmployeeId() employeeId: string,
    @Param('id') id: string,
  ) {
    return this.timeOffService.approveRequest(employeeId, id);
  }

  @Post(':id/reject')
  public rejectRequest(
    @CurrentEmployeeId() employeeId: string,
    @Param('id') id: string,
  ) {
    return this.timeOffService.rejectRequest(employeeId, id);
  }

  @Post(':id/cancel')
  public cancelRequest(
    @CurrentEmployeeId() employeeId: string,
    @Param('id') id: string,
  ) {
    return this.timeOffService.cancelRequest(employeeId, id);
  }
}
