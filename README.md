# Local Listing — Business Listing Platform

A React, Express, and PostgreSQL starter for the business-listing project (later named Local Listing). It supports the domain described in the functional requirements: customer and business accounts, virtual shops, product listings, service bookings, reviews, bookmarks, orders, notifications, and chat.

## Stack

- React 19 with Vite
- Express 5 REST API
- PostgreSQL on Neon using `pg`
- Zod request and environment validation
- npm workspaces for one-command local development

## Setup

Requirements: Node.js 20.19+ or 22.12+ and npm.

```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Then open `http://localhost:5173`. The API runs at `http://localhost:5000`, and its database health endpoint is `http://localhost:5000/api/health`.

Create an owner account at `/register`, then sign in to open `/listings`. The listings workspace lets you create a business page and add products to it.

The supplied Neon connection is stored only in the ignored `server/.env`. For another machine, copy `server/.env.example` to `server/.env`, then set `DATABASE_URL` and a strong `JWT_SECRET`.

## Account passwords

Run the database migrations before starting the updated API. Migration 022 adds the recovery and session state table. Existing accounts start at session version zero. Configure the existing Gmail sender as described below. Keep control of each account’s registered mailbox, including the administrator mailbox.

* After one failed sign-in, choose **Forgot password?** under the password field. Check the displayed address and choose **Send code**. To correct the address, return to sign-in. Only the account’s stored sign-in email can receive a code. Business verification emails are separate.
* Enter the latest six-digit code and the new password twice. Codes last ten minutes and allow five attempts. You can request a new code after one minute, up to five sends per hour per account. After a reset, sign in again.
* While signed in, use **Profile → Edit profile → Change password**. Enter the new password twice. Your current session authorizes this action without an email code or old password. This browser stays signed in. Both password flows invalidate previous tokens and outstanding codes.

Run `node --test server/test/password-recovery.test.js` from the project root to exercise recovery against an in-memory PostgreSQL database and simulated Gmail.

## Business photo previews

Run `npm run db:migrate` when updating an existing installation. Migration 014 adds a WebP preview column. The migration command fills missing previews for existing uploads and keeps the original photos. New uploads get a preview when saved. Published shops use versioned image URLs with a one-day browser cache. Private previews travel with the authorized shop response.

## Service history and salary

Run `npm install` and `npm run db:migrate` from the root after pulling updates. Migration 027 adds booking controls, migration 028 expands identification and migration 029 adds advance service bookings. The app calculates wages in BDT, records cash payments and supports free online simulations.

1. **Owner** — Open **Profile → Edit profile** on the business card. Set the service seat limit and click **Save settings**. Enter another registered account’s email, choose a free seat, enter the hourly rate and send the invitation.
2. **Employee** — Accept the invitation in **Services** or through notifications. **Clock in at store** starts the shift and makes the employee available. **Clock out** ends the shift and prevents new bookings. Resolve any current booking or service first. Closing a browser leaves the shift running. Earlier sales shifts remain in the wage history.
3. **Bookings** — Choose **Accept booking** or **Reject booking** in Services or the shop. After acceptance, press **Customer present** to start the timer. Press **Completed** or let the timer expire. The customer timer pauses the store clock, which resumes at completion. Only one business can count a person's time at once.
4. **Profile → Service history** shows assignments, work hours and daily entries. Each assignment starts private. Turning on its public history adds a link at the shop showing completed service dates and durations, plus total experience. Pay, phone numbers, customer identities and precise shift times are excluded. Switch off sharing to disable the link. A downloaded PNG stays with whoever received it.
5. **Share card** uses the device share sheet when available. **Download PNG** saves the same experience summary for upload to social media. Both work without publishing the history.
6. **Owner → Profile → See employee records** shows each worker's hours and balance due this month. Choose a worker, use the month selector to review another month, and expand a date to see individual shifts and rates. While a shift is running the open page updates every 30 seconds. **Refresh** updates the figures immediately. Use **Edit rate** after clock-out to set a rate for future work.

### Booking response times

