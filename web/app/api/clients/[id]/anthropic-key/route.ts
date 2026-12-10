import { readDeps } from "@/lib/read-deps";
import { handleClientAnthropicKeyDelete, handleClientAnthropicKeyPut } from "@/lib/clients-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = async (request: Request, { params }: Ctx) => handleClientAnthropicKeyPut(request, (await params).id, readDeps());
export const DELETE = async (request: Request, { params }: Ctx) => handleClientAnthropicKeyDelete(request, (await params).id, readDeps());
