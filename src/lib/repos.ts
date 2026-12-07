import { getDb } from "@/lib/db";
import { createRepositories, type Repositories } from "@/lib/repositories";

export function repos(): Repositories {
  return createRepositories(getDb());
}
