import { withCase } from "@/lib/case/route";
import { residenceActionSchema } from "@/lib/residence/actions";

export const dynamic = "force-dynamic";

/** Save one residence action and return the resulting case snapshot. */
export const POST = (req: Request) =>
  withCase(req, async (c, { body }) => c.applyResidenceAction(residenceActionSchema.parse(await body())));
