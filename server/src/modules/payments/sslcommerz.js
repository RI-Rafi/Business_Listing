import { env } from '../../config/env.js';

// SSLCommerz v4, sandbox only. https://sandbox.sslcommerz.com/docs
const sandbox = 'https://sandbox.sslcommerz.com';
// Public sample account from the v4 request example. Never use it outside local development.
const testbox = { store_id: 'testbox', store_passwd: 'qwerty' };
const loopback = url => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

function configuration() {
  if (env.SSLCOMMERZ_IS_SANDBOX !== 'true') return null;
  const client = new URL(env.CLIENT_URL);
  const local = env.NODE_ENV === 'development' && loopback(client);
  let credentials = { store_id: env.SSLCOMMERZ_STORE_ID, store_passwd: env.SSLCOMMERZ_STORE_PASSWORD };
  if (!credentials.store_id && !credentials.store_passwd && local && env.SSLCOMMERZ_USE_TESTBOX === 'true') {
    credentials = testbox;
  }
  if (!credentials.store_id || !credentials.store_passwd) return null;
  const shared = credentials.store_id.toLowerCase() === testbox.store_id;
  if (shared && !local) return null;
  // The gateway needs a public server URL for IPN. Local testing uses a browser return or the Check status button.
  const origin = env.SERVER_PUBLIC_URL || (local && `http://${client.hostname}:${env.PORT}`);
  if (!origin || !URL.canParse(origin)) return null;
  const url = new URL(origin);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
  if (loopback(url) && !local) return null;
  if (url.protocol !== 'https:' && !(loopback(url) && url.protocol === 'http:')) return null;
  return { credentials, shared, callbacks: url.origin + '/api/payments', ipn: !loopback(url) };
}

export function usesTestbox() {
  return configuration()?.shared ?? false;
}

// A local demo never creates a gateway session or a verified payment.
export function onlineMode() {
  if (configuration()) return 'sslcommerz';
  if (env.NODE_ENV === 'development' && env.SSLCOMMERZ_IS_SANDBOX === 'true' &&
      env.SSLCOMMERZ_USE_TESTBOX === 'false' && !env.SSLCOMMERZ_STORE_ID && !env.SSLCOMMERZ_STORE_PASSWORD) return 'demo';
  return null;
}

export function onlineUnavailable(total) {
  const mode = onlineMode();
  if (!mode) return 'Online payments are unavailable until sandbox setup is complete.';
  if (mode === 'sslcommerz' && (Number(total) < 10 || Number(total) > 500000)) {
    return 'Online payments require a total between ৳10 and ৳500,000.';
  }
  return '';
}

async function request(url, options) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('SSLCommerz is unavailable.');
  return response.json();
}

async function openGateway(payment, path, details) {
  const { credentials, callbacks, ipn } = configuration();
  // Orders return to /api/payments and wages to /api/payments/salary. Both share one sandbox session API.
  const callbackUrl = callbacks + path;
  const body = new URLSearchParams({
    ...credentials,
    tran_id: payment.gateway_tran_id, total_amount: payment.total, currency: payment.currency,
    success_url: callbackUrl + '/success', fail_url: callbackUrl + '/fail',
    cancel_url: callbackUrl + '/cancel',
    ...(ipn && { ipn_url: callbackUrl + '/ipn' }),
    ...details,
  });
  // Starting a session only produces a checkout URL. The payment stays pending until the server checks the result.
  const result = await request(sandbox + '/gwprocess/v4/api.php', { method: 'POST', body });
  const target = URL.canParse(result.GatewayPageURL) ? new URL(result.GatewayPageURL) : null;
  if (result.status !== 'SUCCESS' || target?.origin !== sandbox || target.username || target.password) {
    throw new Error('Could not start SSLCommerz checkout.');
  }
  return target.href;
}

// Never send customer, employee, shop or product details to the shared sample store.
const sample = { name: 'Sandbox Customer', email: 'sandbox@example.com', phone: '01700000000',
  address: 'Sandbox Road', city: 'Dhaka', postcode: '1200' };

