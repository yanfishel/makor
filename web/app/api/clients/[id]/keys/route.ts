import { readDeps } from "@/lib/read-deps";
import { handleClientKeyCreate } from "@/lib/clients-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const POST = async (request: Request, { params }: Ctx) => handleClientKeyCreate(request, (await params).id, readDeps());
