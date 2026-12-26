import { getAppContext } from "@/lib/server/context";
import { handle } from "@/lib/server/routes";

/** Every request to /api goes to the table in src/lib/server/routes.ts. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const serve = (request: Request) => handle(getAppContext(), request);

export { serve as DELETE, serve as GET, serve as POST };
