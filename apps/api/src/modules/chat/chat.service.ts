import { AppError } from '../../common/errors/app-error.js';
import { pageResult, pagination, type ListQuery } from '../../common/http/query.js';
import { publicObjectUrl } from '../../common/storage/s3.js';
import { prisma } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  assertPermission,
  hasPermission,
  requireActiveEmployee,
  type AuthenticatedActor,
} from '../auth/authorization.js';
import { lockActiveBranch } from '../branches/branch.service.js';

export type ChatTarget = { branchId: string } | { orderCode: string };
interface TextMessageInput {
  text: string;
  clientMessageId: string;
}
type MessageInput = TextMessageInput | { catalogModelId: string; clientMessageId: string };

const branchSelect = {
  id: true,
  name: true,
  address: true,
  status: true,
} satisfies Prisma.BranchSelect;
const messageSelect = {
  id: true,
  senderRole: true,
  sequence: true,
  text: true,
  createdAt: true,
  catalogModelId: true,
  order: { select: { orderCode: true } },
} satisfies Prisma.ChatMessageSelect;

const shareableModel = {
  status: 'ACTIVE',
  category: { status: 'ACTIVE' },
  variants: { some: { status: 'ACTIVE' } },
} satisfies Prisma.CostumeModelWhereInput;

const coverPhoto = {
  take: 1,
  orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  select: { objectKey: true },
} satisfies Prisma.CostumeMediaFindManyArgs;

const chatModelSelect = {
  id: true,
  name: true,
  media: coverPhoto,
  variants: {
    where: { status: 'ACTIVE', media: { some: {} } },
    orderBy: { variantCode: 'asc' },
    take: 1,
    select: { media: coverPhoto },
  },
} satisfies Prisma.CostumeModelSelect;

type ChatModel = Prisma.CostumeModelGetPayload<{ select: typeof chatModelSelect }>;

function messageView(
  { catalogModelId, ...message }: Prisma.ChatMessageGetPayload<{ select: typeof messageSelect }>,
  model?: ChatModel,
) {
  const cover = model?.media[0] ?? model?.variants[0]?.media[0];
  return {
    ...message,
    catalogItem: catalogModelId
      ? {
          id: catalogModelId,
          name: model?.name ?? message.text,
          imageUrl: cover ? (publicObjectUrl(cover.objectKey) ?? null) : null,
          published: Boolean(model),
        }
      : null,
  };
}

function conversationSelect(userId: string) {
  return {
    id: true,
    customerUserId: true,
    branch: { select: branchSelect },
    customer: { select: { displayName: true } },
    lastMessageAt: true,
    lastSequence: true,
    lastStaffSequence: true,
    lastCustomerSequence: true,
    awaitingReply: true,
    readReceipts: { where: { userId }, select: { lastReadSequence: true }, take: 1 },
  } satisfies Prisma.ChatConversationSelect;
}

type Conversation = Prisma.ChatConversationGetPayload<{
  select: ReturnType<typeof conversationSelect>;
}>;

function isCustomer(actor: AuthenticatedActor) {
  return actor.roleAssignments.some(
    ({ role, branchId }) => role.isActive && role.actorGroup === 'CUSTOMER' && branchId === null,
  );
}

function conversationView(actor: AuthenticatedActor, conversation: Conversation) {
  const customerView = conversation.customerUserId === actor.id && isCustomer(actor);
  const otherSideSequence = customerView
    ? conversation.lastStaffSequence
    : conversation.lastCustomerSequence;
  return {
    id: conversation.id,
    branch: conversation.branch,
    customerName: conversation.customer.displayName,
    lastMessageAt: conversation.lastMessageAt,
    awaitingReply: conversation.awaitingReply,
    unread: otherSideSequence > (conversation.readReceipts[0]?.lastReadSequence ?? 0),
    canSend:
      conversation.branch.status === 'ACTIVE' &&
      (customerView ||
        hasPermission(actor, {
          module: 'crm',
          action: 'manage',
          branchId: conversation.branch.id,
        })),
  };
}

