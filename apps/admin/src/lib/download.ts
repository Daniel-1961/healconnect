// Save a file from the API (CSV exports): the shared client renews the sign-in and turns errors into
// ApiError, so a failed export says why instead of saving an error page as a file (ADM-14).
import { api } from "./api";

export async function downloadFile(path: string, fileName: string, query?: Record<string, string>) {
  const blob = await api.download(path, query);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
