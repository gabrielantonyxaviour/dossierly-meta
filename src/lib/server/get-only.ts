import { jsonError } from "./http";

/*
 * Re-export from a GET-only route so other methods answer with the API error shape instead of Next's empty 405:
 *   export { POST, PUT, PATCH, DELETE } from "@/lib/server/get-only";
 */
export const methodsAllowed = (allow: string) => () =>
  jsonError(405, "This method is not available here", "method_not_allowed", { Allow: allow });

const notAllowed = methodsAllowed("GET, HEAD");

export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
