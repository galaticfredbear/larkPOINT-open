# Accounts and admin setup

Guests can read every story and source. A reader account stores the reader's chosen username and reactions. The private admin account has its own ID and password and is linked to exactly one main reader ID. The setup reserves the main username before registrations open.

## 1. Prepare local credentials

**No PC?** Open `/setup` on your deployed site instead. It creates the same `ADMIN_CREDENTIAL` value inside your browser (the page is blocked from sending anything), and you paste it into the Cloudflare dashboard as a Secret. See [README.md](README.md).

From the extracted project folder, run:

```powershell
node tools/admin.mjs --local
```

Choose your main username and two different passwords of 12–128 characters. The terminal hides password input. Use the Gmail address specified for the admin codes as the Resend account email and as the recipient. Enter a Resend sending API key from that account to test local email, or press Enter to skip local delivery.

**Expected:** “Local credentials saved in .dev.vars.” This ignored local file holds the admin credential configuration and local email secrets. Keep it private and back it up separately from D1. Use the same folder when deploying. The project ZIP distributed to others should contain source files only.

## 2. Enable the hosted account

After the first deploy ([README.md](README.md)), run these from the same folder:

```powershell
node tools/admin.mjs
npx wrangler secret put ADMIN_EMAIL_TO
npx wrangler secret put RESEND_API_KEY
```

The first command passes the locally created verifier configuration directly to Wrangler over stdin as the secret `ADMIN_CREDENTIAL`. It refuses to overwrite an existing secret. At the first Wrangler prompt enter the intended Gmail recipient. At the second enter the Resend key, directly into the terminal. Each command should confirm the secret was uploaded.

Use the Resend Free plan and its test sender `onboarding@resend.dev`. Resend restricts this sender to the address attached to your own Resend account. Sending codes to a different address requires a verified domain. The site sends no email to readers. [Resend sender restriction](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)

## 3. Test the lock

1. Sign in with your main username and main password. Your main reader account appears.
2. Open the question mark in the account panel and enter your separate admin password. A message arrives with an eight-digit code.
3. Enter that code in the original browser session. The admin controls appear. A separate signed-in session in a private window stays locked.
4. Choose **Lock admin access**. The editor closes and saved changes now require a fresh unlock. Your reader account stays signed in.
5. Request another code. A single wrong entry counts as an attempt. Wait a full minute before the next attempt. Five wrong entries invalidate the challenge. After ten minutes an unused code expires. A successful unlock lasts fifteen minutes.

## Account controls

From **Account**, readers (and the owner) can **download their data**: one JSON file with everything stored about their account (username, settings, reactions and their history, learned words, sign-in times, notification devices by push service only, notifications sent, comments, comments they reported, reader notes, feedback and problem reports sent signed in, and stories opened per day). It never includes the password check, session or internal IDs, push keys or moderation details, works only from the site itself and is limited to 5 downloads an hour (`GET /api/account/export`, `mydata.js`). Readers can also **change their password** (their other devices are signed out), **sign out everywhere** (which also stops notifications on every browser), or **delete their account**, which removes their reactions, settings, learned interests, sign-in log, notification addresses and sessions too. Feedback they sent stays with the admin without their username, until it's deleted after 90 days. Changing the password and deleting the account need the current password. **Preferences** holds the reader's settings (the order their news desk opens with, and Less/Normal/More for each tag), the words LarkPoint learned from their reactions (remove one, or clear them all), and their reactions (change or clear any of them).

The unlocked admin can open **Readers** to see each account's reactions, settings (the order its news desk opens with and its More/Less tags), notification settings (including the morning brief), learned interests, sign-in times, and how many comments and reader notes it has sent (and whether it's blocked from commenting), by username only: no passwords, IP addresses or devices, and nothing about the tracking choice. It also shows how many stories each account opened each day (not which ones), unless the account is set to "Never track my account" or the browser sends Global Privacy Control. Above that, **Real readers** counts people who opened at least 1, 2 or 3 stories each day (guests with no name or ID) and **Most active stories** ranks the last 7 days' stories by views, reactions and comments. The page also counts accounts, accounts that signed in during the last 30 days, and accounts with notifications on. Readers without an account appear there under automatic names like LARKHIDED-bot-K7P2QX.

## Owner setup (`/setup`) is locked

