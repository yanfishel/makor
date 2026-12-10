import { readDeps } from "@/lib/read-deps";
import { handleOwnerDocuments } from "@/lib/reports-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = async (request: Request) => handleOwnerDocuments(request, readDeps());
