const { Router } = require('express');

function createNotificationsRouter(controller) {
  const router = Router();
  router.post('/', controller.create);
  router.post('/:id/process', controller.process);
  router.get('/', controller.list);
  return router;
}

module.exports = { createNotificationsRouter };