function conversationNotFound() {
  return new AppError(404, 'CHAT_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
}

async function accessibleConversation(
  db: Prisma.TransactionClient,
  actor: AuthenticatedActor,
  id: string,
) {
  const conversation = await db.chatConversation.findUnique({
    where: { id },
    select: conversationSelect(actor.id),
  });
  if (!conversation) throw conversationNotFound();
  if (conversation.customerUserId === actor.id && isCustomer(actor)) return conversation;
  if (!actor.employee) throw conversationNotFound();
  requireActiveEmployee(actor);
  assertPermission(actor, { module: 'crm', action: 'read', branchId: conversation.branch.id });
  return conversation;
}

async function customerContext(
  db: Prisma.TransactionClient,
  actor: AuthenticatedActor,
  target: ChatTarget,
) {
  if (!isCustomer(actor))
    throw new AppError(403, 'CUSTOMER_ACCESS_REQUIRED', 'Cần đăng nhập bằng tài khoản khách hàng.');

  if ('orderCode' in target) {
    const order = await db.rentalOrder.findFirst({
      where: { orderCode: target.orderCode, customerUserId: actor.id },
      select: { id: true, orderCode: true, pickupBranch: { select: branchSelect } },
    });
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn thuê.');
    return {
      orderId: order.id,
      orderCode: order.orderCode,
      branch: order.pickupBranch,
    };
  }

  const branch = await db.branch.findUnique({
    where: { id: target.branchId },
    select: branchSelect,
  });
  if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Không tìm thấy chi nhánh.');
  return {
    orderId: null,
    orderCode: null,
    branch,
  };
}

export async function getContext(actor: AuthenticatedActor, target: ChatTarget) {
  const context = await customerContext(prisma, actor, target);
  const conversation = await prisma.chatConversation.findUnique({
    where: { customerUserId_branchId: { customerUserId: actor.id, branchId: context.branch.id } },
    select: conversationSelect(actor.id),
  });
  return {
    branch: context.branch,
    orderCode: context.orderCode,
    conversation: conversation ? conversationView(actor, conversation) : null,
  };
}

export async function countUnread(actor: AuthenticatedActor) {
  if (!isCustomer(actor)) return { unread: 0, branches: [] };
  const conversations = await prisma.chatConversation.findMany({
    where: { customerUserId: actor.id },
    select: {
      branch: { select: branchSelect },
      lastStaffSequence: true,
      readReceipts: { where: { userId: actor.id }, select: { lastReadSequence: true } },
    },
  });
  const branches = conversations.map(({ branch, lastStaffSequence, readReceipts }) => ({
    ...branch,
    unread: lastStaffSequence > (readReceipts[0]?.lastReadSequence ?? 0),
  }));
  return { unread: branches.filter(({ unread }) => unread).length, branches };
}

export async function listConversations(
  actor: AuthenticatedActor,
  query: ListQuery & { branchId?: string; waiting?: 'true' },
) {
  const where: Prisma.ChatConversationWhereInput = { branchId: query.branchId };
  if (query.branchId) {
    requireActiveEmployee(actor);
    assertPermission(actor, { module: 'crm', action: 'read', branchId: query.branchId });
    if (query.waiting) where.awaitingReply = true;
  } else if (isCustomer(actor)) {
    where.customerUserId = actor.id;
  } else {
    requireActiveEmployee(actor);
    throw new AppError(400, 'VALIDATION_ERROR', 'Chọn chi nhánh để xem tin nhắn.');
  }
  const [conversations, total] = await prisma.$transaction([
    prisma.chatConversation.findMany({
      where,
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      select: conversationSelect(actor.id),
      ...pagination(query),
    }),
    prisma.chatConversation.count({ where }),
  ]);
  return pageResult(
    conversations.map((conversation) => conversationView(actor, conversation)),
    total,
    query,
  );
}

const messagePageSize = 30;

export async function listMessages(
  actor: AuthenticatedActor,
  id: string,
  query: { before?: number; after?: number },
) {
  const conversation = await accessibleConversation(prisma, actor, id);
  const forward = query.after !== undefined;
  const messages = await prisma.chatMessage.findMany({
    where: {
      conversationId: id,
      sequence: { gt: query.after, lt: query.before, lte: conversation.lastSequence },
    },
    select: messageSelect,
    orderBy: { sequence: forward ? 'asc' : 'desc' },
    take: messagePageSize + 1,
  });
  const hasMore = messages.length > messagePageSize;
  if (hasMore) messages.pop();
  const modelIds = [
    ...new Set(messages.flatMap(({ catalogModelId }) => (catalogModelId ? [catalogModelId] : []))),
  ];
  const models = modelIds.length
    ? await prisma.costumeModel.findMany({
        where: { ...shareableModel, id: { in: modelIds } },
        select: chatModelSelect,
      })
    : [];
  const modelsById = new Map(models.map((model) => [model.id, model]));
  return {
    conversation: conversationView(actor, conversation),
    messages: (forward ? messages : messages.reverse()).map((message) =>
      messageView(message, modelsById.get(message.catalogModelId ?? '')),
    ),
    hasMore,
  };
}

async function storeMessage(
  tx: Prisma.TransactionClient,
  actor: AuthenticatedActor,
  conversationId: string,
  senderRole: 'CUSTOMER' | 'STAFF',
  input: MessageInput,
  orderId?: string | null,
) {
  const catalogModelId = 'catalogModelId' in input ? input.catalogModelId : null;
  if (catalogModelId && senderRole !== 'STAFF')
    throw new AppError(403, 'CHAT_CATALOG_FORBIDDEN', 'Chỉ nhân viên mới có thể gửi thẻ mẫu.');
  const duplicate = await tx.chatMessage.findUnique({
    where: {
      conversationId_senderUserId_clientMessageId: {
        conversationId,
        senderUserId: actor.id,
        clientMessageId: input.clientMessageId,
      },
    },
    select: messageSelect,
  });
  const model = catalogModelId
    ? await tx.costumeModel.findFirst({
        where: { ...shareableModel, id: catalogModelId },
        select: chatModelSelect,
      })
    : null;
  if (duplicate) {
    if (
      duplicate.catalogModelId !== catalogModelId ||
      ('text' in input && input.text !== duplicate.text)
    )
      throw new AppError(409, 'CHAT_MESSAGE_CONFLICT', 'Mã tin nhắn đã được sử dụng.');
    return { conversationId, message: messageView(duplicate, model ?? undefined) };
  }
  const text = 'text' in input ? input.text : model?.name;
  if (text === undefined)
    throw new AppError(
      404,
      'CHAT_CATALOG_NOT_AVAILABLE',
      'Mẫu này không còn hiển thị trong bộ sưu tập.',
    );

  // The branch lock serializes sends and prevents branch deactivation during the write.
  const counter = await tx.chatConversation.update({
    where: { id: conversationId },
    data: { lastSequence: { increment: 1 } },
    select: { lastSequence: true },
  });
  const message = await tx.chatMessage.create({
    data: {
      conversationId,
      senderUserId: actor.id,
      senderRole,
      orderId,
      catalogModelId,
      sequence: counter.lastSequence,
      createdAt: new Date(),
      text,
      clientMessageId: input.clientMessageId,
    },
    select: messageSelect,
  });
  const fromCustomer = senderRole === 'CUSTOMER';
  await tx.chatConversation.update({
    where: { id: conversationId },
    data: {
      lastMessageAt: message.createdAt,
      lastCustomerSequence: fromCustomer ? message.sequence : undefined,
      lastStaffSequence: fromCustomer ? undefined : message.sequence,
      awaitingReply: fromCustomer,
    },
  });
  return { conversationId, message: messageView(message, model ?? undefined) };
}

export async function startConversation(
  actor: AuthenticatedActor,
  target: ChatTarget,
  input: TextMessageInput,
) {
  return prisma.$transaction(async (tx) => {
    const context = await customerContext(tx, actor, target);
    await lockActiveBranch(tx, context.branch.id);
    const conversation = await tx.chatConversation.upsert({
      where: { customerUserId_branchId: { customerUserId: actor.id, branchId: context.branch.id } },
      create: {
        branchId: context.branch.id,
        customerUserId: actor.id,
      },
      update: {},
      select: { id: true },
    });
    return storeMessage(tx, actor, conversation.id, 'CUSTOMER', input, context.orderId);
  });
}

export async function sendMessage(actor: AuthenticatedActor, id: string, input: MessageInput) {
  return prisma.$transaction(async (tx) => {
    const conversation = await accessibleConversation(tx, actor, id);
    const fromCustomer = conversation.customerUserId === actor.id && isCustomer(actor);
    if (!fromCustomer)
      assertPermission(actor, {
        module: 'crm',
        action: 'manage',
        branchId: conversation.branch.id,
      });
    await lockActiveBranch(tx, conversation.branch.id);
    return storeMessage(tx, actor, id, fromCustomer ? 'CUSTOMER' : 'STAFF', input);
  });
}

export async function markRead(actor: AuthenticatedActor, id: string, through: number) {
  const conversation = await accessibleConversation(prisma, actor, id);
  const sequence = Math.min(through, conversation.lastSequence);
  await prisma.$executeRaw`
    INSERT INTO chat_read_receipts (conversation_id, user_id, last_read_sequence)
    VALUES (${id}::uuid, ${actor.id}::uuid, ${sequence})
    ON CONFLICT (conversation_id, user_id) DO UPDATE
    SET last_read_sequence = greatest(chat_read_receipts.last_read_sequence, EXCLUDED.last_read_sequence)
  `;
  return { lastReadSequence: sequence };
}
