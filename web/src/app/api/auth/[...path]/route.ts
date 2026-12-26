import { getAuth } from "@/lib/auth-server";

type Handler = ReturnType<ReturnType<typeof getAuth>["handler"]>;
const run = (method: keyof Handler) => ((req, ctx) => getAuth().handler()[method](req, ctx)) as Handler[typeof method];

export const GET = run("GET");
export const POST = run("POST");
export const PUT = run("PUT");
export const PATCH = run("PATCH");
export const DELETE = run("DELETE");
