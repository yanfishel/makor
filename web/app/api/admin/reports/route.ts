import { readDeps } from "@/lib/read-deps";
import { handleAdminOverview } from "@/lib/reports-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = async (request: Request) => handleAdminOverview(request, readDeps());
