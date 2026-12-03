/* eslint-disable @typescript-eslint/no-unsafe-argument */
import { Router } from 'express';
import { z } from 'zod';

import { AppError } from '../../common/errors/app-error.js';
import { listQuerySchema } from '../../common/http/query.js';
import { sendSuccess } from '../../common/http/response.js';
import { requireAuthentication } from '../auth/auth.middleware.js';
import * as chat from './chat.service.js';

const targetSchema = z.union([
  z.strictObject({ branchId: z.uuid() }),
  z.strictObject({ orderCode: z.string().trim().min(1).max(100) }),
]);
const textMessageSchema = z.strictObject({
  text: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .refine((text) => !text.includes(String.fromCharCode(0))),
  clientMessageId: z.uuid(),
});
const catalogMessageSchema = z.strictObject({
  catalogModelId: z.uuid(),
  clientMessageId: z.uuid(),
});
const messageSchema = z.union([textMessageSchema, catalogMessageSchema]);
const firstMessageSchema = textMessageSchema.extend({ target: targetSchema });
const idSchema = z.object({ id: z.uuid() });
const sequenceSchema = z.coerce.number().int().min(1).max(2147483647);
const messageQuerySchema = z
  .object({ before: sequenceSchema.optional(), after: sequenceSchema.optional() })
  .refine(({ before, after }) => before === undefined || after === undefined);
const conversationListSchema = listQuerySchema.extend({
  branchId: z.uuid().optional(),
  waiting: z.literal('true').optional(),
});
const readSchema = z.object({ through: z.number().int().min(1).max(2147483647) });

function parse<T>(schema: z.ZodType<T>, input: unknown) {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new AppError(400, 'VALIDATION_ERROR', 'Thông tin tin nhắn không hợp lệ.');
  return result.data;
}

export const chatRouter = Router();
chatRouter.use(requireAuthentication, (_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});

chatRouter.get('/context', async (request, response) =>
  sendSuccess(
    response,
    await chat.getContext(response.locals.actor, parse(targetSchema, request.query)),
  ),
);

chatRouter.get('/unread', async (_request, response) =>
  sendSuccess(response, await chat.countUnread(response.locals.actor)),
);

chatRouter.get('/conversations', async (request, response) =>
  sendSuccess(
    response,
    await chat.listConversations(
      response.locals.actor,
      parse(conversationListSchema, request.query),
    ),
  ),
);

chatRouter.post('/conversations', async (request, response) => {
  const { target, ...message } = parse(firstMessageSchema, request.body);
  return sendSuccess(
    response,
    await chat.startConversation(response.locals.actor, target, message),
  );
});

chatRouter.get('/conversations/:id/messages', async (request, response) =>
  sendSuccess(
    response,
    await chat.listMessages(
      response.locals.actor,
      parse(idSchema, request.params).id,
      parse(messageQuerySchema, request.query),
    ),
  ),
);

chatRouter.post('/conversations/:id/messages', async (request, response) =>
  sendSuccess(
    response,
    await chat.sendMessage(
      response.locals.actor,
      parse(idSchema, request.params).id,
      parse(messageSchema, request.body),
    ),
  ),
);

chatRouter.post('/conversations/:id/read', async (request, response) =>
  sendSuccess(
    response,
    await chat.markRead(
      response.locals.actor,
      parse(idSchema, request.params).id,
      parse(readSchema, request.body).through,
    ),
  ),
);
