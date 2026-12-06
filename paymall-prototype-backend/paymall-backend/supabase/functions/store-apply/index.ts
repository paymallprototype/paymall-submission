// A logged-in person asks to open a store on PayMall. A master admin approves or rejects it.
//   POST /store-apply   { store_name, address?, phone?, message? }
//   GET  /store-apply   my applications
import { serveFunction, HttpError, readBody, reqString, optString, json } from "../_shared/http.ts";
import { getCaller, findBusiness } from "../_shared/auth.ts";

serveFunction("store-apply", async (req, route) => {
  if (route.segs.length) throw new HttpError("Not found", 404);
  const c = await getCaller(req);

  if (route.method === "GET") {
    const { data, error } = await c.db.from("store_applications").select("application_id,store_name,address,phone,message,status,review_note,reviewed_at,created_at").order("created_at", { ascending: false });
    if (error) throw new HttpError(error.message, 500);
    return { applications: data ?? [] };
  }

  if (route.method === "POST") {
    if (!c.user.email) throw new HttpError("Your login has no email address, so we cannot contact you.");
    if (await findBusiness(c)) throw new HttpError("You already belong to a store.", 409);
    const b = await readBody(req);
    const { data, error } = await c.admin.from("store_applications").insert({
      applicant_auth_id: c.user.id, applicant_email: c.user.email.toLowerCase(), store_name: reqString(b, "store_name", 120),
      address: optString(b, "address", 300) ?? null, phone: optString(b, "phone", 30) ?? null, message: optString(b, "message", 500) ?? null,
    }).select("application_id,store_name,status,created_at").single();
    if (error) {
      if (error.code === "23505") throw new HttpError("You already have an application waiting for review.", 409);
      throw new HttpError(error.message, 400);
    }
    return json({ application: data }, 201);
  }
  throw new HttpError("Not found", 404);
});
