import { Router } from 'express';
import type { z } from 'zod';

import { AppError } from '../../common/errors/app-error.js';
import { sendSuccess } from '../../common/http/response.js';
import { requireAuthentication } from '../auth/auth.middleware.js';
import type { AuthenticatedActor } from '../auth/authorization.js';
import { addCartItemSchema, mergeCartSchema, replaceCartSchema } from './cart.schema.js';
import { addCartItem, getCart, mergeCart, replaceCart } from './cart.service.js';

function parse<T>(schema: z.ZodType<T>, input: unknown) {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid cart');
  return result.data;
}

export const cartRouter = Router();
cartRouter.use((_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
}, requireAuthentication);

cartRouter.get('/', async (_request, response) =>
  sendSuccess(response, await getCart(response.locals.actor as AuthenticatedActor), 'Cart loaded'),
);

cartRouter.put('/', async (request, response) =>
  sendSuccess(
    response,
    await replaceCart(
      response.locals.actor as AuthenticatedActor,
      parse(replaceCartSchema, request.body),
    ),
    'Cart saved',
  ),
);

cartRouter.post('/items', async (request, response) =>
  sendSuccess(
    response,
    await addCartItem(
      response.locals.actor as AuthenticatedActor,
      parse(addCartItemSchema, request.body),
    ),
    'Cart item added',
  ),
);

cartRouter.post('/merge', async (request, response) =>
  sendSuccess(
    response,
    await mergeCart(
      response.locals.actor as AuthenticatedActor,
      parse(mergeCartSchema, request.body),
    ),
    'Cart merged',
  ),
);
