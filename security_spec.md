# Security Specification — TermoPuerto Firestore (`termopuerto`)

## 1. Data Invariants

1. **Identity Integrity (`ownerId`):** Every `/inspection_records/{recordId}` document MUST set `ownerId == request.auth.uid` on creation, and `ownerId` is strictly immutable on update.
2. **Verified Authentication Gate:** No unauthenticated or unverified-email user (`email_verified != true`) can read, list, create, update, or delete any document.
3. **Temporal Integrity:** `createdAt` MUST equal `request.time` on creation and remain immutable forever; `updatedAt` MUST equal `request.time` on creation and on every update.
4. **Strict Schema & Bounds:** No shadow/ghost fields are allowed (`keys().hasOnly(...)`). All strings enforce `.size()` bounds; `id`, `fecha`, and `hora` enforce regex formats; `humedad` must be in `[0, 100]`; `ubicacion`, `unidadTemp`, and `estado` are restricted to exact allowlisted values.
5. **Role Partitioning (RBAC):**
   - Non-admin authenticated users (`Operador`) can ONLY list/get records where `resource.data.ownerId == request.auth.uid`, can create records owned by themselves, can ONLY update `['observaciones', 'updatedAt']` on their own records, and CANNOT delete records or assign vessels/locations on others' records.
   - Admins (`isAdmin()`) can read/list all records, assign/reassign `barco` and `ubicacion`, edit measurements, and delete erroneous records.
   - Nobody can self-promote in `/admins/{adminUid}` via client SDK.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: `PERMISSION_DENIED`)

1. **Unauthenticated Write:** `request.auth == null` creating `/inspection_records/REG-1`.
2. **Unverified Email Spoof:** `request.auth.token.email == "egsa82006@gmail.com"` with `email_verified == false`.
3. **Identity Spoofing on Create:** Authenticated non-admin sets `ownerId: "victim-uid"` instead of `request.auth.uid`.
4. **Shadow / Ghost Field Injection:** Create payload includes extra key `isApproved: true` or `adminOverride: true`.
5. **Path ID Poisoning:** Document ID `recordId` contains invalid characters (`../admins/x`) or exceeds 128 chars.
6. **Client Timestamp Forgery:** Create payload passes client `createdAt` string instead of server `request.time`.
7. **Immutable Field Mutation:** Update payload attempts to change `ownerId` or `createdAt`.
8. **Invalid Enum Value:** `ubicacion: "Bodega Secreta"` or `estado: "Critico"` outside allowlist.
9. **Out-of-Range Humidity:** `humedad: 145` (`> 100`) or `humedad: -5` (`< 0`).
10. **Denial-of-Wallet String Overflow:** `observaciones` string with 2,000 characters (`> 500`).
11. **Privilege Escalation (Self-Admin):** Non-admin attempts `setDoc(/admins/{uid}, { role: 'admin' })`.
12. **Cross-Tenant List/Update/Delete:** Non-admin attempts to list all records without `ownerId` scope, update `barco` on someone else's record, or `deleteDoc` any record.
