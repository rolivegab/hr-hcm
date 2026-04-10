import { Body, Controller, Get, Param, Post } from '@nestjs/common';

import { CurrentUser } from '../auth/current-user.decorator.js';
import { UserRoles, type AuthenticatedUser } from '../auth/authenticated-request.js';
import { Roles } from '../auth/roles.decorator.js';
import { CreateTimeOffRequestDto } from './dto/create-time-off-request.dto.js';
import { TimeOffService } from './time-off.service.js';

@Controller('time-off')
export class TimeOffController {
  public constructor(private readonly timeOffService: TimeOffService) {}

  @Roles(UserRoles.Employee, UserRoles.Manager)
  @Get()
  public listRequests(@CurrentUser() user: AuthenticatedUser) {
    return {
      items: this.timeOffService.listRequests(user),
    };
  }

  @Roles(UserRoles.Employee, UserRoles.Manager)
  @Get(':id')
  public getRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return {
      request: this.timeOffService.getRequest(user, id),
    };
  }

  @Roles(UserRoles.Employee)
  @Post()
  public createRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateTimeOffRequestDto,
  ) {
    return this.timeOffService.createRequest(user, body);
  }

  @Roles(UserRoles.Manager)
  @Post(':id/approve')
  public approveRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.timeOffService.approveRequest(user, id);
  }

  @Roles(UserRoles.Manager)
  @Post(':id/reject')
  public rejectRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.timeOffService.rejectRequest(user, id);
  }

  @Roles(UserRoles.Employee, UserRoles.Manager)
  @Post(':id/cancel')
  public cancelRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.timeOffService.cancelRequest(user, id);
  }
}
