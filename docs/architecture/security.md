# Security Architecture

This document describes Cascadia's security model: authentication, authorization, request protection, and input hardening. All security code lives in `cascadia-api/src/auth/` and `cascadia-api/src/api/handler.ts`.

---

## Architecture Overview

```
                          ┌─────────────────────────────┐
                          │       Browser Request        │
                          └──────────────┬──────────────┘
                                         │
                          ┌──────────────▼──────────────┐
                          │    apiHandler() wrapper      │
                          │                              │
                          │  1. CORS preflight (OPTIONS) │
                          │  2. CSRF validation          │
                          │  3. Authentication           │
                          │  4. Permission check         │
                          │  5. Route handler execution  │
                          │  6. Security headers         │
                          │  7. Error handling           │
                          └──────────────┬──────────────┘
                                         │
                          ┌──────────────▼──────────────┐
                          │     Service Layer            │
                          │  (additional access checks)  │
                          │  requireDesignAccess()       │
                          │  requireBranchAccess()       │
                          └─────────────────────────────┘
```

Every API route is wrapped by `apiHandler()` from `cascadia-api/src/api/handler.ts`, which enforces security before the route handler executes.

---

## Authentication

### Password Hashing

**File**: `cascadia-api/src/auth/password.ts`

Passwords are hashed with **Argon2id** (via `@node-rs/argon2`), the current OWASP-recommended algorithm:

```typescript
export async function hashPassword(password: string): Promise<string> {
  const hashed = await argon2Hash(password, {
    memoryCost: 65536, // 64 MB
    timeCost: 3,
    parallelism: 4,
  })
  return `argon2id:${hashed}`
}
```

Legacy PBKDF2 hashes are supported for gradual migration. On successful login with a PBKDF2 hash, the password is automatically rehashed with Argon2id:

```typescript
if (needsRehash(user.passwordHash)) {
  const newHash = await hashPassword(password)
  await db
    .update(users)
    .set({ passwordHash: newHash })
    .where(eq(users.id, user.id))
}
```

Password verification uses constant-time comparison to prevent timing attacks.

### Session Management

**File**: `cascadia-api/src/auth/session.ts`

Sessions are database-backed (not JWTs), stored in the `sessions` table.

| Property              | Value                                                     |
| --------------------- | --------------------------------------------------------- |
| Session duration      | 8 hours                                                   |
| Auto-extend threshold | 4 hours remaining                                         |
| Token generation      | 32 bytes from `crypto.getRandomValues()`                  |
| Token storage         | SHA-256 hash of token stored in DB (via `@oslojs/crypto`) |
| Cookie name           | `session`                                                 |

The session token is generated using `@oslojs/encoding` and cryptographically random bytes. Only the SHA-256 hash is stored in the database -- a database breach does not expose valid session tokens.

**Session lifecycle**:

1. **Login**: `AuthService.login()` validates credentials, creates session via `SessionManager.createSession()`
2. **Request validation**: `SessionManager.validateSession()` hashes the token, looks up the session, joins with users, checks expiry
3. **Auto-extension**: If less than 4 hours remain, the session is silently extended
4. **Logout**: Session deleted from database, cookie cleared
5. **Session rotation**: On login, all existing sessions for the user are invalidated (prevents session fixation)

### Account Lockout

**File**: `cascadia-api/src/auth/AuthService.ts`

After **10 consecutive failed password attempts**, the account is locked for
**15 minutes**:

```typescript
AuthService.MAX_FAILED_ATTEMPTS = 10
AuthService.LOCKOUT_DURATION_MINUTES = 15
```

- Failed attempts increment `users.failedLoginAttempts`
- When threshold is reached, `users.lockedUntil` is set
- A successful password check resets both counters
- Lockout expiry is checked on every attempt

**One budget, not one per endpoint.** Every path that checks an account
password shares this counter, not just the sign-in form — a failure at any
other password prompt spends from the same ten attempts and can lock the
account for login. Without that, an attacker holding a stolen session could
guess a password at leisure through a second prompt against an account the
login form would already have locked. The cost is the mirror image: someone
spraying such a prompt can lock a victim out of signing in, which is the same
denial-of-service the login endpoint has always carried. The `auth_events`
metadata records a `source` so an administrator can tell the prompts apart.

### Session Cookie Security

**File**: `cascadia-api/src/auth/cookie.ts`

```typescript
export function buildSessionCookie(token: string): string {
  return buildCookie({
    name: 'session',
    value: token,
    path: '/',
    httpOnly: true, // Not accessible to JavaScript
    secure: secureCookies(), // HTTPS only in production, unless COOKIE_SECURE=false
    sameSite: 'Strict', // Not sent on cross-site requests
    maxAge: 28800, // 8 hours
  })
}
```

