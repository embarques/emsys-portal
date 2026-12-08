import { z } from "zod";

export const invoiceCommentSchema = z.object({
  description: z
    .string()
    .trim()
    .min(1, "invoices.view.comments.validationRequired")
    .refine(
      (description) => Array.from(description).length <= 2000,
      "invoices.view.comments.validationTooLong",
    ),
});
