import type { ApiTransport } from "../transport";
export interface BackupImportResult {
  importedCopies: number;
  importedBinders: number;
  recoveryAvailable: boolean;
}

export function makeBackupsApi({
  baseUrl,
  request: requestHttp,
}: ApiTransport) {
  async function importServerBackup(
    token: string,
    document: unknown,
  ): Promise<BackupImportResult> {
    const response = await requestHttp(`${baseUrl}/backups`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(document),
    });
    const payload = await response.json();
    if (!response.ok)
      throw new Error(
        payload.message ?? payload.error ?? "Could not import backup",
      );
    return payload;
  }
  return { importServerBackup };
}
