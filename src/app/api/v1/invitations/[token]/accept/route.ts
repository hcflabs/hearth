import { auth } from "@/server/auth";
import { jsonError } from "@/server/http/response";
import { acceptInvitation } from "@/server/services/invitations";
import { parseBody, readJson } from "@/server/validation/properties";
import { acceptInvitationSchema } from "@/server/validation/invitations";

interface RouteContext {
  params: Promise<{ token: string }>;
}

function readSetCookies(headers: Headers): string[] {
  const candidate = headers as Headers & { getSetCookie?: () => string[] };
  const list = candidate.getSetCookie?.();
  if (list && list.length > 0) return list;
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

/**
 * Accepts an invite and, when the password matches the (new or existing)
 * account, starts a session so the invitee lands inside the property. If the
 * email already belongs to an account and the password doesn't match it, the
 * membership is still accepted and the client sends the person to /login.
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const { token } = await context.params;
    const input = parseBody(acceptInvitationSchema, await readJson(request));
    const result = await acceptInvitation(token, input);

    let signedIn = false;
    let cookies: string[] = [];
    try {
      const signIn = await auth.api.signInEmail({
        body: { email: result.email, password: input.password },
        returnHeaders: true,
      });
      if (signIn?.response?.user) {
        signedIn = true;
        cookies = readSetCookies(signIn.headers);
      }
    } catch {
      signedIn = false;
    }

    const headers = new Headers({ "Content-Type": "application/json" });
    for (const cookie of cookies) {
      headers.append("set-cookie", cookie);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        propertySlug: result.propertySlug,
        signedIn,
      }),
      { status: 200, headers },
    );
  } catch (error) {
    return jsonError(error);
  }
}
