import { z } from "zod";

const optionalDate = z.union([z.iso.date(), z.literal("")]);

export const managerInvoiceSearchSchema = z.object({
  numbers: z.string(),
  numberFrom: z.string().trim(),
  numberTo: z.string().trim(),
  container: z.string(),
  dailyRoute: z.string(),
  paidStatus: z.enum(["", "OPEN", "CLOSED"]),
  date: optionalDate,
  dateFrom: optionalDate,
  dateTo: optionalDate,
}).refine(
  ({ numberFrom, numberTo }) => !numberFrom || !numberTo || numberFrom.toLowerCase() <= numberTo.toLowerCase(),
  { path: ["numberTo"], message: "barcodes.manager.invalidInvoiceRange" },
).refine(
  ({ dateFrom, dateTo }) => !dateFrom || !dateTo || dateFrom <= dateTo,
  { path: ["dateTo"], message: "barcodes.manager.invalidDateRange" },
);

export const managerInvoiceSearchDefaults = {
  numbers: "",
  numberFrom: "",
  numberTo: "",
  container: "",
  dailyRoute: "",
  paidStatus: "",
  date: "",
  dateFrom: "",
  dateTo: "",
} as const;

export type ManagerInvoiceSearchValues = z.infer<typeof managerInvoiceSearchSchema>;
