import { z } from 'zod';

const timezone = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(
    (value) => {
      try {
        Intl.DateTimeFormat('en-US', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    },
    { message: 'Timezone must be a valid IANA timezone' },
  )
  .default('Asia/Ho_Chi_Minh');

export const branchSortFields = ['branchCode', 'name', 'status', 'createdAt', 'updatedAt'] as const;

export const branchIdSchema = z.object({ branchId: z.uuid() });
export const branchListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  sortBy: z.enum(branchSortFields).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
const branchFields = z.object({
  branchCode: z
    .string()
    .trim()
    .min(2)
    .max(50)
    .regex(/^[A-Za-z0-9-]+$/),
  name: z.string().trim().min(1).max(255),
  address: z.string().trim().min(1),
  phone: z.string().trim().max(30).optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  timezone,
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});
function coordinatesArePaired({
  latitude,
  longitude,
}: {
  latitude?: number | null;
  longitude?: number | null;
}) {
  return (
    (latitude === undefined && longitude === undefined) ||
    (latitude === null && longitude === null) ||
    (typeof latitude === 'number' && typeof longitude === 'number')
  );
}
const coordinateError = 'Provide both latitude and longitude, or clear both';
export const createBranchSchema = branchFields.refine(coordinatesArePaired, coordinateError);
export const updateBranchSchema = branchFields
  .partial()
  .omit({ branchCode: true })
  .refine(coordinatesArePaired, coordinateError);
export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;
export type BranchListInput = z.infer<typeof branchListSchema>;
