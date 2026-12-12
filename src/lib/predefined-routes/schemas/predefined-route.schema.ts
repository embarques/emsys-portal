import { z } from "zod";

import { isRouteZipRange } from "@/lib/orders/predefined-route-filter";
import { normalizeRouteCities } from "@/lib/predefined-routes/utils/route-cities";

/** One manually entered city, ZIP code, or ZIP range. Commas would split it when stored as `content`. */
const routeCityEntrySchema = z.object({
  value: z
    .string()
    .refine((value) => !value.includes(","), "predefinedRoutes.form.errors.cityComma")
    .refine((value) => {
      const trimmed = value.trim();
      if (!trimmed || !/^\d{5}-\d{5}$/.test(trimmed)) return true;
      return isRouteZipRange(trimmed);
    }, "predefinedRoutes.form.errors.zipRangeInvalid"),
});

export const predefinedRouteFormSchema = z.object({
  name: z.string().trim().min(1, "predefinedRoutes.form.errors.nameRequired").max(200),
  cities: z
    .array(routeCityEntrySchema)
    .max(1000)
    .refine(
      (entries) => normalizeRouteCities(entries.map((entry) => entry.value)).length > 0,
      "predefinedRoutes.form.errors.citiesRequired",
    ),
});

/** Create/update body; `id` is assigned by the API (or preserved during migration). */
export const predefinedRoutePayloadSchema = z.object({
  name: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(65536),
});

export const predefinedRouteSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  content: z.string().nullish().transform((value) => value ?? ""),
});
