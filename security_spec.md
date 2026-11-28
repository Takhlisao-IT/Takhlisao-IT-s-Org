# Takhli SAO Firestore Security Specification

## 1. Data Invariants
1. **PII Isolation (Staff & Citizen)**:
   - Personal phone numbers and emails in `/staff/{uid}` are readable only by the owning UID or an administrator (`isAdmin()`). Non-PII organizational data resides in `/staff_public/{uid}`.
   - Full citizen reporter phone numbers and exact location details in `/complaints/{complaintId}` are readable only by verified municipal staff (`isStaff()`). Citizens track status without login via `/complaint_tracking/{complaintId}`, which excludes full phone numbers.
2. **Self-Assigned Privilege Prevention**:
   - Creating a `/staff/{uid}` or `/staff_public/{uid}` document as a non-admin strictly requires `role == 'officer'`, `uid == request.auth.uid`, and `gmail == request.auth.token.email`. Non-admins cannot update `role` or `leaveQuotaAnnual`.
3. **Public Complaint Intake Integrity**:
   - Unauthenticated citizen complaint creation on `/complaints/{complaintId}` and `/complaint_tracking/{complaintId}` must start with `status == 'received'`, enforce `createdAt == request.time`, `updatedAt == request.time`, and reject shadow fields via `keys().hasOnly(...)`.
4. **Tax Payment State Machine**:
   - Public payment updates on `/taxes/{taxId}` can only transition `status` from `'pending'` to `'paid'` with `affectedKeys().hasOnly(['status', 'paidAt', 'receiptNo', 'paymentChannel', 'updatedAt'])`. Terminal `'paid'` records are locked except to admins.
5. **Document & Leave Terminal Locking**:
   - Once `/documents/{docId}` reaches `'approved'` or `'rejected'`, or `/leaves/{leaveId}` reaches `'approved'` or `'rejected'`, non-admin updates are blocked.
6. **Immutable Audit Ledger**:
   - `/asset_transactions/{txId}` records are append-only (`update` and `delete` denied).

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Admin Escalation**: `POST /staff/{uid}` with `{ "uid": "<uid>", "role": "executive", ... }` by non-admin user.
2. **PII Scrape on Staff**: `GET /staff/{otherUid}` by another staff officer who is not admin.
3. **PII List on Complaints**: `LIST /complaints` by an unauthenticated citizen.
4. **Shadow Field Injection**: `CREATE /complaint_tracking/{id}` with extra field `{ "isVerified": true }`.
5. **Email Spoofing**: Write attempt where `request.auth.token.email == "takhlisao@gmail.com"` and `email_verified == false`.
6. **ID Poisoning**: `CREATE /taxes/invalid$$id!!with..spaces` violating `^[a-zA-Z0-9_\-]+$`.
7. **Timestamp Forgery**: `CREATE /tasks/{id}` with client-backdated `createdAt`.
8. **Tax Amount Tampering on Payment**: `UPDATE /taxes/{id}` changing `amount` from `1450` to `1` alongside `status: "paid"`.
9. **Terminal State Re-opening**: `UPDATE /taxes/{paidId}` trying to revert `status` from `'paid'` back to `'pending'`.
10. **Immutable Audit Tampering**: `DELETE /asset_transactions/{txId}` by an officer.
11. **Oversized Payload (DoW)**: `CREATE /complaints/{id}` with 5,000-character `title` exceeding `maxLength: 200`.
12. **Meeting Hijack**: `UPDATE /meetings/{id}` by a non-organizer non-admin trying to change `organizerUid`.
