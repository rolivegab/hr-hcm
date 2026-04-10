import {
  ArgumentMetadata,
  BadRequestException,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import { z, type ZodType } from 'zod';

export function booleanFromUnknown() {
  return z
    .any()
    .transform((value, context) => {
      if (typeof value === 'boolean') {
        return value;
      }

      if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === 'true') {
          return true;
        }

        if (normalized === 'false') {
          return false;
        }
      }

      context.issues.push({
        code: 'custom',
        message: 'Expected a boolean value.',
        input: value,
      });

      return z.NEVER;
    })
    .pipe(z.boolean());
}

@Injectable()
export class ZodValidationPipe implements PipeTransform {
  public transform(value: unknown, metadata: ArgumentMetadata): unknown {
    const schema = getSchemaFromMetatype(metadata.metatype);
    if (!schema) {
      return value;
    }

    const result = schema.safeParse(value);
    if (result.success) {
      return result.data;
    }

    throw new BadRequestException({
      message: 'Validation failed.',
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
        code: issue.code,
      })),
    });
  }
}

type ZodDtoLike = {
  schema?: ZodType;
};

function getSchemaFromMetatype(
  metatype: ArgumentMetadata['metatype'],
): ZodType | null {
  if (!metatype) {
    return null;
  }

  const candidate = metatype as ZodDtoLike;
  if (candidate.schema) {
    return candidate.schema;
  }

  return null;
}
