// Translated text for any failed request (review CON-05, ADM-12): never the API's English sentence.
import { errorKey } from "@healconnect/shared";
import i18n from "../i18n";

export const errMsg = (e: unknown): string => i18n.t(errorKey(e));
