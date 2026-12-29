import { createHash, randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { parse } from 'dotenv';

const path = process.argv[2];
const envFile = new URL('../.env', import.meta.url);
const saved = parse(await readFile(envFile, 'utf8'));
const credentials = path ? JSON.parse(await readFile(path, 'utf8')).installed
  : { client_id: saved.GMAIL_CLIENT_ID, client_secret: saved.GMAIL_CLIENT_SECRET };
if (!credentials?.client_id || !credentials.client_secret) throw new Error('Expected Google Desktop app credentials.');
const { client_id, client_secret } = credentials;
const state = randomBytes(32).toString('base64url');
const code_verifier = randomBytes(48).toString('base64url');
let redirect_uri;
let consentUrl;
let exchanging = false;
const listener = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.url === '/connect' && !exchanging) return res.writeHead(302, { Location: consentUrl }).end();
  const params = new URL(req.url, redirect_uri).searchParams;
  if (exchanging || params.get('state') !== state) return res.writeHead(400).end();
  exchanging = true;
  try {
    const code = params.get('code');
    if (!code) throw new Error();
    const result = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({ client_id, client_secret, code, code_verifier, redirect_uri, grant_type: 'authorization_code' }),
    });
    const { refresh_token, scope } = await result.json();
    if (!result.ok || !refresh_token || !scope?.split(' ').includes('https://www.googleapis.com/auth/gmail.send')) throw new Error();
    let contents = await readFile(envFile, 'utf8');
    for (const [name, value] of Object.entries({ GMAIL_CLIENT_ID: client_id, GMAIL_CLIENT_SECRET: client_secret, GMAIL_REFRESH_TOKEN: refresh_token })) {
      if (!/^[a-zA-Z0-9._\/-]+$/.test(value)) throw new Error();
      const pattern = new RegExp('^' + name + '=.*$', 'm');
      contents = pattern.test(contents) ? contents.replace(pattern, name + '=' + value) : contents.trimEnd() + '\n' + name + '=' + value + '\n';
    }
    await writeFile(envFile, contents, { mode: 0o600 });
    res.end('Gmail connected. Restart the Local Listing API. You can close this tab.');
    console.log('Gmail authorization saved in server/.env. Restart the API.');
  } catch {
    res.writeHead(400).end('Authorization failed. Check the Gmail API, consent and OAuth credentials.');
    console.error('Could not authorize Gmail. Check Google Cloud settings and access to server/.env.');
    process.exitCode = 1;
  } finally { listener.close(); }
});
listener.listen(0, '127.0.0.1', () => {
  redirect_uri = `http://127.0.0.1:${listener.address().port}`;
  const params = new URLSearchParams({
    client_id, redirect_uri, response_type: 'code', scope: 'https://www.googleapis.com/auth/gmail.send',
    state, access_type: 'offline', prompt: 'consent', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(code_verifier).digest('base64url'),
  });
  consentUrl = 'https://accounts.google.com/o/oauth2/v2/auth?' + params;
  console.log('Open this local link within 15 minutes and authorize the Gmail sending account.\n' + redirect_uri + '/connect');
  setTimeout(() => listener.close(), 900000).unref();
});
