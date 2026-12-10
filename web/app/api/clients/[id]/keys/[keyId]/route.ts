import { readDeps } from "@/lib/read-deps";
import { handleClientKeyRevoke } from "@/lib/clients-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; keyId: string }> };

export const DELETE = async (request: Request, { params }: Ctx) => {
  const { id, keyId } = await params;
  return handleClientKeyRevoke(request, id, keyId, readDeps());
};
