import { env } from '../../config/env.js';

export function sendGmailCode(email, code) {
  return sendCode(email, code, 'business verification');
}

export function sendPasswordResetCode(email, code) {
  return sendCode(email, code, 'password reset');
}

async function sendCode(email, code, purpose) {
  const { GMAIL_CLIENT_ID: client_id, GMAIL_CLIENT_SECRET: client_secret, GMAIL_REFRESH_TOKEN: refresh_token } = env;
  if (!client_id || !client_secret || !refresh_token) {
    throw Object.assign(new Error('Gmail delivery is not configured. Please contact the administrator.'), { status: 503 });
  }
  try {
    const token = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' }),
    });
    const { access_token, error, scope } = await token.json();
    if (['invalid_grant','invalid_client','unauthorized_client'].includes(error) ||
        (scope && !scope.split(' ').includes('https://www.googleapis.com/auth/gmail.send'))) {
      console.error('Gmail sender authorization failed. Run node server/scripts/authorize-gmail.js from the project root, then restart the API.');
      throw Object.assign(new Error('Gmail sending authorization needs to be renewed by the administrator. Please try again after reconnection.'), { status: 503 });
    }
    if (!token.ok) throw new Error();
    if (!access_token) throw new Error();
    const mail = [
      `To: ${email}`, `Subject: Your Local Listing ${purpose} code`,
      'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', '',
      `Your Local Listing ${purpose} code is ${code}. It expires in 10 minutes.`,
      'Do not share this code. If you did not request it, ignore this email.',
    ].join('\r\n');
    const result = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: Buffer.from(mail).toString('base64url') }),
    });
    if (!result.ok) {
      console.error('Gmail delivery failed with HTTP', result.status);
      throw new Error();
    }
  } catch (err) {
    if (err.status === 503) throw err;
    throw Object.assign(new Error('Gmail could not send the code. Try again or ask the administrator to check Gmail authorization.'), { status: 502 });
  }
}
