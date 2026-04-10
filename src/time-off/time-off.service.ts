import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import {
  UserRoles,
  type AuthenticatedUser,
} from '../auth/authenticated-request.js';
import { BalancesRepository } from '../database/balances.repository.js';
import { DatabaseService } from '../database/database.service.js';
import { ManagerAssignmentsRepository } from '../database/manager-assignments.repository.js';
import { TimeOffRequestsRepository } from '../database/time-off-requests.repository.js';
import { HcmClient } from '../hcm/hcm.client.js';
import {
  HcmBusinessRuleError,
  HcmInvalidResponseError,
  HcmUnavailableError,
} from '../hcm/hcm.types.js';
import {
  RequestStatuses,
  type BalanceRecord,
  type HcmBalanceSnapshot,
  type TimeOffRequestRecord,
} from '../shared/domain.js';
import type { CreateTimeOffRequestDto } from './dto/create-time-off-request.dto.js';

@Injectable()
export class TimeOffService {
  public constructor(
    private readonly databaseService: DatabaseService,
    private readonly balancesRepository: BalancesRepository,
    private readonly managerAssignmentsRepository: ManagerAssignmentsRepository,
    private readonly timeOffRequestsRepository: TimeOffRequestsRepository,
    private readonly hcmClient: HcmClient,
  ) {}

  public async createRequest(
    user: AuthenticatedUser,
    input: CreateTimeOffRequestDto,
  ): Promise<{ request: TimeOffRequestRecord; balance: BalanceRecord }> {
    this.assertCanCreateRequest(user, input.employeeId);

    const {
      balance,
      hydratedFromHcm,
    } = await this.resolveCreateBalance(
      input.employeeId,
      input.locationId,
    );

    if (balance.balance < input.amount) {
      throw new ConflictException('Insufficient local balance.');
    }

    const effectiveBalance = hydratedFromHcm
      ? balance
      : await this.validateAgainstHcmOnCreate(balance, input.amount);
    const createdWithHcmValidation = hydratedFromHcm || effectiveBalance.version !== balance.version;

    const request = this.timeOffRequestsRepository.create({
      id: randomUUID(),
      employeeId: input.employeeId,
      locationId: input.locationId,
      amount: input.amount,
      createdWithHcmValidation,
    });

    return {
      request,
      balance: effectiveBalance,
    };
  }

  public listRequests(user: AuthenticatedUser): TimeOffRequestRecord[] {
    if (user.roles.includes(UserRoles.Manager)) {
      const assignments = this.managerAssignmentsRepository.listByManager(user.userId);
      if (assignments.length === 0) {
        return [];
      }

      const assignmentKeys = new Set(
        assignments.map((assignment) =>
          this.assignmentKey(assignment.employeeId, assignment.locationId),
        ),
      );

      return this.timeOffRequestsRepository
        .list()
        .filter((request) =>
          assignmentKeys.has(this.assignmentKey(request.employeeId, request.locationId)),
        );
    }

    if (user.roles.includes(UserRoles.Employee)) {
      return this.timeOffRequestsRepository.list({
        employeeId: user.userId,
      });
    }

    throw new ForbiddenException(
      'Only employees or managers can retrieve time-off requests.',
    );
  }

  public getRequest(
    user: AuthenticatedUser,
    id: string,
  ): TimeOffRequestRecord {
    const request = this.requireRequest(id);

    if (user.roles.includes(UserRoles.Manager)) {
      this.assertManagerAssignedToScope(
        user.userId,
        request.employeeId,
        request.locationId,
        'retrieve requests',
      );
      return request;
    }

    if (
      user.roles.includes(UserRoles.Employee) &&
      user.userId === request.employeeId
    ) {
      return request;
    }

    throw new ForbiddenException(
      'Employees can only retrieve their own requests.',
    );
  }

  public async approveRequest(
    user: AuthenticatedUser,
    id: string,
  ): Promise<{ request: TimeOffRequestRecord; balance: BalanceRecord }> {
    this.assertManager(user);
    const request = this.requireRequest(id);
    this.assertManagerAssignedToScope(
      user.userId,
      request.employeeId,
      request.locationId,
      'approve requests',
    );

    if (request.status === RequestStatuses.Approved) {
      const existingBalance = this.requireBalance(request.employeeId, request.locationId);
      return { request, balance: existingBalance };
    }

    if (
      request.status === RequestStatuses.PendingSync &&
      request.deductedAt !== null
    ) {
      throw new ConflictException(
        'Request cancellation is pending synchronization and cannot be approved.',
      );
    }

    if (
      request.status !== RequestStatuses.Pending &&
      request.status !== RequestStatuses.PendingSync
    ) {
      throw new ConflictException(
        `Only pending or approval-pending-sync requests can be approved. Current state: ${request.status}.`,
      );
    }

    const localBalance = this.requireBalance(request.employeeId, request.locationId);
    if (localBalance.balance < request.amount) {
      throw new ConflictException('Insufficient local balance at approval time.');
    }

    let authoritativeBalance!: HcmBalanceSnapshot;
    try {
      authoritativeBalance = await this.hcmClient.deductBalance({
        employeeId: request.employeeId,
        locationId: request.locationId,
        amount: request.amount,
        requestId: request.id,
      });
    } catch (error) {
      await this.reconcileAfterAmbiguousMutation(error, request);
      this.handleHcmFailure(error, request);
    }

    let updatedRequest!: TimeOffRequestRecord;
    let updatedBalance!: BalanceRecord;

    this.databaseService.transaction(() => {
      updatedBalance = this.balancesRepository.upsertAuthoritativeBalance(
        authoritativeBalance,
      );
      updatedRequest = this.timeOffRequestsRepository.updateState({
        id: request.id,
        status: RequestStatuses.Approved,
        deductedAt: authoritativeBalance.updatedAt,
        lastError: null,
      });
    });

    return { request: updatedRequest, balance: updatedBalance };
  }

