import { ratesAdminDeps } from "@/lib/read-deps";
import { handleAdminRates } from "@/lib/rates-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request) => handleAdminRates(request, ratesAdminDeps());
