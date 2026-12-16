import { makeBinderPagesApi } from "@tcg/client-runtime/api/binder-pages";
import { sessionTransport as transport } from "./transport";

export const { saveBinderPage, getBinderPages } = makeBinderPagesApi(transport);