  public rejectRequest(
    user: AuthenticatedUser,
    id: string,
  ): { request: TimeOffRequestRecord; balance: BalanceRecord } {
    this.assertManager(user);
    const request = this.requireRequest(id);
    this.assertManagerAssignedToScope(
      user.userId,
      request.employeeId,
      request.locationId,
      'reject requests',
    );
    const balance = this.requireBalance(request.employeeId, request.locationId);

    if (request.status === RequestStatuses.Rejected) {
      return { request, balance };
    }

    if (request.status !== RequestStatuses.Pending) {
      throw new ConflictException(
        `Only pending requests can be rejected. Current state: ${request.status}.`,
      );
    }

    const updatedRequest = this.timeOffRequestsRepository.updateState({
      id,
      status: RequestStatuses.Rejected,
      lastError: null,
    });

    return { request: updatedRequest, balance };
  }

  public async cancelRequest(
    user: AuthenticatedUser,
    id: string,
  ): Promise<{ request: TimeOffRequestRecord; balance: BalanceRecord }> {
    const request = this.requireRequest(id);
    this.assertCanCancelRequest(user, request);

    if (request.status === RequestStatuses.Cancelled) {
      const currentBalance = this.requireBalance(request.employeeId, request.locationId);
      return { request, balance: currentBalance };
    }

    if (request.status === RequestStatuses.Pending) {
      const updatedRequest = this.timeOffRequestsRepository.updateState({
        id,
        status: RequestStatuses.Cancelled,
        lastError: null,
      });
      const balance = this.requireBalance(request.employeeId, request.locationId);
      return { request: updatedRequest, balance };
    }

    if (
      request.status === RequestStatuses.PendingSync &&
      request.deductedAt === null
    ) {
      throw new ConflictException(
        'Request approval is pending synchronization and cannot be cancelled yet.',
      );
    }

    if (
      request.status !== RequestStatuses.Approved &&
      request.status !== RequestStatuses.PendingSync
    ) {
      throw new ConflictException(
        `Only pending, approved, or cancellation-pending-sync requests can be cancelled. Current state: ${request.status}.`,
      );
    }

    let authoritativeBalance!: HcmBalanceSnapshot;
    try {
      authoritativeBalance = await this.hcmClient.restoreBalance({
        employeeId: request.employeeId,
        locationId: request.locationId,
        amount: request.amount,
        requestId: request.id,
      });
    } catch (error) {
      await this.reconcileAfterAmbiguousMutation(error, request);
      this.handleHcmFailure(error, request);
    }

    let updatedRequest!: TimeOffRequestRecord;
    let updatedBalance!: BalanceRecord;

    this.databaseService.transaction(() => {
      updatedBalance = this.balancesRepository.upsertAuthoritativeBalance(
        authoritativeBalance,
      );
      updatedRequest = this.timeOffRequestsRepository.updateState({
        id,
        status: RequestStatuses.Cancelled,
        deductedAt: null,
        lastError: null,
      });
    });

    return { request: updatedRequest, balance: updatedBalance };
  }

  private assertCanCreateRequest(
    user: AuthenticatedUser,
    employeeId: string,
  ): void {
    if (!user.roles.includes(UserRoles.Employee)) {
      throw new ForbiddenException(
        'Only employees can create time-off requests.',
      );
    }

    if (user.userId !== employeeId) {
      throw new ForbiddenException(
        'Employees can only create requests for themselves.',
      );
    }
  }

  private assertCanCancelRequest(
    user: AuthenticatedUser,
    request: TimeOffRequestRecord,
  ): void {
    if (user.roles.includes(UserRoles.Manager)) {
      this.assertManagerAssignedToScope(
        user.userId,
        request.employeeId,
        request.locationId,
        'cancel requests',
      );
      return;
    }

    if (
      user.roles.includes(UserRoles.Employee) &&
      user.userId === request.employeeId
    ) {
      return;
    }

    if (user.roles.includes(UserRoles.Employee)) {
      throw new ForbiddenException(
        'Employees can only cancel their own requests.',
      );
    }

    throw new ForbiddenException(
      'Only employees or managers can cancel time-off requests.',
    );
  }

