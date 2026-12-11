import { ratesAdminDeps } from "@/lib/read-deps";
import { handleAdminRatesRefresh } from "@/lib/rates-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (request: Request) => handleAdminRatesRefresh(request, ratesAdminDeps());
