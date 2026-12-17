const { NotificationError } = require('../services/notifications.service');

const errorStatuses = { INVALID_INPUT: 400, NOT_FOUND: 404, CONFLICT: 409 };

function createNotificationsController(service) {
  return {
    create(req, res) {
      res.status(201).json(service.create(req.body));
    },
    async process(req, res) {
      res.json(await service.process(req.params.id));
    },
    list(req, res) {
      res.json(service.list(req.query));
    },
  };
}

function handleError(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof NotificationError) {
    return res.status(errorStatuses[error.code]).json({ error: error.message });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  if (error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ error: error.message });
  }
  return res.status(500).json({ error: 'Internal server error' });
}

module.exports = { createNotificationsController, handleError };
