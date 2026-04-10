import {
  CanActivate,
  Injectable,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import {
  isUserRole,
  type AuthenticatedRequest,
  type UserRole,
} from './authenticated-request.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';

@Injectable()
export class AuthHeadersGuard implements CanActivate {
  public constructor(private readonly reflector: Reflector) {}

  public canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = this.readHeader(request, 'x-user-id');
    const rolesHeader = this.readHeader(request, 'x-user-roles');

    if (!userId) {
      throw new UnauthorizedException('X-User-Id header is required.');
    }

    if (!rolesHeader) {
      throw new UnauthorizedException('X-User-Roles header is required.');
    }

    const roles = rolesHeader
      .split(',')
      .map((role) => role.trim().toLowerCase())
      .filter((role) => role.length > 0);

    if (roles.length === 0) {
      throw new UnauthorizedException('X-User-Roles header is required.');
    }

    if (!roles.every(isUserRole)) {
      throw new UnauthorizedException(
        'X-User-Roles header contains unsupported roles.',
      );
    }

    request.authUser = {
      userId,
      roles: roles as UserRole[],
    };

    return true;
  }

  private readHeader(
    request: AuthenticatedRequest,
    key: string,
  ): string {
    const rawHeader = request.headers[key];
    if (typeof rawHeader === 'string') {
      return rawHeader.trim();
    }

    if (Array.isArray(rawHeader)) {
      return (rawHeader[0] ?? '').trim();
    }

    return '';
  }
}
