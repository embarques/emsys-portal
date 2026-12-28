import { z } from "zod";

export const journalLifecycleReasonSchema = z.object({
  reason: z.string().trim().min(1, "accounting.journalLifecycle.reasonRequired").max(1000, "accounting.journalLifecycle.reasonTooLong"),
});
