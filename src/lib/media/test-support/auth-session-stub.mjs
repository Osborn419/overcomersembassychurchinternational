// The route tests replace only session resolution. Database rows, link checks,
// RBAC and the real media GET handler remain under test.
export async function getActor() {
  return globalThis.__oeciMediaRouteActor ?? null;
}
