import { readDeps } from "@/lib/read-deps";
import { handleAdminOwnerReport } from "@/lib/reports-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ ownerId: string }> };
export const GET = async (request: Request, ctx: Ctx) => handleAdminOwnerReport(request, (await ctx.params).ownerId, readDeps());
