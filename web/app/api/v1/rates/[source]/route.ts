import { ratesDeps } from "@/lib/read-deps";
import { handleApiRatesSource } from "@/lib/rates-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ source: string }> };

export const GET = async (request: Request, { params }: Ctx) => handleApiRatesSource(request, (await params).source, ratesDeps());
