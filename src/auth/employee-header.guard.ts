import {
  CanActivate,
  Injectable,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';

import type { AuthenticatedRequest } from './authenticated-request.js';

@Injectable()
export class EmployeeHeaderGuard implements CanActivate {
  public canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const rawHeader = request.headers['x-employee-id'];
    const employeeId =
      typeof rawHeader === 'string'
        ? rawHeader.trim()
        : Array.isArray(rawHeader)
          ? (rawHeader[0] ?? '').trim()
          : '';

    if (!employeeId) {
      throw new UnauthorizedException('X-Employee-Id header is required.');
    }

    request.authEmployeeId = employeeId;
    return true;
  }
}