export function startPayment(payment, cart, delivery) {
  const shared = usesTestbox();
  const name = shared ? sample.name : payment.customer_name.slice(0, 50);
  const { address, city, postcode, phone } = shared ? sample : delivery;
  const quantity = cart.items.reduce((sum, item) => sum + item.quantity, 0);
  return openGateway(payment, '', {
    cus_name: name, cus_email: shared ? sample.email : cart.email, cus_phone: phone,
    cus_add1: address.slice(0, 50), cus_add2: address.slice(50), cus_city: city,
    cus_postcode: postcode, cus_country: 'Bangladesh',
    shipping_method: 'Courier', num_of_item: quantity, emi_option: 0,
    ship_name: name, ship_add1: address.slice(0, 50), ship_add2: address.slice(50),
    ship_city: city, ship_postcode: postcode, ship_country: 'Bangladesh',
    product_name: shared ? 'Test order' : cart.items.map(item => item.product_name).join(', ').slice(0, 255),
    product_category: shared ? 'Shopping' : cart.category.slice(0, 50),
    product_profile: 'physical-goods',
  });
}

// A sandbox checkout tests the owner's payment. It cannot disburse wages.
export function startSalaryPayment(payment, owner, billing) {
  const shared = usesTestbox();
  if (shared) billing = sample;
  return openGateway(payment, '/salary', {
    cus_name: shared ? sample.name : owner.full_name.slice(0, 50),
    cus_email: shared ? sample.email : owner.email, cus_phone: billing.phone,
    cus_add1: billing.address.slice(0, 50), cus_add2: billing.address.slice(50),
    cus_city: billing.city, cus_postcode: billing.postcode, cus_country: 'Bangladesh',
    shipping_method: 'NO', num_of_item: 1, emi_option: 0,
    product_name: 'Test service',
    product_category: 'Services', product_profile: 'non-physical-goods',
  });
}

// Compare the validation API response to our saved transaction. A visit to /success alone cannot approve it.
export function matchesPayment(result, payment, valId) {
  return ['VALID', 'VALIDATED'].includes(result.status)
    && result.val_id === valId
    && result.tran_id === payment.gateway_tran_id
    && result.currency === payment.currency
    && (!result.currency_type || result.currency_type === payment.currency)
    && ['string', 'number'].includes(typeof result.amount)
    && /^\d+(\.\d{1,2})?$/.test(String(result.amount))
    && Number(result.amount) === Number(payment.total)
    && Number(result.risk_level ?? 0) === 0;
}

export async function verifyPayment(payment, valId) {
  if (onlineMode() !== 'sslcommerz' || onlineUnavailable(payment.total)) return false;
  const { credentials } = configuration();
  const params = new URLSearchParams({ ...credentials, val_id: valId, format: 'json' });
  const result = await request(sandbox + '/validator/api/validationserverAPI.php?' + params);
  return matchesPayment(result, payment, valId);
}

// Browser returns can be lost and localhost cannot receive IPN. A query only
// discovers a validation ID. The normal validation API must still approve it.
export async function queryPayment(tranId) {
  const config = configuration();
  if (!config) throw new Error('SSLCommerz sandbox is unavailable.');
  const params = new URLSearchParams({ ...config.credentials, tran_id: tranId, v: '1', format: 'json' });
  const result = await request(sandbox + '/validator/api/merchantTransIDvalidationAPI.php?' + params);
  if (result.APIConnect !== 'DONE' || !Array.isArray(result.element)) throw new Error('Sandbox lookup failed.');
  const attempts = result.element.filter(row => row.tran_id === tranId);
  const success = attempts.find(row => ['VALID', 'VALIDATED'].includes(row.status));
  if (success && typeof success.val_id === 'string' && success.val_id.length > 0 && success.val_id.length <= 50) {
    return { valId: success.val_id };
  }
  if (attempts.length && attempts.every(row => ['FAILED', 'EXPIRED', 'CANCELLED'].includes(row.status))) {
    return { status: attempts.at(-1).status === 'CANCELLED' ? 'cancelled' : 'failed' };
  }
  return { status: 'pending' };
}
