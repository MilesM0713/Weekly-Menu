import { useLiveQuery } from "dexie-react-hooks";
import { readPantry } from "../pantry/ledger";
import { db } from "../db";
export function useData() {
  return useLiveQuery(
    () =>
      db.transaction("r", db.tables, async () => ({
        ...(await readPantry()),
        recipes: await db.recipes.toArray(),
        plans: await db.mealPlans.toArray(),
        records: await db.cookingRecords.toArray(),
        categories: await db.categories.toArray(),
        settings: await db.settings.toArray(),
      })),
    [],
  );
}
export type Data = NonNullable<ReturnType<typeof useData>>;
