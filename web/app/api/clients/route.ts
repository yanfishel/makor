import { readDeps } from "@/lib/read-deps";
import { handleCreateClient, handleListClients } from "@/lib/clients-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = async (request: Request) => handleListClients(request, readDeps());
export const POST = async (request: Request) => handleCreateClient(request, readDeps());
