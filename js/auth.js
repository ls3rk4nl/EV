// Anmeldung mit Microsoft (MSAL.js, Authorization Code + PKCE, SPA)
import { einst } from './store.js';

export const SCOPES = ['User.Read', 'Files.ReadWrite.All'];
let app = null, account = null;

export const clientId = () => einst.get('clientId') || (window.NK_CONFIG && window.NK_CONFIG.clientId) || '';

export async function initAuth() {
  const id = clientId();
  if (!id || !window.msal) return null;
  app = new window.msal.PublicClientApplication({
    auth: { clientId: id, authority: 'https://login.microsoftonline.com/common', redirectUri: location.origin + location.pathname.replace(/index\.html$/, '') },
    cache: { cacheLocation: 'localStorage' },
  });
  await app.initialize();
  const r = await app.handleRedirectPromise();
  account = r?.account || app.getAllAccounts()[0] || null;
  if (account) app.setActiveAccount(account);
  return account;
}
export const angemeldet = () => !!account;
export const kontoName = () => account?.username || '';
export const login = () => app.loginRedirect({ scopes: SCOPES });
export async function logout() { await app.logoutRedirect({ account }); }

export async function token() {
  if (!app || !account) throw new Error('Nicht angemeldet');
  try {
    return (await app.acquireTokenSilent({ scopes: SCOPES, account })).accessToken;
  } catch (e) {
    await app.acquireTokenRedirect({ scopes: SCOPES, account });
    throw e;
  }
}
