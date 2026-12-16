import { makeBackupsApi } from "@tcg/client-runtime/api/backups";
import { sessionTransport as transport } from "./transport";

export { type BackupImportResult } from "@tcg/client-runtime/api/backups";
export const { importServerBackup } = makeBackupsApi(transport);
