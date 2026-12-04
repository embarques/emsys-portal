# Change Requests Spec

Dec 3, 2026 · @Elkin Garcia

## Overview

Employees with canEditDirectly save changes immediately. Everyone else's edits become change requests; an authorized employee decides, and approval applies it automatically. It covers transactions (journals), invoices, customers and appointments.

## Permissions

| Action | Who can do it |
| --- | --- |
| Create a request | Any employee without canEditDirectly |
| Approve or reject | Employee with `canApproveChange`, except the request's creator |
| Cancel a pending request | The creator |
| View all requests | Request creators (their own) and employees with `canApproveChange` |

`canEditDirectly` lets an employee apply their own edits without review. It is separate from `canApproveChange`; holding one does not grant the other.

The server enforces every permission. Hiding buttons is not enough. Blocking self-approval and the view and create rules are proposed defaults to confirm.

## Editing flow

Users edit records in the normal form, and the server decides whether to apply or queue the change.

| Step | With `canEditDirectly` | Without it |
| --- | --- | --- |
| Before editing | Normal form | Note: "Your changes will be sent for approval" |
| Button | Save | Submit for approval |
| On submit | Changes apply | User reviews previous → new values and gives a reason |
| Afterwards | Record shows new values | Record keeps old values and shows a red "Pending change" link |

Only changed fields go into a request. Posted journals use a "Request correction" action; even with `canEditDirectly`, they are corrected by reversing entries, never overwritten. Voids and reversals have their own forms.

## Statuses

A request starts as `pending` and ends as exactly one of `approved`, `rejected` or `cancelled`. Final statuses never change.

## Data model

One request targets one record and can change several fields.

| ChangeRequest field | Type | Notes |
| --- | --- | --- |
| `id` | ID |  |
| `originType` | enum | `transaction`, `invoice`, `customer`, `appointment` |
| `originId` | ID | The record being changed |
| `status` | enum | `pending`, `approved`, `rejected`, `cancelled` |
| `reason` | text | Required |
| `createdBy`, `createdAt` | employee ID, timestamp | Shown as "Supervisor" |
| `approvedBy`, `approvedAt` | employee ID, timestamp | Set only on approval |
| `rejectedBy`, `rejectedAt` | employee ID, timestamp | Set only on rejection |
| `rejectionReason` | text | Required on rejection |
| `cancelledAt` | timestamp | Set only on cancellation |

| ChangeRequestItem field | Type | Notes |
| --- | --- | --- |
| `id` | ID |  |
| `changeRequestId` | ID | Parent request |
| `field` | text | Must be on the origin's editable list |
| `previousValue` | typed JSON | Read by the server at creation, never sent by the client |
| `newValue` | typed JSON | Must differ from `previousValue` and pass the field's validation |

Index requests on `createdAt`, on `status`, and on `originType` with `originId`.

## Workflow rules

Approval and the record update succeed together or not at all.

**Create**

1. Check the user's permission and that each field is editable.
2. Reject the request if a pending one already covers the same record and field.
3. Save current values as `previousValue`, set `pending`, and notify approvers.

**Approve**, inside one database transaction:

1. Lock the request and the record. Confirm the request is still `pending`.
2. Check `canApproveChange` and that the approver is not the creator.
3. Compare current values with `previousValue`. On any mismatch, change nothing and return a conflict. The request stays `pending` to be rejected or cancelled.
4. Validate again, apply every change, set `approved`, `approvedBy` and `approvedAt`.
5. After commit, notify the creator.

**Reject:** require a reason, set `rejectedBy` and `rejectedAt`, leave the record untouched, and notify the creator.

**Cancel:** only the creator, only while `pending`.

Resolved requests are never edited or deleted. A correction is a new request.

## Rules by origin

Each origin needs its own list of editable fields; IDs, audit fields and calculated totals are never editable.

| Origin | On approval |
| --- | --- |
| Transaction (journal) | Never overwrite a posted entry. Create a reversing entry and a corrected entry, both linked to the request. Debits must equal credits. Respect closed periods. |
| Invoice | Recalculate totals and tax. Block changes that conflict with payments already received; handle those with a credit note. |
| Customer | Validate email and phone, and check for duplicates. |
| Appointment | Re-check availability. Block changes to completed or past appointments. |

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /change-requests` | Paginated list, `createdAt` descending; filters: status, origin, employee, date range |
| `GET /change-requests/pending-count` | Number for the navigation badge |
| `GET /change-requests/{id}` | Detail with all field changes |
| `POST /change-requests` | Create |
| `POST /change-requests/{id}/approve` | Approve and apply |
| `POST /change-requests/{id}/reject` | Reject with a reason |
| `POST /change-requests/{id}/cancel` | Cancel |

Return 403 for missing permission, 409 for stale values, duplicates or already resolved requests, and 422 for invalid input.

Record save endpoints use the same permission check. They return whether the edit was applied or queued as a `ChangeRequest`.

## Change requests page

The `/change-requests` route lists all request activity, newest created first.

- **Columns:** created date, origin with link, supervisor, field changes (previous → new), reason, status, approved or rejected by and at.
- **Badges:** pending is red, approved green, rejected gray, cancelled outlined. Each has a text label.
- **Pending count:** a red badge in the navigation, hidden at zero.
- **Actions:** Approve and Reject appear only to eligible approvers; Cancel only to the creator.
- **Original record:** shows a red pending marker linking to the request.
- **States:** include loading, empty and error views. A conflict shows the current value beside the requested one.

## Acceptance criteria

- [ ] A pending request leaves the original record unchanged
- [ ] Approval applies all fields or none
- [ ] Users without `canApproveChange` cannot approve or reject, even through the API
- [ ] Creators cannot approve or reject their own requests
- [ ] Stale values block approval
- [ ] Two simultaneous approvals apply the change only once
- [ ] Approved journal changes create reversing and corrected entries
- [ ] The list is newest first and every pending request has a red badge

* [ ] Users with `canEditDirectly` save without creating a request
* [ ] Users without `canEditDirectly` cannot change a record directly, even through the API
* [ ] The screen clearly states whether a change was saved or sent for approval
