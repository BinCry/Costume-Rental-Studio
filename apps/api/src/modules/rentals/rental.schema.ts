import { z } from 'zod';
import { phoneSchema } from '../../common/validation/phone.js';

const statuses = [
  'PENDING_CONFIRMATION',
  'PENDING_DEPOSIT',
  'CONFIRMED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'ACTIVE',
  'RETURN_INSPECTION',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'NO_SHOW',
] as const;
const grade = ['NEW', 'GOOD', 'FAIR', 'POOR', 'DAMAGED'] as const;
const activeStatuses = [
  'CONFIRMED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'ACTIVE',
  'RETURN_INSPECTION',
] as const;

export const orderIdSchema = z.object({ orderId: z.uuid() });
export const clientRequestIdSchema = z.object({ requestId: z.uuid() });
export const rentalPickupDateSchema = z.coerce
  .date()
  .refine((date) => date.getTime() >= Date.now(), {
    message: 'Thời điểm nhận đồ không được ở quá khứ.',
  });
const accessorySchema = z
  .object({ modelAccessoryId: z.uuid(), quantity: z.coerce.number().int().min(1).max(20) })
  .strict();
const itemSchema = z
  .object({ variantId: z.uuid(), accessories: z.array(accessorySchema).max(20).default([]) })
  .strict();
const orderBase = z
  .object({
    customerUserId: z.uuid(),
    pickupBranchId: z.uuid(),
    channel: z.string().trim().min(1).max(30).default('STAFF'),
    plannedStartAt: z.coerce.date(),
    plannedDueAt: z.coerce.date(),
    customerNote: z.string().trim().max(10_000).nullable().optional(),
    contactName: z.string().trim().min(1).max(255).optional(),
    contactPhone: phoneSchema.optional(),
    promotionCode: z.string().trim().min(1).max(100).optional(),
    items: z.array(itemSchema).min(1).max(50),
  })
  .strict()
  .refine((v) => v.plannedDueAt > v.plannedStartAt, {
    path: ['plannedDueAt'],
    message: 'plannedDueAt must be after plannedStartAt',
  });

