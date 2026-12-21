# Google, Apple and GitHub sign-in

Configure providers independently. Password sign-in stays available. Both Log In and Sign Up display the providers returned by `GET /api/auth/oauth/providers`. The browser and API must share one origin, as they do through the Vite proxy and the Vercel rewrites.

## Production setup

Set `OAUTH_ORIGIN=https://threadit-zeta.vercel.app` in the Vercel project’s production environment and include that origin in `CLIENT_URL`. Register the exact callback URLs below. If you change domains, update the origin and all registered callbacks together.

| Provider | Server environment variables | Registered callback |
| --- | --- | --- |
| [Google web client](https://developers.google.com/identity/openid-connect/openid-connect) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `https://threadit-zeta.vercel.app/api/auth/oauth/google/callback` |
| [Sign in with Apple](https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web/) | `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | `https://threadit-zeta.vercel.app/api/auth/oauth/apple/callback` |
| [GitHub OAuth App](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | `https://threadit-zeta.vercel.app/api/auth/oauth/github/callback` |

- For Google, configure the consent screen and a Web application client. Add test users while in testing mode.
- For Apple, associate the Services ID with a primary App ID enabled for Sign in with Apple. Register the domain and return URL. Use the Services ID as the client ID. Store the Sign in with Apple key as a complete PKCS#8 PEM from the downloaded .p8 file. Real newlines and escaped `\n` are supported. The server creates a short-lived client secret when exchanging the code.
- For GitHub, set the homepage to the origin and use the authorization callback above. The app requests profile and email access to obtain the verified primary email.

Keep secrets in server environment settings. Never put them in client variables, source control, or URLs. Redeploy after configuring the variables. Check that the provider list contains only the expected names and public start URLs. Verify first sign-in, reload, logout, and returning sign-in with a provider test account.

## Local development

Set the server variables in the ignored root `.env` file. For Google and GitHub use `OAUTH_ORIGIN=http://localhost:5173` and register the same callback paths on that origin. Use a separate GitHub OAuth App for local testing. Apple needs a registered HTTPS domain. Restart the server after changing variables.

## Account behavior

A first sign-in requires a verified email. The app creates a username and identifies returning accounts by provider and stable subject. A matching email alone never links accounts. If another account owns the email, sign in using the original method. Provider-only accounts have no password.

The server consumes short-lived, browser-bound state once. Google and GitHub use PKCE. Google and Apple ID tokens are checked against the provider's signing keys, issuer, audience and nonce. The app sets its standard HttpOnly refresh cookie and redirects to the login page with a status only. Provider tokens are discarded.

Run `cd server && node --test tests/oauth.test.js` for the isolated integration test. It uses simulated provider responses and locally signed test tokens.
