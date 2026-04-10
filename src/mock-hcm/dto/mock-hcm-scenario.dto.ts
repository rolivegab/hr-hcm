import { z } from 'zod';

import { booleanFromUnknown } from '../../shared/zod-validation.js';
import { MockHcmOperations } from '../mock-hcm.types.js';

const mockHcmOperationSchema = z.enum(MockHcmOperations);

export const mockHcmScenarioSchema = z.object({
  unavailableOperations: z.array(mockHcmOperationSchema).optional(),
  invalidResponseOperations: z.array(mockHcmOperationSchema).optional(),
  injectMalformedSnapshotRow: booleanFromUnknown().optional(),
});

export class MockHcmScenarioDto {
  public static readonly schema = mockHcmScenarioSchema;

  public unavailableOperations?: (typeof MockHcmOperations)[number][];
  public invalidResponseOperations?: (typeof MockHcmOperations)[number][];
  public injectMalformedSnapshotRow?: boolean;
}
