import { ratesAdminDeps } from "@/lib/read-deps";
import { handleAdminRateSettings } from "@/lib/rates-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ source: string }> };

export const PATCH = async (request: Request, { params }: Ctx) => handleAdminRateSettings(request, (await params).source, ratesAdminDeps());
