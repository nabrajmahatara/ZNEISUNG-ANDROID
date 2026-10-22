# ZNEISUNG cloud prototype

This is a local development prototype, not a deployed service. Android has a preliminary account, profile image and manual library backup interface, and a native token-storage bridge, but the service address is deliberately blank. Email verification, password recovery, and production abuse controls are not implemented. Do not deploy this prototype publicly or use it for real accounts.

Accounts use a username, any email address, and a password of at least 12 characters. Passwords are hashed using Argon2id; opaque session tokens are random, expire after seven days, and only their SHA-256 hashes are stored. Email and usernames are normalized to lowercase and MongoDB unique indexes enforce uniqueness. The in-memory Bloom filter is only an advisory cache: positive results are checked against MongoDB and all inserts must pass its unique indexes. Other processes can make the filter stale, and false positives never reject an available account.

The prototype does not verify ownership of an email address and has no password recovery. Profiles start private. Signed-in users can look up an opted-in public profile by exact username; its username, name, bio and image are visible to them. A separate public-ID endpoint exposes opted-in profiles without a session. Libraries are private snapshots with version checks. A stale write receives HTTP 409. Manual backups refuse unfamiliar remote versions; restoring requires an empty local library and confirmation. There is no automatic merge or multi-device conflict resolution.

## Local development

Run `npm install` and `npm test` in this directory. Tests use in-memory stores; they do not connect to MongoDB. The actual service requires the server-side environment variable `MONGODB_URI`; `MONGODB_DATABASE` and `PORT` are optional. Never put a database URI or password in the Android app, Git, or this document. Rotate exposed database credentials before configuring the service. The prototype listens only on localhost.

For a read-only Atlas connection check in a private PowerShell terminal, run the following commands. Paste the full Atlas URI only into the hidden prompt. The URI remains in that terminal's process environment until removed or the terminal closes; it is not written to this repository. The check prints no connection string and creates no data.

```powershell
$env:MONGODB_URI = [System.Net.NetworkCredential]::new('', (Read-Host 'Atlas URI' -AsSecureString)).Password
npm.cmd run check:atlas --prefix cloud
Remove-Item Env:MONGODB_URI
```

If Node's DNS lookup fails while Windows DNS works, set `$env:ATLAS_DNS_SERVER = '1.1.1.1'` before running the check and remove it afterward with `Remove-Item Env:ATLAS_DNS_SERVER`. This overrides DNS only for the check, not Windows or the backend service.

For an integration check, run the commands below from the project folder. It starts the actual API on an ephemeral localhost port using a newly generated `zneisung_test_` database, creates test accounts and library data, checks version conflicts and rate limiting, then attempts to drop only that freshly generated database. It requires permission to create and drop that database. If cleanup cannot be confirmed it prints the generated database name for manual review. Never use it on a production cluster without accepting that it writes temporary data.

```powershell
$env:ATLAS_DNS_SERVER = '1.1.1.1'
$env:MONGODB_URI = [System.Net.NetworkCredential]::new('', (Read-Host 'Atlas URI' -AsSecureString)).Password
npm.cmd run test:atlas --prefix cloud
Remove-Item Env:MONGODB_URI
Remove-Item Env:ATLAS_DNS_SERVER
```

`GET /health`, `POST /v1/auth/register`, and `POST /v1/auth/login` are unauthenticated. Authenticated routes require `Authorization: Bearer <session token>`: `POST /v1/auth/logout`, `GET /v1/me`, `PUT /v1/me/profile`, `GET /v1/profiles?username=...`, and `GET`/`PUT /v1/me/library`. `GET /v1/profiles/<public-id>` returns only opted-in profiles. The app must not store tokens in WebView localStorage. TLS, rate limiting, operational controls and a security review are necessary before real-world use.

The Android bridge encrypts its session token using an Android Keystore key and only accepts a fixed HTTPS origin configured at build time in `android/app/src/main/res/values/strings.xml` (`cloud_api_origin`). The value is empty by default, and no account can be created until a suitable service is configured. Manual backup covers playlist, favorites and history metadata, not audio files or the local music library. Local audio files and their device-specific paths cannot be restored from a cloud snapshot. These paths require device testing and the client has not been tested against a deployed service.

Authentication requests have a MongoDB-backed fixed-window limit. By default it uses the socket address and binds localhost. Experimental `ZNEISUNG_RENDER_PUBLIC=1` is restricted to `RENDER=true` and binds to all interfaces; authentication then requires a single valid `CF-Connecting-IP` address and ignores X-Forwarded-For. This trusts Render's public Cloudflare edge to replace that header. It must not be used where requests can bypass that edge, including via a private network or a direct origin connection; otherwise the header can be forged. Verify the actual Render service topology and rate limiting before public use. Additional abuse controls, monitoring and security review remain necessary; this setting does not make the service production-ready.

## Render staging preparation

This is for a restricted test service only, not real accounts. Render web services need code in a repository or image accessible to Render; the current local changes must first be reviewed and made available through an authorized source. Nothing in this document authorizes pushing or deployment.

For a staging service, use a dedicated Atlas database and a separate database user with only the necessary access. Configure the service with root directory `cloud`, build command `npm ci`, start command `npm start`, Node 20 or later, and health check `/health`. Set `MONGODB_URI` privately in Render's environment settings and `MONGODB_DATABASE` to the staging database. Set `ZNEISUNG_RENDER_PUBLIC=1` and a unique random `ZNEISUNG_STAGING_KEY` (32–128 URL-safe letters, digits, underscores or hyphens); never commit or share either secret. Every API call except `/health` must provide the key in the `X-Zneisung-Staging-Key` header. This is a temporary staging gate, not end-user authentication; the current Android app does not provide it and therefore cannot sign in to staging.

Add the service's actual outbound IP ranges to Atlas's network access list after checking Render's Connect > Outbound page. These ranges can be shared; dedicated outbound IPs are an alternative. Do not use unrestricted Atlas access merely to make deployment work. The health endpoint reports process liveness only, not database readiness.

Before enabling real users, verify the edge cannot be bypassed, confirm headers and rate limits from outside Render, audit abuse controls and account recovery tradeoffs, and design a separate release configuration without the staging gate. Do not point Android at staging or use real personal data in the prototype.
