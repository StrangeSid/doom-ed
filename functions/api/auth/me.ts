import { getSessionUser } from "../../lib/db.ts";
import { jsonResponse, type AppContext } from "../../lib/env.ts";

export const onRequestGet = async (context: AppContext): Promise<Response> => {
  const { env, request } = context;
  const user = await getSessionUser(request, env);

  return jsonResponse({
    user,
    providers: {
      google: Boolean(
        env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()
      ),
      otp: Boolean(
        env.RESEND_API_KEY?.trim() || env.ALLOW_DEV_OTP === "1"
      ),
    },
  });
};
