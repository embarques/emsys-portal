# Complaints Spec

Dec 3, 2026 · @Elkin Garcia

## Overview

A complaint records who is complaining, what happened and how it was resolved, and can link to any number of records. This first version is deliberately small.

## Data model

| Complaint field | Required | Notes |
| --- | --- | --- |
| `id` | Yes |  |
| `subject`, `description` | Yes |  |
| `status` | Yes | `open` or `closed` |
| `complainantType` | Yes | `sender`, `receiver` or `other` |
| `complainantCustomerId` | One of these two | An existing customer |
| `complainantName` | One of these two | Anyone who is not a customer record |
| `assignedTo` | No | Employee |
| `openedBy`, `openedAt` | Yes | Set by the server |
| `closedBy`, `closedAt` | On closing | Set by the server |
| `resolution` | On closing | Text |

| Related record | Fields |
| --- | --- |
| `ComplaintReference` | `complaintId`, `entityType`, `entityId` |
| `ComplaintDocument` | `complaintId`, `file`, `uploadedBy`, `uploadedAt` |
| `ComplaintActivity` | `complaintId`, `type`, `note`, `createdBy`, `createdAt` |

`entityType` is `invoice`, `appointment`, `dailyRoute`, `employee` or `customer`.

## Rules

- **Create:** subject, description and complainant are required. References are optional, so general complaints still fit.
- **References:** the server checks that each linked record exists. The same record cannot be linked twice.
- **Close:** a resolution is required. The server sets `closedBy` and `closedAt`.
- **Reopen:** clears `closedBy`, `closedAt` and `resolution`. The earlier values stay in the activity history.
- **Activity:** opening, closing, reopening and reassigning are logged automatically. Staff can add notes. Entries are never edited or deleted.
- **Employee complaints:** an employee named in a complaint cannot view its history or close it.
- **Related changes:** edits to invoices, customers or appointments still follow `canEditDirectly` and change request rules.

**To decide:** which employees can view, create, assign, close and reopen complaints.

## Screens

- **List:** newest opened first, filtered by status, assignee and linked record type.
- **Detail:** description, complainant, linked records, documents, activity, and a close or reopen button.
- **Linked records:** each shows its complaints and a "New complaint" button that pre-fills the link.

## Acceptance criteria

- [ ] A complaint can be created with no references or with several
- [ ] A complaint cannot be created without a complainant
- [ ] A link to a missing record is refused
- [ ] A complaint cannot be closed without a resolution
- [ ] Reopening keeps the earlier resolution in the activity history
- [ ] A named employee cannot view the history or close the complaint, even through the API
- [ ] A complaint appears on every record it references

## Left for later

Categories, priority, due dates, resolution types, notifications and refund links.