- **HttpOnly**: Cookie cannot be read by client-side JavaScript (prevents XSS token theft)
- **Secure**: Only transmitted over HTTPS in production. `COOKIE_SECURE=false` removes it, for an install served over plain HTTP on a host other than `localhost`, where a browser would discard a Secure cookie and every sign-in would loop back to the login page — see [Session Cookie](../orchestration/configuration.md#session-cookie)
- **SameSite=Strict**: Cookie is never sent on cross-origin requests (strongest CSRF protection at the cookie level)

### Auth Event Logging

All authentication events are recorded in the `authEvents` table:

| Event               | Logged Data                                                            |
| ------------------- | ---------------------------------------------------------------------- |
| `login_success`     | userId, IP, email                                                      |
| `login_failed`      | IP, username, reason (user_not_found, invalid_password, user_inactive) |
| `account_locked`    | userId, IP, failedAttempts                                             |
| `logout`            | userId, IP                                                             |
| `permission_denied` | userId, IP, resource, action                                           |
| `app_connected`     | userId, IP, clientId, access                                           |
| `app_disconnected`  | userId, clientId, disconnectedBy or reason                             |

---

## Authorization

### Role-Based Access Control (RBAC)

**File**: `cascadia-commons/src/auth/permissions.ts`

Six predefined roles with hierarchical permissions:

| Role              | Scope             | Key Capabilities                                |
| ----------------- | ----------------- | ----------------------------------------------- |
| **Administrator** | All programs      | Full access everywhere, manages system settings |
| **Power User**    | Assigned programs | Create/edit/delete all item types               |
| **Approver**      | Assigned programs | Read + update + approve (no create/delete)      |
| **User**          | Assigned programs | Create and edit drafts, read released           |
| **View Only**     | Assigned programs | Read-only access                                |

Permissions are defined as `(resource, action)` pairs:

```typescript
type ResourceType =
  | 'parts'
  | 'documents'
  | 'change_orders'
  | 'designs'
  | 'requirements'
  | 'tasks'
  | 'work_instructions'
  | 'work_orders'
  | 'issues'
  | 'lifecycles'
  | 'users'
  | 'roles'
  | 'programs'
  | 'reports'
  | 'system'

type PermissionAction =
  'create' | 'read' | 'update' | 'delete' | 'approve' | 'manage'
```

### Permission Checking

**File**: `cascadia-api/src/auth/permission-service.ts`

`PermissionService` is a singleton with a 5-minute in-memory cache. On each check:

1. Look up the user's assigned roles (from `userRoles` join `roles`)
2. For each role, check if any role grants the requested `(resource, action)` permission
3. The `manage` action implies all other actions for that resource

The cache is keyed by `userId:resource:action` and invalidated when roles are changed.

### Program-Based Access Control (PBAC)

**File**: `cascadia-api/src/auth/AccessControlService.ts`

Programs are the permission boundary. Users can only access designs within their assigned programs, with exceptions:

```typescript
export class AccessControlService {
  static async canAccessDesign(
    userId: string,
    designId: string,
  ): Promise<boolean> {
    // Cross-program authority (programs:manage) bypasses all checks
    if (await this.hasCrossProgramAccess(userId)) return true

    const design = await DesignService.getById(designId)

    // Global libraries (no program, type = 'Library') accessible to all
    if (design.programId === null && design.designType === 'Library')
      return true

    // Unassigned designs accessible to all (before program assignment)
    if (design.programId === null) return true

    // Otherwise, check program membership
    return ProgramService.canUserAccess(userId, design.programId)
  }
}
```

### Route-Level Authorization

Every API route declares its auth requirements in `apiHandler()`:

```typescript
// Public (no auth required)
GET: apiHandler({ public: true }, async (ctx) => { ... })

// Auth only (any authenticated user)
GET: apiHandler({}, async (ctx) => { ... })

// Specific permission required
GET: apiHandler({ permission: ['parts', 'read'] }, async (ctx) => { ... })
POST: apiHandler({ permission: ['change_orders', 'create'] }, async (ctx) => { ... })
```

### Resource-Level Authorization

For fine-grained access (design-specific, branch-specific), services call:

```typescript
import { requireDesignAccess, requireBranchAccess } from '@/auth/access'

// Throws PermissionDeniedError if user cannot access this design
await requireDesignAccess(userId, designId)

// Throws PermissionDeniedError if the branch is missing or unreachable
const { branch, designId } = await requireBranchAccess(userId, branchId)
```

---

## CSRF Protection

**File**: `cascadia-api/src/api/handler.ts` (`validateOrigin()`)

For state-changing requests (POST, PUT, PATCH, DELETE), the `Origin` or `Referer` header must match:

1. The request's own origin (same-origin) -- always allowed
2. An explicitly configured origin in `CORS_ALLOWED_ORIGINS` env var

If neither header is present, the request is allowed (same-origin requests from some clients like curl omit these headers; SameSite=Strict cookies already prevent cross-site cookie attachment).

If the header is present but does not match, the request is rejected with HTTP 403.

```typescript
function validateOrigin(request: Request): boolean {
  const method = request.method.toUpperCase()
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true

  const origin = request.headers.get('origin')
  const referer = request.headers.get('referer')
  // ... validate against requestOrigin(request) and allowed origins
}
```

### Behind a TLS-terminating proxy

**File**: `cascadia-api/src/api/cors.ts` (`requestOrigin()`)

The request's own origin is not simply `request.url`. The server rebuilds that URL from the `Host` header and the scheme of the connection it arrived on, and a reverse proxy that terminates TLS connects over plain HTTP — so behind one, the app's view of itself is `http://plm.example.com` while the browser's `Origin` is `https://plm.example.com`. Compared directly, the two differ by scheme alone, and every cookie-authenticated write is rejected with 403 `PERMISSION_DENIED`. Safe methods skip the check and login is a public route that never reaches it, so the failure first shows at the first save, not at sign-in.

`requestOrigin()` takes the scheme from the proxy's `X-Forwarded-Proto` header instead, under the same trust rule as `X-Forwarded-For`:

- The header is read only when `TRUSTED_PROXY_COUNT` is above `0`. Any caller can send it, so a deployment that has not declared a proxy ignores it and keeps its connection's scheme — exactly the behavior before the header was read.
- The rightmost entry of a comma-separated value is used: the nearest proxy wrote it, and anything to its left came from further out.
- Only `http` and `https` are accepted. Anything else is ignored rather than spliced into the origin, where a value like `https://evil.example/` would otherwise name a different site.
- The host still comes from `Host`, which the proxy must pass through unchanged. `X-Forwarded-Host` is not read.

The CORS grant below compares against the same function, so the write check and the grant cannot disagree about which origin is this server's own. Deployment requirements — the proxy depth to set, and what the proxy must send — are in [Reverse Proxy Trust](../orchestration/configuration.md#reverse-proxy-trust).

---

## CORS Configuration

**File**: `cascadia-api/src/api/cors.ts` (`getCorsHeaders()`)

CORS is same-origin only by default — the server's own origin, as `requestOrigin()` above computes it, always gets the grant. To allow external origins, set:

```
CORS_ALLOWED_ORIGINS=https://admin.example.com,https://monitoring.example.com
```

Headers set for allowed origins:

```
Access-Control-Allow-Origin: <matched origin>
Access-Control-Allow-Credentials: true
Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS
Access-Control-Allow-Headers: Content-Type, Authorization
Access-Control-Max-Age: 86400
```

For origins not in the allowlist, CORS headers are omitted entirely -- the browser blocks the request.

---

## Security Headers

**File**: `cascadia-api/src/api/cors.ts`

Applied to all API responses via `applySecurityHeaders()`:

```typescript
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff', // Prevents MIME type sniffing
  'X-Frame-Options': 'DENY', // Prevents clickjacking
  'Referrer-Policy': 'strict-origin-when-cross-origin', // Controls Referer header
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', // Disables browser APIs
}
```

CSP (Content-Security-Policy) and HSTS (Strict-Transport-Security) are intentionally left to the reverse proxy or ingress controller for proper tuning per deployment.

---

## Input Validation

### Zod on All API Inputs

Every API route validates input with Zod schemas before passing data to the service layer. Query parameters use `parseQuery()`:

```typescript
import { parseQuery } from '@/api/handler'

const query = parseQuery(
  request,
  z.object({
    designId: z.string().uuid(),
    limit: z.coerce.number().min(1).max(100).default(50),
    offset: z.coerce.number().min(0).default(0),
  }),
)
```

Request bodies are validated against item-type-specific schemas (e.g., `partSchema`, `changeOrderSchema`).

Zod errors are caught by `handleApiError()` and converted to structured field-level error responses via `ValidationError.fromZodError()`.

### Item Type Schemas

Each item type has a Zod schema that validates both base fields and type-specific fields:

```typescript
// cascadia-commons/src/items/types/part.ts
export const partSchema = baseItemSchema.extend({
  itemType: z.literal('Part'),
  designId: z.string().uuid({ message: 'Design is required' }),
  partType: z
    .enum(['Manufacture', 'Purchase', 'Software', 'Phantom'])
    .optional(),
  material: z.string().max(100).optional(),
  weight: z.string().optional(),
  // ...
})
```

---

## File Upload Hardening

**Files**: `cascadia-api/src/vault/services/FileService.ts`, `cascadia-api/src/vault/utils/file-utils.ts`

### Size Limits

Default maximum file size: **100 MB** (configurable per upload via `maxSizeBytes` option).

```typescript
static async uploadFile(options: UploadFileOptions): Promise<FileRecord> {
  const { maxSizeBytes = 100 * 1024 * 1024 } = options

  if (!validateFileSize(file.length, maxSizeBytes)) {
    throw new Error('File size exceeds maximum allowed size')
  }
  // ...
}
```

### Extension Allowlist

Only PLM-relevant file types are accepted. The system uses an **allowlist** (not a blocklist):

```typescript
const ALLOWED_EXTENSIONS = new Set([
  // CAD: .step, .stp, .iges, .stl, .obj, .sldprt, .sldasm, .glb, .gltf, ...
  // Documents: .pdf, .doc, .docx, .xls, .xlsx, .csv, .txt, .ppt, .pptx
  // Images: .png, .jpg, .jpeg, .gif, .svg, .webp
  // Archives: .zip, .7z, .tar, .gz
  // Data: .json, .xml, .yaml, .yml
])
```

Files with extensions not in this set are rejected regardless of MIME type.

### Filename Sanitization

Uploaded filenames are sanitized to remove dangerous characters:

```typescript
export function sanitizeFilename(filename: string): string {
  const ext = path.extname(filename)
  const name = path.basename(filename, ext)
  const sanitized = name
    .replace(/[^a-zA-Z0-9\s_-]/g, '_') // Only alphanumeric, spaces, dashes, underscores
    .replace(/\s+/g, '_')
    .substring(0, 200) // Length limit
  return sanitized + ext
}
```

### Content Integrity

Files are SHA-256 hashed on upload. The hash is stored alongside the file record for:

- Duplicate detection (`allowDuplicates` option)
- Future integrity verification

### Storage Path Isolation

Files are stored in an isolated path structure that prevents path traversal:

```
/{masterId}/{revision}/{fileId}/{version}/{sanitized_filename}
```

---

## OAuth Integration

The system supports OAuth authentication via the **Arctic** library (`arctic` package). The `users` table includes `provider` and `providerId` fields for OAuth-authenticated accounts.

**GitHub and Google are the implemented providers.** Each authorization hop (`GET /api/v1/auth/github`, `GET /api/v1/auth/google`) issues a random state token in an HttpOnly, `SameSite=Lax`, 10-minute cookie; the callback (`GET /api/v1/auth/callback/github`, `GET /api/v1/auth/callback/google`) rejects the exchange unless the returned `state` matches that cookie, then clears it. Google's flow also carries a PKCE code verifier in a second cookie of the same kind. Accounts are matched on `provider` + `providerId`, or linked to an existing user by verified email -- an account with no verified email is refused rather than admitted without one. A sign-in that matches no account is refused too, and recorded as a `login_failed` auth event: a provider says who somebody is, not that they belong here. Only a provider named in `OAUTH_SIGNUP_PROVIDERS` creates an account, with the User role, on a first sign-in. The redirect URI is derived from `BASE_URL` and is not separately configurable, so it cannot drift from the route the callback is mounted on.

Google sign-in admits any Google account with a verified email unless `GOOGLE_ALLOWED_DOMAINS` names the Google Workspace domains allowed in. The check reads the `hd` claim Google asserts for the account, not the domain of its email address, so a personal account or a consumer alias at an allowed domain is refused. It runs before the account is created or linked, and each refusal is recorded as a `login_failed` auth event. The ID token is decoded without verifying its signature, which is sound here only because it comes straight back from Google's token endpoint over TLS rather than from the browser.

Configuration is `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_ALLOWED_DOMAINS`, and `OAUTH_SIGNUP_PROVIDERS`; the `azure` provider value is reserved in the schema but has no client or callback route. See [user management](../admin/user-management.md#oauth-providers).

Whichever way somebody signs in, they go on to the page they were asked to sign in for. That page travels in the address, or in a cookie across the trip to a provider, so `safeReturnPath()` admits only a path on this site.

---

## Signing In From an App

Here the roles are reversed: Cascadia is the OAuth server, and an app such as Claude asks a person for access. [MCP Servers](../features/mcp.md#signing-in-from-claude) describes the flow; these are the rules it keeps.

- **Only allowed sites.** An app names itself with an `https` address holding a document about itself. Cascadia reads it only from a site in `CONNECTED_APP_HOSTS`, without following redirects, so the server never fetches an address a stranger chose. Nothing is registered, so there is no open registration endpoint.
- **Only published destinations.** The browser is sent back only to an address in that document, compared exactly. For an app on the person's own computer the port may differ, and the approval page says so. An error in the request is shown on the page, never sent to the address it named.
- **A person approves, in a session.** The approval endpoints refuse API keys and access tokens, and the page cannot be framed.
- **A code works once,** for one minute, and only with the PKCE secret of the app that asked. An access token lasts an hour; a refresh token is replaced at every use and lapses after 30 days unused. The administrator's maximum key lifetime ends the connection.
- **A second use ends the connection.** A code used twice, or a refresh token used again more than a minute after it was replaced, means two parties hold it.
- **MCP only.** An access token is refused by `/api/v1`. The MCP tools show a change before making it, and a token that also opened the REST API would be a way around that.
- **Never more than its owner.** Each tool checks the person's current permissions, narrowed to reading if that is all they approved. Deactivating the person or disconnecting the app takes effect at the next request, and removing its site when the app restarts.
- **Hashes only.** Codes and tokens are 256 random bits, stored as SHA-256.

---

## Session Security Summary

| Attack                       | Mitigation                                                               |
| ---------------------------- | ------------------------------------------------------------------------ |
| **Session hijacking**        | HttpOnly + Secure + SameSite=Strict cookies; SHA-256 hashed tokens in DB |
| **Session fixation**         | All sessions invalidated on login (session rotation)                     |
| **Brute force**              | Account lockout after 10 failures, 15-minute cooldown                    |
| **CSRF**                     | SameSite=Strict cookies + Origin/Referer validation                      |
| **XSS token theft**          | HttpOnly cookies (JavaScript cannot access)                              |
| **MIME sniffing**            | X-Content-Type-Options: nosniff                                          |
| **Clickjacking**             | X-Frame-Options: DENY                                                    |
| **Cross-origin attacks**     | Same-origin CORS by default, explicit allowlist required                 |
| **Path traversal (uploads)** | Filename sanitization + isolated storage paths                           |
| **Malicious uploads**        | Extension allowlist, size limits, SHA-256 hashing                        |
| **Timing attacks**           | Constant-time password comparison                                        |
| **Stale sessions**           | Periodic cleanup of expired sessions (`cleanupExpiredSessions()`)        |
| **Deactivated users**        | Sessions immediately revoked when user is deactivated                    |

---

## Key Files

| File                                            | Purpose                                                           |
| ----------------------------------------------- | ----------------------------------------------------------------- |
| `cascadia-api/src/auth/AuthService.ts`          | Login/logout with lockout logic                                   |
| `cascadia-api/src/auth/session.ts`              | SessionManager: create, validate, extend, delete                  |
| `cascadia-api/src/auth/password.ts`             | Argon2id hashing, PBKDF2 legacy support, session token generation |
| `cascadia-api/src/auth/cookie.ts`               | Session cookie builders with conditional Secure flag              |
| `cascadia-api/src/auth/server.ts`               | `requireAuth()`, `requirePermission()`, `requireRole()`           |
| `cascadia-commons/src/auth/permissions.ts`      | Role definitions and permission checking                          |
| `cascadia-api/src/auth/permission-service.ts`   | `PermissionService` singleton with caching                        |
| `cascadia-api/src/auth/AccessControlService.ts` | Program-based access control                                      |
| `cascadia-api/src/auth/access.ts`               | `requireDesignAccess()`, `requireBranchAccess()`                  |
| `cascadia-api/src/auth/UserService.ts`          | User CRUD, role assignment, password change                       |
| `cascadia-api/src/auth/ConnectedAppService.ts`  | Apps that sign in: approval, codes, tokens, disconnecting         |
| `cascadia-api/src/auth/app-documents.ts`        | Which apps may ask, and where they may be sent back to            |
| `cascadia-commons/src/auth/return-path.ts`      | `safeReturnPath()`: where signing in may send somebody            |
| `cascadia-api/src/api/handler.ts`               | `apiHandler()` with CSRF, CORS, security headers                  |
| `cascadia-api/src/api/cors.ts`                  | `requestOrigin()`, the CORS grant and preflight, security headers |
| `cascadia-api/src/api/client-ip.ts`             | Client address resolution; `TRUSTED_PROXY_COUNT`                  |
| `cascadia-api/src/vault/utils/file-utils.ts`    | File validation, sanitization, allowlist                          |
