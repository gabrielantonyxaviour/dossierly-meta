import { CaseClientError } from "@/lib/case/client";
import { withCase } from "@/lib/case/route";
import { letterRequest, sourceLetter } from "@/lib/case/source-letter";
import { caseAdviserPack } from "@/lib/legal/tax/case-pack";

export const dynamic = "force-dynamic";

export const GET = (req: Request) =>
  withCase(req, async (c, { userId }) => {
    const params = new URL(req.url).searchParams;
    params.delete("person");
    const { documentId } = letterRequest.parse(Object.fromEntries(params));
    const snap = await c.snapshot();
    const doc = sourceLetter(snap, documentId);
    if (doc.extractedFields.authorityFamily !== "tax") {
      throw new CaseClientError(400, "The adviser pack requires a tax letter.", "not_tax_letter");
    }
    return caseAdviserPack(snap, doc, userId);
  });
