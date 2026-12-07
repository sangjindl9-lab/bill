import UploadForm from "@/components/UploadForm";
import { getDb } from "@/lib/db";
import { createRepositories } from "@/lib/repositories";
import { cookies } from "next/headers";
import { OWNER_COOKIE, parseCookies } from "@/lib/security/session";

export const dynamic = "force-dynamic";

export default async function NewProjectPage() {
  const cookieStore = await cookies();
  const ownerKey = parseCookies(cookieStore.toString())[OWNER_COOKIE];
  const store = createRepositories(getDb());
  const brandKits = ownerKey
    ? store.brandKits.listByOwner(ownerKey).map((kit) => ({ id: kit.id, name: kit.name }))
    : [];

  return <UploadForm brandKits={brandKits} />;
}
