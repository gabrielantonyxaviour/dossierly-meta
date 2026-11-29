import { redirect } from "next/navigation";

/** The earlier on-device privacy screen described a storage model Dossierly no longer uses. Privacy lives in Settings. */
export default function Page() {
  redirect("/app/settings");
}
