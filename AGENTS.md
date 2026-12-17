# Notification service development guide

This project is a backend-only Node.js and Express service for order notifications. The user approved the API contract below. Use the supplied arrays and a mock delivery provider.

## Project layout

```text
src/
  app.js                              Express app, middleware, and route registration
  server.js                           HTTP listener
  routes/notifications.routes.js      URLs and HTTP methods for the three endpoints
  controllers/notifications.controller.js
                                      Request parsing, HTTP responses, and error mapping
  services/notifications.service.js   Create, process, filter, and paginate notifications
  providers/mock-notification.provider.js
                                      Simulated delivery for EMAIL, SMS, and WHATSAPP
  db/in-memory.js                     Users, orders, and notifications arrays
test/
  notifications.test.js              API tests with controlled delivery outcomes
```

Keep HTTP concerns in the routes and controllers. Keep validation, status transitions, and filtering rules in the service. The `db` folder contains the supplied users and orders and an initially empty notifications array. Keep request handling independent of the HTTP listener so tests can start the app with isolated storage and a mock provider.

## Required behavior

- Create a notification with a unique ID and `PENDING` status after validating the user, order, supported event, supported channel, recipient, and message. Store and return the record.
- Process a notification by ID. Set it to `PROCESSING` before invoking the mock provider. Set it to `SENT` on success or `FAILED` with a failure reason on delivery failure.
- List notifications with user ID, channel, and status filters. Apply pagination and return the total number of matching records before pagination.
- Support `ORDER_PLACED`, `ORDER_SHIPPED`, and `ORDER_DELIVERED` events and `EMAIL`, `SMS`, and `WHATSAPP` channels.

## API contract

| Method and path | Purpose |
| --- | --- |
| `POST /notifications` | Create a notification and return it with HTTP `201`. |
| `POST /notifications/:id/process` | Run one delivery attempt and return the updated `SENT` or `FAILED` record with HTTP `200`. |
| `GET /notifications` | List notifications with optional `userId`, `channel`, `status`, `page`, and `limit` query parameters. |

- Create requires an integer `userId`, a nonempty `orderId`, exact uppercase event and channel values, a recipient, and a string message with non-whitespace content. Each valid request creates a new record.
- The order must belong to the user. Trim surrounding whitespace from the supplied recipient. Compare emails case-insensitively and compare phone numbers exactly after trimming. Store the contact as supplied by the user record.
- Process only `PENDING` notifications. Claim the notification as `PROCESSING` before calling the provider. A concurrent or subsequent attempt returns HTTP `409`. Include `failureReason` on failed records.
- Combine list filters with AND. Sort by creation order with newest first. Defaults are `page=1` and `limit=20`, with a maximum limit of `100`. Return `{ items, page, limit, total }`. Valid queries beyond the available records return an empty `items` array and the matching `total`.
- Use `{ error }` for request errors. Return HTTP `400` for malformed input, invalid query parameters, an order owned by another user, or a recipient mismatch. Return HTTP `404` for a missing user, order, or notification referenced by processing.

## API flow

```mermaid
flowchart TD
    C["POST /notifications"] --> CV{"Valid request body?"}
    CV -- No --> C400["400 { error }"]
    CV -- Yes --> CE{"User and order exist?"}
    CE -- No --> C404["404 { error }"]
    CE -- Yes --> CM{"Order belongs to user and recipient matches?"}
    CM -- No --> C400
    CM -- Yes --> CP["Store notification with unique ID and PENDING status"]
    CP --> C201["201 with the notification"]

    P["POST /notifications/:id/process"] --> PE{"Notification exists?"}
    PE -- No --> P404["404 { error }"]
    PE -- Yes --> PP{"Status is PENDING?"}
    PP -- No --> P409["409 { error }"]
    PP -- Yes --> PC["Set status to PROCESSING"]
    PC --> PM{"Mock delivery succeeds?"}
    PM -- Yes --> PS["Store SENT"]
    PM -- No --> PF["Store FAILED and failureReason"]
    PS --> P200["200 with the updated notification"]
    PF --> P200

    G["GET /notifications"] --> GV{"Valid query parameters?"}
    GV -- No --> G400["400 { error }"]
    GV -- Yes --> GF["Apply filters and count matches"]
    GF --> GP["Sort newest first and select page"]
    GP --> G200["200 { items, page, limit, total }"]
```

## Verification

Exercise all three endpoints. Cover invalid create input, a missing notification during processing, and filtering with more matches than fit on one page. The running mock succeeds by default. In tests, inject a controllable provider to verify both `PENDING → PROCESSING → SENT` and `PENDING → PROCESSING → FAILED`. Fetch the record afterward to verify the stored outcome, including the failure reason. Reset in-memory state between tests.

Hold the mock delivery open in a test to verify that the record is `PROCESSING` and a concurrent process request returns `409`. Verify that another process request after completion also returns `409` and that the provider was called once.