Set **Time to accept or reject bookings** when creating a business or under **Edit profile → Service availability settings**. Choose 30 seconds, 1 minute (default), or 2 minutes. Changes apply to future requests. The API checks the employee's store clock and the customer's wait time for immediate and scheduled reservations. A scheduled request only attempts to book at its configured time.

An unanswered request expires without a penalty. Rejection releases the seat immediately and limits only that customer for that assignment for 2, 5, 10, 15, 20, 25 and then 30 minutes. Further rejections stay at 30 minutes. Acceptance clears that pair's history. Both decisions use the current `bookingId` so a delayed response cannot affect the next customer.

### Advance service bookings

1. In a virtual shop, choose **Book in advance** beside **Book service**. Pick today or either of the next two dates in Dhaka time. Enter a start time at least 30 minutes ahead. The form shows the expected finish and reserved times. Choose **Request booking**. The calendar check means the request was sent. Select it again to see the pending request in **My Services**.
2. The service person can accept or reject in **My Services → Advance bookings**, even when off shift. One unanswered request per customer and assignment is allowed. It expires after 30 minutes without penalty. Rejection and acceptance follow the same cooldown rules as immediate bookings.
3. Acceptance reserves the service duration across that person's shops. Both people see the appointment under **Reminders** and get in-app alerts on confirmation, 15 minutes before the appointment and at the start. Either person can cancel before service starts. The existing reminder worker runs with the API.
4. At the scheduled time, the provider clocks in at the shop and selects **Customer present** on the appointment. The timer runs to the booked finish time. Starting it releases any earlier walk-in still waiting at that seat and notifies that customer. Running services cannot be interrupted. Unstarted appointments release the seat after 10 minutes or at the scheduled finish, whichever comes first.

### Finding members and rating completed services

- Sign in and open **People** to find active Local Listing members by part of a name, a full email address, a Local Listing ID or a profile link. Matches appear as you type, starting at two characters for names or four for ID prefixes. Select a suggestion with the arrow keys and Enter, or press Escape to dismiss it. Use **Profile → Public profile → Copy profile link** to share your profile. Search results do not list email addresses.
- Choose **People → By business**, start typing a business name, then select a suggested location to narrow the results to that shop. Leave the name unselected to see people across all matching businesses. Filter by **Today**, **Last 7 days**, **This month**, or a custom date range. Either date can be left open. For a single day, set **From** and **To** to the same date. Completed services, store shifts and sales shifts count on each Dhaka calendar day they overlap. Each member appears once with links to matching public histories.
- **Profile → Service history** lets workers decide which businesses appear in searches. When an assignment ends, its history becomes private. Former workers can publish it again with **Public service history for this business**. Accepting a new assignment there starts with a private history.
- As the customer, book a service. Once the worker marks it **Completed** or the service timer ends, choose one to five stars at the shop or in **Services → Services received** and press **Submit**. Each completed booking accepts one score from its customer.
- Shop listings and experience cards show the worker’s average and rating count at that business. Public profiles show the overall average and star distribution across businesses. Ratings remain public when a worker keeps their service history private. Only shared histories appear on the profile.
- **Profile → Service history → Copy profile link** and the QR on the PNG both lead to the public profile. Generate the card from the deployed site for an externally reachable link. A link generated on localhost points to the viewer’s own device.

### How the salary is calculated

The database records a single time period for each activity and saves the rate with it. `server/src/modules/service-people/work-report.js` splits time at midnight in Dhaka. Daily pay is the sum of each period's hourly rate multiplied by its worked seconds divided by 3,600, rounded once to the nearest poisha. Monthly pay is the sum of daily pay. Earlier records use the minutes and rate already saved. For example, 45 minutes at the store plus 15 minutes serving a customer at ৳120 per hour earns ৳120.

### Paying a worker

Open **See employee records** and choose a worker and month. **Current balance due** includes active work and subtracts cash already paid that month. A positive balance opens a separate checkout page through **Pay salary**. The amount stays fixed during confirmation while later work counts toward the next payment. Leaving checkout keeps the balance **Not paid**. If you leave the gateway, you can check the result or retry directly. A new attempt replaces an unfinished one.

