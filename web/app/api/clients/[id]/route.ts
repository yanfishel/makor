import { readDeps } from "@/lib/read-deps";
import { handleDeleteClient, handleGetClient, handlePatchClient } from "@/lib/clients-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const GET = async (request: Request, { params }: Ctx) => handleGetClient(request, (await params).id, readDeps());
export const PATCH = async (request: Request, { params }: Ctx) => handlePatchClient(request, (await params).id, readDeps());
export const DELETE = async (request: Request, { params }: Ctx) => handleDeleteClient(request, (await params).id, readDeps());
