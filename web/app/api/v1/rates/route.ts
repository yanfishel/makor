import { ratesDeps } from "@/lib/read-deps";
import { handleApiRates } from "@/lib/rates-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request) => handleApiRates(request, ratesDeps());