For example, three hours at ৳120 per hour earns ৳360. If the owner already paid ৳120 this month, the balance due is ৳240. After paying that balance, another 30 minutes at the same rate adds ৳60 to the next payment.

- **Pay salary → Cash** records money already handed to the worker. Confirm the amount before recording it. Only this option reduces the amount owed.
- **Pay salary → SSLCommerz · Sandbox → Continue to SSLCommerz** opens the test gateway. For example, 30 minutes at ৳120 per hour gives a test amount of ৳60. Choose **Mobile Banking → bKash → Success**. Once the server confirms the result, the SSLCommerz entry shows a green **Paid** badge. Select **View receipt** to see the test receipt. The ৳60 stays due in cash. The next test covers only new earnings. To retry an interrupted verification, select **Check status** on the worker’s monthly record.
- **Test custom amount → Set balance** saves a test balance for the selected worker and month, including months with zero earnings. This step creates no payment or notification. Click **Pay salary**, then choose **Cash → Record test payment** or **SSLCommerz · Sandbox → Continue to SSLCommerz**. Success turns **Not paid** into a green **Paid** badge and clears the test balance. **Use calculated balance** restores the actual balance, including any time worked during the test. Test receipts stay separate in `salary_demos`.
- **Profile → Salary history** shows your own cash payments and successful simulations across businesses, newest first. Filter by business or open a receipt to print it. Only recorded cash counts toward the total. Receipts also appear in **My service history** and the owner's employee records. The worker receives an in-app notification for cash payments and successful simulations. Rates, outstanding balances and failed attempts stay with the owner. Public experience cards never include salary data.

`server/src/modules/service-people/salary.js` recalculates pay from saved shifts, active work and prior payments at both review and confirmation. `salary.routes.js` handles checkout and sandbox callbacks under `/api/payments/salary`. The integration test uses temporary tables, mocks the gateway and rolls back example shifts and payments. Set `$env:SERVICE_HISTORY_TEST_DB='1'` before running `npm.cmd test` to include it.

## Payments

Run `npm run db:migrate` and `npm run dev`. Use `http://localhost:5173` on the same computer as the API. Online checkout uses the SSLCommerz sandbox only. No real money moves.

### Shopping and order history

1. Sign in and open another owner's shop. Select **Add to cart** on one or more products. **Request** still sends a separate request to the owner without placing an order.
2. Open **Cart** to change quantities or remove items. Each account has its own cart in this browser. Each shop has its own checkout, delivery fee and invoice. Other shops' items stay in the cart.
3. Enter a phone number and delivery address at checkout. Two ৳50 items cost ৳100 plus a ৳2 service charge and one ৳60 delivery fee, for a total of ৳162. The service charge applies to the merchandise only.
4. Choose cash or **SSLCommerz · Sandbox**. Choose **Continue to SSLCommerz** and use only test details. On the hosted page, try **Mobile Banking → bKash → Success**. A verified test creates an order, deducts inventory and notifies the shop. Use a test shop and test data. Failed or cancelled payments leave the cart intact.
5. Open **Profile → Order history → Personal orders** to see purchases, shop names, order status and printable invoices. Under **Business orders**, the filter starts at **All businesses**. Select a business to narrow the list. The **Business orders** button on an individual shop opens only that shop’s history.
6. After delivery, only the shop owner can mark an order delivered. For cash orders, confirm only after collecting cash. This marks the payment paid and notifies the customer. A demo stays simulated. Admins can open **Admin transactions** to see all attempts.

### SSLCommerz sandbox setup

