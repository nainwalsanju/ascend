import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { getAuth } from "./auth-server";

export type User = { id: string; email: string; name: string };

export const currentUser = cache(async (): Promise<User | null> => {
  await connection(); // who is signed in is only known when someone asks, never while building
  const { data } = await getAuth().getSession();
  const user = data?.user;
  return user ? { id: user.id, email: user.email, name: user.name } : null;
});

/** Every page and action that touches someone's data starts here. */
export async function requireUser(): Promise<User> {
  return (await currentUser()) ?? redirect("/auth/sign-in");
}
