import { z } from "zod";

import {
  COMPLAINANT_TYPES,
  COMPLAINT_ACTIVITY_TYPES,
  COMPLAINT_ENTITY_TYPES,
  COMPLAINT_STATUSES,
} from "@/lib/complaints/types";

const referenceSchema = z.object({
  entityType: z.string(),
  entityId: z.string(),
});

const documentSchema = z.object({
  id: z.string(),
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number(),
  uploadedBy: z.number(),
  uploadedAt: z.string(),
  originalName: z.string().optional(),
});

const activitySchema = z.object({
  id: z.string(),
  type: z.string(),
  note: z.string().optional(),
  createdBy: z.number(),
  createdAt: z.string(),
});

export const complaintSchema = z.object({
  id: z.string(),
  number: z.string().optional(),
  version: z.number(),
  subject: z.string(),
  description: z.string(),
  status: z.string(),
  complainantType: z.string(),
  complainantCustomerId: z.string().optional(),
  complainantCustomerName: z.string().optional(),
  complainantName: z.string().optional(),
  assignedTo: z
    .object({
      id: z.number(),
      name: z.string(),
    })
    .nullable()
    .optional(),
  openedBy: z.number(),
  openedAt: z.string(),
  closedBy: z.number().nullable().optional(),
  closedAt: z.string().nullable().optional(),
  resolution: z.string().optional(),
  references: z.array(referenceSchema).default([]),
  documents: z.array(documentSchema).default([]),
  activity: z.array(activitySchema).optional(),
  updatedAt: z.string(),
  historyBlocked: z.boolean().optional(),
});

export const complaintFormSchema = z
  .object({
    subject: z.string().trim().min(1, "complaints.form.validation.subjectRequired").max(200),
    description: z
      .string()
      .trim()
      .min(1, "complaints.form.validation.descriptionRequired")
      .max(5000),
    complainantType: z.enum(COMPLAINANT_TYPES),
    complainantMode: z.enum(["customer", "name"]),
    complainantCustomerId: z.string(),
    complainantName: z.string(),
    assignedToId: z.string(),
    references: z.array(
      z.object({
        entityType: z.enum(COMPLAINT_ENTITY_TYPES),
        entityId: z.string().trim().min(1, "complaints.form.validation.referenceIdRequired"),
      })
    ),
  })
  .superRefine((value, context) => {
    if (value.complainantMode === "customer" && !value.complainantCustomerId.trim()) {
      context.addIssue({
        code: "custom",
        path: ["complainantCustomerId"],
        message: "complaints.form.validation.complainantCustomerRequired",
      });
    }
    if (value.complainantMode === "name" && !value.complainantName.trim()) {
      context.addIssue({
        code: "custom",
        path: ["complainantName"],
        message: "complaints.form.validation.complainantNameRequired",
      });
    }
  });

export const complaintCloseSchema = z.object({
  resolution: z
    .string()
    .trim()
    .min(1, "complaints.form.validation.resolutionRequired")
    .max(5000),
});

export const complaintNoteSchema = z.object({
  note: z.string().trim().min(1, "complaints.form.validation.noteRequired").max(5000),
});

export const complaintDocumentLinkSchema = z.object({
  url: z.string(),
  expiresAt: z.string(),
  mimeType: z.string(),
});

export {
  COMPLAINT_STATUSES,
  COMPLAINANT_TYPES,
  COMPLAINT_ENTITY_TYPES,
  COMPLAINT_ACTIVITY_TYPES,
};