- **Local development** uses the [official sample store](https://sandbox.sslcommerz.com/docs) when both store credentials are blank. Use `NODE_ENV=development` and `CLIENT_URL=http://localhost:5173`. Leave `SERVER_PUBLIC_URL` empty for a local browser return. The server sends synthetic names, addresses, contact details and product descriptions to this shared store. The amount, quantity, transaction reference and callback URLs reach SSLCommerz. Use only test data and amounts between ৳10 and ৳500,000.
- **Interrupted checkout** can be checked from **Order history → Personal orders → Check payment → Check status**, or the worker’s monthly salary panel. On localhost the browser carries the result back. If it closes, the server can use [transaction lookup](https://sandbox.sslcommerz.com/doc/v4/order-query.html) followed by validation. A pending or risky result cannot confirm an order or issue a salary receipt.
- **Your own sandbox store** takes precedence when you set both `SSLCOMMERZ_STORE_ID` and `SSLCOMMERZ_STORE_PASSWORD` in the ignored `server/.env`. [Create a test store](https://developer.sslcommerz.com/registration/) if needed. This mode sends the entered contact details to the sandbox. For server notifications (IPN), set `SERVER_PUBLIC_URL` to a public HTTPS origin reaching Express without an `/api` suffix. The API supplies `/api/payments/ipn` for orders and `/api/payments/salary/ipn` for salaries. Production requires private sandbox credentials and a public HTTPS API.
- **Offline simulator** is available in development by setting `SSLCOMMERZ_USE_TESTBOX=false` with both store credentials empty. To disable all online methods set `SSLCOMMERZ_IS_SANDBOX=false`. Restart the API after editing `server/.env`.

### Code walkthrough

- **Change the fees** in `server/src/modules/payments/constants.js` using `SERVICE_CHARGE_RATE` and `DELIVERY_FEE`. Both preview and checkout call `calculateTotals`. Invoices use the stored amounts, so earlier totals stay intact.
- **Follow an order** in `payments.service.js`. The API reads product prices from PostgreSQL, verifies all items belong to one shop and records a transaction. A new checkout after a failure creates a fresh order and attempt. No stock is deducted for failed, cancelled or unverified gateway payments.
- **Check a payment** in `sslcommerz.js`. The success callback and server notification (IPN) both use the [order validation API](https://sandbox.sslcommerz.com/doc/v4/order-validation.html). Only a matching validation can change the transaction to paid. A conditional database update ensures stock and notifications are processed once. If another sale used the last unit during online payment, the paid order stays pending for the shop to resolve and both parties are alerted.
- **Change the screens** in `client/src/features/payments`. Checkout and the printable invoice share `PaymentSummary.jsx`.

To test order and salary payments without a gateway account, run the following in PowerShell from the project root. The integration test uses temporary PostgreSQL tables, rolls back all test rows and simulates gateway responses.

```powershell
$env:PAYMENT_TEST_DB = '1'
$env:SERVICE_HISTORY_TEST_DB = '1'
npm.cmd test
Remove-Item Env:PAYMENT_TEST_DB, Env:SERVICE_HISTORY_TEST_DB
```

## Business verification

Run `npm.cmd run db:migrate` before starting the API. Migration 013 clears legacy verification badges once and preserves published and suspended shops. New shops start as private drafts. The owner can return to **Profile → Verify Business** to finish a draft or correct a rejected submission.

### Connect the Gmail sender

The API uses one authorized Gmail mailbox for outgoing codes. Business owners enter their own Gmail address on the site. They never enter a Google password or grant mailbox access to Local Listing.

1. Enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) for your Google Cloud project. Configure OAuth consent for the sender account and add it as a test user if the app is in testing.
2. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), create a **Desktop app** OAuth client. Download its JSON file outside the repository.
3. Run the following command from the project root in PowerShell. Replace the example path with the downloaded file.

   ```powershell
   node server/scripts/authorize-gmail.js "C:\path\to\client_secret.json"
   ```

4. Open the local link printed in the terminal on the same computer within 15 minutes. Sign in as the sending mailbox and grant [Gmail send access](https://developers.google.com/workspace/gmail/api/auth/scopes). The helper saves `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` and `GMAIL_REFRESH_TOKEN` in the ignored `server/.env` file. Keep those credentials private. Restart the API after authorization.
5. Use **Profile → Create Business → Verify Business**. Enter a Gmail address, request a code and confirm it. The server never returns codes to the browser.

If Google rejects the grant, run `node server/scripts/authorize-gmail.js` from the project root without a file argument to reuse the saved desktop client. Authorize the sender and restart the API. Google documents a [seven-day refresh token lifetime for external apps in Testing with Gmail permissions](https://developers.google.com/identity/protocols/oauth2#expiration). Check the project's publishing status if this recurs weekly.

The code expires in ten minutes, allows five attempts and can be resent after one minute. Email confirmation is valid for one hour to submit the application. Use localhost or HTTPS for the camera and live location. Under **Identification**, choose any combination of NID card, TIN certificate, passport and trade license. Capture or upload one photo per selected type, at least one in total. Include one to three shop photos and current coordinates. Each image must be JPEG, PNG or WebP up to 8 MB. Only the main admin can read the submitted photos and coordinates through the review API.

The admin advances through each document with the arrows. **Request more documents** sends a note and keeps the application private. The owner follows the notification and adds the requested photos. This preserves the original email proof, shop photos, location and any unchanged documents. The new submission ID prevents approval from an outdated review window.

The main admin opens **Verification** to review the queue. Approval publishes the shop. Rejection keeps it private and sends the required explanation to the owner's notifications. On public shop pages the admin can also verify a legacy shop, inspect its latest submission or revoke its badge. Revocation leaves the shop listed. Suspension is a separate moderation action.

Run the integration test from the project root with a migrated database. It uses temporary tables, rolls back its changes and simulates both Google endpoints without sending email.

```powershell
$env:VERIFICATION_TEST_DB = '1'
npm.cmd test
```

## Storing item photos

From the repository root, run `npm ci` and then `npm run db:migrate` with
`DATABASE_URL` in `server/.env` pointing to your PostgreSQL database. The
database role must be able to create tables. Migration
`006_product_photos.sql` creates `product_photos`. Each row holds the original
image bytes in `image_data` (PostgreSQL `BYTEA`), its MIME type, and a position
from 1 to 3. The product ID links each photo to its item and shop. Deleting
the item also removes its photos.

Owners can use **My Listings → List an item → Add a photo**, or **Edit item**
to add photos later. To remove a saved photo, select **Remove** under its thumbnail
and save the item. Cancel discards the selection. Select JPEG, PNG or WebP files up to 8 MiB and 64
megapixels each. **Inspect item** expands one gallery at a time in every shop and storefront. Visitors can browse and download the original photos. Clicking a photo opens the enlarged viewer with hover zoom on desktop.

Owners can select **Use as thumbnail** when listing or editing an item.
Migration `008_listing_thumbnails.sql` enables this selection. If no photo
is selected, the first available photo appears on the item card. A business
can upload a separate **Directory thumbnail** in its profile. The directory
uses the business photo by default.

## Folder structure

```text
.
├── client/
│   ├── src/
│   │   ├── api/             # Fetch client and API helpers
│   │   ├── components/      # Shared UI components
│   │   ├── context/         # React providers
│   │   ├── features/        # Pages/components grouped by feature
│   │   ├── hooks/           # Shared React hooks
│   │   └── styles/          # Global styles and design tokens
│   └── vite.config.js
├── server/
│   ├── scripts/             # Database migration and seed runners
│   └── src/
│       ├── config/          # Environment and database setup
│       ├── middleware/      # Validation and error handling
│       ├── modules/         # Feature-based route/controller/repository code
│       ├── routes/          # Top-level API router
│       ├── app.js           # Express configuration
│       └── server.js        # Database check and HTTP startup
└── database/
    ├── migrations/          # Versioned PostgreSQL schema
    └── seeds/               # Repeatable development data
```

## API routes included

- `GET /api/health` — confirms the API and database connection
- `POST /api/auth/register` and `POST /api/auth/login` ? create an owner account or sign in
- `GET /api/businesses/mine`, `POST /api/businesses`, and `POST /api/businesses/:id/products` ? manage your listings
- `GET /api/businesses?search=Dhaka&limit=20&offset=0` — starter searchable business list

Some empty module directories mark future implementation areas for the remaining marketplace features.

## Security note

Never commit `server/.env`. Owner accounts created through the registration form store passwords with `bcryptjs` hashing.

