import { Body, Controller, Post } from '@nestjs/common';

import { UserRoles } from '../auth/authenticated-request.js';
import { Roles } from '../auth/roles.decorator.js';
import { ManagerAssignmentsRepository } from '../database/manager-assignments.repository.js';
import { UpsertManagerAssignmentDto } from './dto/upsert-manager-assignment.dto.js';

@Controller('manager-assignments')
export class ManagerAssignmentsController {
  public constructor(
    private readonly managerAssignmentsRepository: ManagerAssignmentsRepository,
  ) {}

  @Roles(UserRoles.Admin)
  @Post()
  public upsertAssignment(@Body() body: UpsertManagerAssignmentDto) {
    return {
      assignment: this.managerAssignmentsRepository.upsert(body),
    };
  }
}
