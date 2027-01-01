import { redirect } from "next/navigation";

/** Legacy global view URL; the unified lists live at `/`, `/inventory`, `/projects`. */
export default function GlobalPage() {
  redirect("/");
}
