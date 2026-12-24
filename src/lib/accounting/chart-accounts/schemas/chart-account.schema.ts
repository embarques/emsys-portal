import { z } from "zod";

type TranslateFn = (key: string, params?: Record<string, string | number>) => string;

export function createChartAccountSchema(
  t: TranslateFn,
  { codeRange, requireCode }: { codeRange?: string; requireCode?: boolean } = {},
) {
  return z.object({
    code: z.string().trim().regex(/^$|^\d{4}$/, t("accounting.chartOfAccounts.form.validation.codeFormat")).optional(),
    displayName: z
      .string()
      .trim()
      .min(1, t("accounting.chartOfAccounts.form.validation.displayNameRequired"))
      .max(120),
    type: z.enum(["ASSET", "EXPENSE", "REVENUE", "BANK", "LOAN", "LIABILITY", "EQUITY", "CONTRA-REVENUE"]),
    description: z.string().trim().max(500),
    branchId: z.number().optional(),
    branchCode: z.string().optional(),
    parentAccountId: z.number().optional(),
    parentAccountName: z.string().optional(),
  }).superRefine((values, context) => {
    if (values.type === "LOAN" && !values.branchId) {
      context.addIssue({
        code: "custom",
        path: ["branchId"],
        message: t("accounting.chartOfAccounts.form.validation.branchRequired"),
      });
    }
    if (!values.code && requireCode) {
      context.addIssue({
        code: "custom",
        path: ["code"],
        message: t("accounting.chartOfAccounts.form.validation.codeRequired"),
      });
    }
    if (values.code && codeRange) {
      const [min, max] = codeRange.split("-").map(Number);
      const code = Number(values.code);
      if (code < min || code > max) {
        context.addIssue({
          code: "custom",
          path: ["code"],
          message: t("accounting.chartOfAccounts.form.validation.codeRange", { range: codeRange }),
        });
      }
    }
  });
}

export type ChartAccountSchemaValues = z.infer<ReturnType<typeof createChartAccountSchema>>;
