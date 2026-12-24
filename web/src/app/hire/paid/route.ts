import { redirect } from "next/navigation";

/** Razorpay sends people back here. The hiring page checks the payment itself, so nothing in the address is trusted. */
export function GET() {
  redirect("/hire?view=company");
}