  private assertManagerAssignedToScope(
    managerId: string,
    employeeId: string,
    locationId: string,
    action: string,
  ): void {
    if (
      this.managerAssignmentsRepository.isAssigned(managerId, employeeId, locationId)
    ) {
      return;
    }

    throw new ForbiddenException(
      `Managers can only ${action} for assigned employee/location scopes.`,
    );
  }

  private assertManager(user: AuthenticatedUser): void {
    if (!user.roles.includes(UserRoles.Manager)) {
      throw new ForbiddenException(
        'Only managers can approve or reject time-off requests.',
      );
    }
  }

  private requireRequest(id: string): TimeOffRequestRecord {
    const request = this.timeOffRequestsRepository.findById(id);
    if (!request) {
      throw new NotFoundException(`Request ${id} was not found.`);
    }

    return request;
  }

  private requireBalance(employeeId: string, locationId: string): BalanceRecord {
    const balance = this.balancesRepository.findByScope(employeeId, locationId);
    if (!balance) {
      throw new NotFoundException(
        'No local balance exists for the employee/location scope.',
      );
    }

    return balance;
  }

  private async resolveCreateBalance(
    employeeId: string,
    locationId: string,
  ): Promise<{
    balance: BalanceRecord;
    hydratedFromHcm: boolean;
  }> {
    const localBalance = this.balancesRepository.findByScope(employeeId, locationId);
    if (localBalance) {
      return {
        balance: localBalance,
        hydratedFromHcm: false,
      };
    }

    try {
      const authoritative = await this.hcmClient.getBalance(employeeId, locationId);
      return {
        balance: this.balancesRepository.upsertAuthoritativeBalance(authoritative),
        hydratedFromHcm: true,
      };
    } catch (error) {
      this.handleHcmFailure(error);
    }
  }

  private async validateAgainstHcmOnCreate(
    localBalance: BalanceRecord,
    requestedAmount: number,
  ): Promise<BalanceRecord> {
    try {
      return await this.validateAgainstHcm(localBalance, requestedAmount);
    } catch (error) {
      if (
        error instanceof ServiceUnavailableException ||
        error instanceof BadGatewayException
      ) {
        return (
          this.balancesRepository.markRefreshStale(
            localBalance.employeeId,
            localBalance.locationId,
            error.message,
          ) ?? localBalance
        );
      }

      throw error;
    }
  }

  private async validateAgainstHcm(
    localBalance: BalanceRecord,
    requestedAmount: number,
  ): Promise<BalanceRecord> {
    try {
      const authoritative = await this.hcmClient.getBalance(
        localBalance.employeeId,
        localBalance.locationId,
      );

      if (authoritative.balance < requestedAmount) {
        const reconciled = this.balancesRepository.markDrifted(authoritative);
        throw new ConflictException('HCM reports insufficient balance.');
      }

      return this.balancesRepository.upsertAuthoritativeBalance(authoritative);
    } catch (error) {
      if (error instanceof ConflictException) {
        throw error;
      }

      this.handleHcmFailure(error);
    }
  }

  private async reconcileAfterAmbiguousMutation(
    error: unknown,
    request: TimeOffRequestRecord,
  ): Promise<void> {
    if (!(error instanceof HcmInvalidResponseError)) {
      return;
    }

    try {
      const authoritative = await this.hcmClient.getBalance(
        request.employeeId,
        request.locationId,
      );

      this.balancesRepository.upsertAuthoritativeBalance(authoritative);
    } catch {
      // Best effort only: preserve the original mutation error if reconciliation fails.
    }
  }

  private handleHcmFailure(
    error: unknown,
    request?: TimeOffRequestRecord,
  ): never {
    if (error instanceof HcmBusinessRuleError) {
      if (error.authoritativeBalance) {
        this.balancesRepository.markDrifted(error.authoritativeBalance);
      }

      if (request) {
        this.timeOffRequestsRepository.updateState({
          id: request.id,
          status: this.resolveBusinessRuleFailureStatus(request),
          lastError: error.message,
        });
      }

      throw new ConflictException(error.message);
    }

    if (error instanceof HcmUnavailableError) {
      if (request) {
        this.timeOffRequestsRepository.updateState({
          id: request.id,
          status: RequestStatuses.PendingSync,
          lastError: error.message,
        });
      }

      throw new ServiceUnavailableException(error.message);
    }

    if (error instanceof HcmInvalidResponseError) {
      if (request) {
        this.timeOffRequestsRepository.updateState({
          id: request.id,
          status: RequestStatuses.PendingSync,
          lastError: error.message,
        });
      }

      throw new BadGatewayException(error.message);
    }

    throw error;
  }

  private resolveBusinessRuleFailureStatus(
    request: TimeOffRequestRecord,
  ): typeof request.status {
    if (request.status !== RequestStatuses.PendingSync) {
      return request.status;
    }

    return request.deductedAt === null
      ? RequestStatuses.Pending
      : RequestStatuses.Approved;
  }

  private assignmentKey(employeeId: string, locationId: string): string {
    return `${employeeId}::${locationId}`;
  }
}
