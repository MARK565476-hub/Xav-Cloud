import { z } from "zod";
import { dispatcherSettingsSchema, systemSettingsSchema } from "@/lib/validation";

export const settingsPatchSchema = z
  .object({
    dispatcher: dispatcherSettingsSchema.optional(),
    system: systemSettingsSchema.optional(),
  })
  .refine((value) => value.dispatcher || value.system, {
    message: "Provide dispatcher or system settings",
  });
