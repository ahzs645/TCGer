import { z } from "zod";

// An opaque invalidation hint. Never use a cursor as proof of identity or as
// an ordered revision of the underlying collection.
export const libraryCursorSchema = z.string().uuid();
export const libraryChangesSchema = z.object({ cursor: libraryCursorSchema });
export type LibraryChanges = z.infer<typeof libraryChangesSchema>;