export const quoteSchema = orderBase.safeExtend({ plannedStartAt: rentalPickupDateSchema });
const expectedQuoteSchema = z
  .object({
    policyVersionId: z.uuid(),
    subtotalVnd: z.coerce.bigint().nonnegative(),
    depositVnd: z.coerce.bigint().nonnegative(),
    advanceDepositVnd: z.coerce.bigint().nonnegative().optional(),
    discountVnd: z.coerce.bigint().nonnegative(),
    totalDueVnd: z.coerce.bigint().nonnegative(),
    items: z
      .array(
        z
          .object({
            variantId: z.uuid(),
            dailyRentalPriceVnd: z.coerce.bigint().nonnegative(),
            depositAmountVnd: z.coerce.bigint().nonnegative(),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();
export const createOrderSchema = orderBase
  .safeExtend({
    expectedQuote: expectedQuoteSchema.optional(),
    clientRequestId: z.uuid().optional(),
    onlineDeposit: z.boolean().optional(),
    /** The order was placed from the cart, so its items leave the cart. */
    fromCart: z.boolean().optional(),
  })
  .superRefine((value, context) => {
    // A replay can arrive after pickup time; the service checks the date for new orders.
    if (!value.clientRequestId && value.plannedStartAt.getTime() < Date.now())
      context.addIssue({
        code: 'custom',
        path: ['plannedStartAt'],
        message: 'Thời điểm nhận đồ không được ở quá khứ.',
      });
  });
export const updateOrderSchema = orderBase.extend({
  expectedVersion: z.coerce.number().int().positive(),
});
export const rescheduleOrderSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    plannedStartAt: rentalPickupDateSchema,
    plannedDueAt: z.coerce.date(),
  })
  .strict()
  .refine((v) => v.plannedDueAt > v.plannedStartAt, {
    path: ['plannedDueAt'],
    message: 'Thời điểm trả đồ phải sau thời điểm nhận.',
  });
export const listOrdersSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  customerUserId: z.uuid().optional(),
  pickupBranchId: z.uuid().optional(),
  status: z.enum(statuses).optional(),
  plannedFrom: z.coerce.date().optional(),
  plannedTo: z.coerce.date().optional(),
  sortBy: z
    .enum(['orderCode', 'status', 'plannedStartAt', 'plannedDueAt', 'createdAt', 'updatedAt'])
    .default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
export const availabilitySchema = z
  .object({
    variantId: z.uuid(),
    pickupBranchId: z.uuid(),
    plannedStartAt: rentalPickupDateSchema,
    plannedDueAt: z.coerce.date(),
  })
  .refine((v) => v.plannedDueAt > v.plannedStartAt, {
    path: ['plannedDueAt'],
    message: 'plannedDueAt must be after plannedStartAt',
  });
export const versionSchema = z
  .object({ expectedVersion: z.coerce.number().int().positive() })
  .strict();
export const reasonSchema = versionSchema
  .extend({ reason: z.string().trim().min(1).max(10_000) })
  .strict();
export const cancellationPreviewSchema = z.object({
  source: z.enum(['CUSTOMER', 'STUDIO']).optional(),
});
export const cancellationSchema = reasonSchema.extend({
  ...cancellationPreviewSchema.shape,
  expectedCancellation: z
    .object({
      feeVnd: z.coerce.bigint().nonnegative(),
      refundVnd: z.coerce.bigint().nonnegative(),
    })
    .strict()
    .optional(),
});
export const confirmSchema = versionSchema
  .extend({
    allocations: z
      .array(z.object({ orderItemId: z.uuid(), unitId: z.uuid() }).strict())
      .min(1)
      .max(50),
  })
  .strict()
  .refine(
    (input) =>
      new Set(input.allocations.map((allocation) => allocation.unitId)).size ===
      input.allocations.length,
    {
      message: 'Unit ids must be unique',
      path: ['allocations'],
    },
  );
export const reallocateSchema = versionSchema
  .extend({ orderItemId: z.uuid(), unitId: z.uuid(), reason: z.string().trim().min(1).max(10_000) })
  .strict();
export const extensionPreviewSchema = z.object({ newDueAt: z.coerce.date() }).strict();
export const extendOrderSchema = reasonSchema.extend(extensionPreviewSchema.shape);
export const amendOrderItemSchema = versionSchema
  .extend({
    newVariantId: z.uuid(),
    newUnitId: z.uuid(),
    reason: z.string().trim().min(1).max(10_000),
  })
  .strict();
const evidenceSchema = z
  .object({
    uploadKey: z.string().trim().min(1).max(500),
    contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    size: z.coerce.number().int().positive(),
    capturedAt: z.coerce.date().optional(),
  })
  .strict();
export const pickupSchema = versionSchema
  .extend({
    items: z
      .array(
        z
          .object({
            orderItemId: z.uuid(),
            conditionGrade: z.enum(grade),
            conditionNotes: z.string().trim().max(10_000).optional(),
            evidence: z.array(evidenceSchema).min(1).max(10),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();
export const returnSchema = versionSchema
  .extend({
    partial: z.boolean().default(false),
    returnNotes: z.string().trim().max(10_000).nullable().optional(),
    items: z
      .array(
        z
          .object({
            orderItemId: z.uuid(),
            returnConditionGrade: z.enum(grade).optional(),
            isMissing: z.boolean().default(false),
            damageNotes: z.string().trim().max(10_000).nullable().optional(),
            nextOperationalStatus: z.enum(['CLEANING', 'REPAIR']).optional(),
            repairBlockedUntil: z.coerce.date().optional(),
            evidence: z.array(evidenceSchema).min(1).max(10),
            accessories: z
              .array(
                z
                  .object({
                    accessoryId: z.uuid(),
                    quantityReturned: z.coerce.number().int().min(0).max(100),
                    conditionIn: z.enum(grade).nullable().optional(),
                  })
                  .strict(),
              )
              .default([]),
          })
          .strict()
          .superRefine((item, context) => {
            if (item.isMissing) return;
            if (!item.returnConditionGrade)
              context.addIssue({
                code: 'custom',
                path: ['returnConditionGrade'],
                message: 'Returned items require a condition grade',
              });
            if (!item.nextOperationalStatus)
              context.addIssue({
                code: 'custom',
                path: ['nextOperationalStatus'],
                message: 'Returned items require the next operational status',
              });
            if (item.returnConditionGrade === 'DAMAGED' && item.nextOperationalStatus !== 'REPAIR')
              context.addIssue({
                code: 'custom',
                path: ['nextOperationalStatus'],
                message: 'Damaged items must enter repair',
              });
          }),
      )
      .min(1)
      .max(50),
  })
  .strict();
const assessmentAccessorySchema = z
  .object({
    accessoryId: z.uuid(),
    damageFeeVnd: z.coerce.bigint().min(0n).default(0n),
    missingFeeVnd: z.coerce.bigint().min(0n).default(0n),
  })
  .strict();
export const assessmentSchema = versionSchema
  .extend({
    items: z
      .array(
        z
          .object({
            orderItemId: z.uuid(),
            damageFeeVnd: z.coerce.bigint().min(0n).default(0n),
            missingFeeVnd: z.coerce.bigint().min(0n).default(0n),
            accessories: z.array(assessmentAccessorySchema).default([]),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();
export const debtListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  pickupBranchId: z.uuid().optional(),
  customerUserId: z.uuid().optional(),
});
export const completeSchema = versionSchema
  .extend({
    otherFeeVnd: z.coerce.bigint().min(0n).default(0n),
    depositDeductionVnd: z.coerce.bigint().min(0n).default(0n),
    settlementNote: z.string().trim().max(10_000).nullable().optional(),
  })
  .strict();
export const eventListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export { activeStatuses };
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type QuoteInput = z.infer<typeof quoteSchema>;
export type CancellationInput = z.infer<typeof cancellationSchema>;
export type RescheduleOrderInput = z.infer<typeof rescheduleOrderSchema>;
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;
export type ListOrdersInput = z.infer<typeof listOrdersSchema>;
export type ConfirmInput = z.infer<typeof confirmSchema>;
export type ReallocateInput = z.infer<typeof reallocateSchema>;
export type ExtendOrderInput = z.infer<typeof extendOrderSchema>;
export type AmendOrderItemInput = z.infer<typeof amendOrderItemSchema>;
export type PickupInput = z.infer<typeof pickupSchema>;
export type ReturnInput = z.infer<typeof returnSchema>;
export type AssessmentInput = z.infer<typeof assessmentSchema>;
export type DebtListInput = z.infer<typeof debtListSchema>;
export type CompleteInput = z.infer<typeof completeSchema>;
