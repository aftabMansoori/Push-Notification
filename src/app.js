const express = require('express');
const { createNotificationsController, handleError } = require('./controllers/notifications.controller');
const { createStore } = require('./db/in-memory');
const { sendNotification: mockSend } = require('./providers/mock-notification.provider');
const { createNotificationsRouter } = require('./routes/notifications.routes');
const { createNotificationService } = require('./services/notifications.service');

function createApp({ store = createStore(), sendNotification = mockSend } = {}) {
  const app = express();
  const service = createNotificationService(store, sendNotification);
  const controller = createNotificationsController(service);

  app.use(express.json());
  app.use('/notifications', createNotificationsRouter(controller));
  app.use(handleError);
  return app;
}

module.exports = { createApp };
