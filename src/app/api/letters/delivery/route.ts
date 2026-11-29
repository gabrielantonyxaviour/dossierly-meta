import { withCase } from "@/lib/case/route";
import { letterDeliverySchema } from "@/lib/case/source-letter";
import { ApiError } from "@/lib/server/http";

export const POST = (req: Request) =>
  withCase(req, async (c, { body }) => {
    const parsed = letterDeliverySchema.safeParse(await body().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "Provide a letter ID and valid delivery details.", "invalid_delivery");
    return c.recordLetterDelivery(parsed.data);
  });
