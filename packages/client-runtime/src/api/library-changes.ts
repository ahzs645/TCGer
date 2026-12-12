import { libraryChangesSchema } from "@tcg/api-types";
import type { ApiTransport } from "../transport";

export function makeLibraryChangesApi({ baseUrl, request }: ApiTransport) {
  return {
    async getLibraryChanges(token: string, since?: string) {
      const query =
        since === undefined ? "" : "?since=" + encodeURIComponent(since);
      const response = await request(
        baseUrl + "/users/me/library-changes" + query,
        {
          headers: { Authorization: "Bearer " + token },
          cache: "no-store",
        },
      );
      if (!response.ok) throw new Error("Library updates unavailable");
      return libraryChangesSchema.parse(await response.json());
    },
  };
}
