import type { EbookFieldErrors } from "@/backend/ebooks/validation";

export type EbookFormState = {
  status: "idle" | "error" | "success";
  message: string | null;
  fieldErrors: EbookFieldErrors;
};

export const initialEbookFormState: EbookFormState = {
  status: "idle",
  message: null,
  fieldErrors: {},
};
