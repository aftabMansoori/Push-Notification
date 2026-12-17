const { randomUUID } = require('node:crypto');

const events = new Set(['ORDER_PLACED', 'ORDER_SHIPPED', 'ORDER_DELIVERED']);
const channels = new Set(['EMAIL', 'SMS', 'WHATSAPP']);
const statuses = new Set(['PENDING', 'PROCESSING', 'SENT', 'FAILED']);

class NotificationError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function isNonemptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function parsePositiveInteger(value, name) {
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const number = Number(value);
    if (Number.isSafeInteger(number) && number > 0) return number;
  }
  throw new NotificationError('INVALID_INPUT', `${name} must be a positive integer`);
}

function createNotificationService({ users, orders, notifications }, sendNotification) {
  function create(input) {
    const { userId, orderId, event, channel, recipient, message } = input ?? {};
    if (!Number.isInteger(userId) || !isNonemptyString(orderId) || !events.has(event) ||
        !channels.has(channel) || !isNonemptyString(recipient) || !isNonemptyString(message)) {
      throw new NotificationError('INVALID_INPUT', 'Invalid notification fields');
    }

    const user = users.find((entry) => entry.id === userId);
    if (!user) throw new NotificationError('NOT_FOUND', 'User not found');
    const order = orders.find((entry) => entry.id === orderId);
    if (!order) throw new NotificationError('NOT_FOUND', 'Order not found');
    if (order.userId !== user.id) {
      throw new NotificationError('INVALID_INPUT', 'Order does not belong to the user');
    }

    const storedRecipient = channel === 'EMAIL' ? user.email : user.phone;
    const suppliedRecipient = recipient.trim();
    const matches = channel === 'EMAIL'
      ? suppliedRecipient.toLowerCase() === storedRecipient.toLowerCase()
      : suppliedRecipient === storedRecipient;
    if (!matches) {
      throw new NotificationError('INVALID_INPUT', 'Recipient does not match the user contact');
    }

    const notification = {
      id: randomUUID(), userId, orderId, event, channel,
      recipient: storedRecipient, message, status: 'PENDING',
    };
    notifications.push(notification);
    return notification;
  }

  async function process(id) {
    const notification = notifications.find((entry) => entry.id === id);
    if (!notification) throw new NotificationError('NOT_FOUND', 'Notification not found');
    if (notification.status !== 'PENDING') {
      throw new NotificationError('CONFLICT', 'Notification can only be processed while pending');
    }

    notification.status = 'PROCESSING';
    try {
      await sendNotification({ ...notification });
      notification.status = 'SENT';
    } catch (error) {
      notification.status = 'FAILED';
      notification.failureReason = error?.message || 'Mock delivery failed';
    }
    return notification;
  }

  function list({ userId, channel, status, page = '1', limit = '20' }) {
    const pageNumber = parsePositiveInteger(page, 'page');
    const pageSize = parsePositiveInteger(limit, 'limit');
    if (pageSize > 100) throw new NotificationError('INVALID_INPUT', 'limit cannot exceed 100');
    if (channel !== undefined && !channels.has(channel)) {
      throw new NotificationError('INVALID_INPUT', 'Invalid channel filter');
    }
    if (status !== undefined && !statuses.has(status)) {
      throw new NotificationError('INVALID_INPUT', 'Invalid status filter');
    }
    const filteredUserId = userId === undefined ? undefined : parsePositiveInteger(userId, 'userId');
    const matches = notifications.filter((notification) => (
      (filteredUserId === undefined || notification.userId === filteredUserId) &&
      (channel === undefined || notification.channel === channel) &&
      (status === undefined || notification.status === status)
    ));
    const offset = (pageNumber - 1) * pageSize;
    return {
      items: matches.reverse().slice(offset, offset + pageSize),
      page: pageNumber,
      limit: pageSize,
      total: matches.length,
    };
  }

  return { create, process, list };
}

module.exports = { createNotificationService, NotificationError };