Once the site has an owner, `/setup` and its script only load for a session that passed the admin check: sign in to your main account, open **Account**, then **?**, enter the admin password, then the emailed code. While admin access is unlocked (15 minutes), **Account** shows an **Owner setup (passwords and keys)** link. Anyone else gets a "This page is locked" page.

`/setup` stays open in two cases, so the site can always be set up or repaired: before the `ADMIN_CREDENTIAL` secret exists, and when the saved value can't be read (for example, it was cut off while pasting). The page only makes values inside the browser and can't change the site by itself; a new value only takes effect when you save it in Cloudflare.

**Forgot the admin password?**

1. In Cloudflare, open **Workers & Pages → larkpoint → Settings → Variables and Secrets** and delete `ADMIN_CREDENTIAL`. Until step 3, nobody can sign in (readers included) and the feedback form pauses. Reading stories still works.
2. Open `/setup` (it's open now). Expand **"Keep your existing key"**, paste the `ADMIN_CREDENTIAL` value saved in your password manager, choose new passwords, then **Create credential** and **Copy value**.
3. Add it back as the `ADMIN_CREDENTIAL` secret and select **Deploy**. Everything works again, and reader accounts keep working because the key is the same.

The admin email address is the separate `ADMIN_EMAIL_TO` secret; if you lose access to that inbox, change that secret instead. Without a saved copy of the old `ADMIN_CREDENTIAL`, the only way back is a brand-new credential, and then every reader account stops working.

## Changing the owner passwords

Unlock admin access, open **Account → Owner setup (passwords and keys)** and expand **"Keep your existing key"**. Paste the current `ADMIN_CREDENTIAL`, choose new passwords, then replace the secret in Cloudflare.

- **Keep the key:** the new value keeps the same key and username, so every reader account keeps working. A brand-new credential without the key would lock out every reader.
- **Old sessions end:** every older owner session, on any device, is signed out automatically.

## How authentication works

* The browser uses Web Crypto PBKDF2-HMAC-SHA-256 with a random 16-byte salt and 600,000 iterations for readers. The admin uses scrypt with N=32,768, r=8, p=3 and a separate random 16-byte salt. The private setup tool derives the same values in Node. These parameters follow [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
* The browser does the expensive derivation so authentication fits the [Workers Free CPU budget](https://developers.cloudflare.com/workers/platform/limits/). The derived login value travels over HTTPS. Like a password, it grants access to its password step if exposed. Keep request bodies out of logs. The Worker checks a server-keyed HMAC of the value. D1 stores the reader's salt and keyed verifier. The admin verifier and server key stay in Cloudflare secrets.
* The Worker generates a random 256-bit session token. The browser stores it in a Secure, HttpOnly, SameSite=Strict cookie. D1 stores the token digest. Browser writes require a matching Origin and a JSON body. Reader sessions last seven days. Signing out deletes the session.
* Each code uses cryptographically secure randomness. The Worker stores a keyed digest bound to the admin identity, requesting session, and current challenge. Code replacement, logout, or an explicit lock invalidates the original code. Verification consumes a matching code in a single database statement.
* Sign-in limits apply to the network address and username. New accounts are limited to 5 an hour per network address and 300 an hour across the whole site. Admin requests and verification limits are also attached to the owner, across sessions. The Worker stores keyed rate-limit identifiers. A session can try at most five guesses against one code, with at least one minute between attempts. A successful code grants 15 minutes of access in the original session. The Worker checks elevation on protected requests.
* Bot tokens (BOTS.md) are separate from accounts and sessions. A token is 256 random bits shown once to the unlocked admin; D1 keeps only its SHA-256 hash (a fast hash is enough for a random 256-bit value), its last 4 characters, its scopes and its expiry. Tokens work only in the `Authorization` header and only on `/api/bot/…`, which the Worker handles before reading any cookie, so a token can't reach the rest of the API and a session can't call the bot API. A real token sent in a web address is revoked at once (it may already be in a log or a browser history), and such requests write no log line. Creating and revoking tokens, and applying or dismissing proposed corrections, re-check admin access in the same database statement, like other admin changes.
* Keep a secure backup of `.dev.vars` as well as the D1 export. Replacing the entire credential with a newly generated one would change the key protecting every reader verifier. For deployment to another instance, restore the original credential. There is no reader password-recovery or owner transfer screen in this version.

The self-hosted browser bundle in `public/auth-client.js` contains MIT-licensed @noble/hashes 2.0.1. Its license accompanies the bundle. The readable entry point is `tools/auth-client-source.js`; all required runtime files are already included.
