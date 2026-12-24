import { z } from 'zod';

export const cartUnitLimit = 50;

const scheduleSchema = z
  .strictObject({
    pickupBranchId: z.uuid(),
    plannedStartAt: z.coerce.date(),
    plannedDueAt: z.coerce.date(),
  })
  .refine((value) => value.plannedDueAt > value.plannedStartAt, { path: ['plannedDueAt'] });
const itemSchema = z.strictObject({
  variantId: z.uuid(),
  quantity: z.number().int().min(1).max(cartUnitLimit),
});
const itemsSchema = z
  .array(itemSchema)
  .max(cartUnitLimit)
  .refine((items) => new Set(items.map((item) => item.variantId)).size === items.length);

export const addCartItemSchema = itemSchema.extend({
  mode: z.enum(['ADD', 'ENSURE']).default('ADD'),
  schedule: scheduleSchema.optional(),
});
export const replaceCartSchema = z.strictObject({
  expectedVersion: z.number().int().min(0),
  schedule: scheduleSchema.nullable(),
  items: itemsSchema,
});
export const mergeCartSchema = z.strictObject({
  schedule: scheduleSchema.optional(),
  items: itemsSchema,
});

export type CartSchedule = z.infer<typeof scheduleSchema>;
export type CartItemInput = z.infer<typeof itemSchema>;
export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
export type ReplaceCartInput = z.infer<typeof replaceCartSchema>;
export type MergeCartInput = z.infer<typeof mergeCartSchema>;
