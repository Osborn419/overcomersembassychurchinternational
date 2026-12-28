// Standalone route rendering has no Next request context. Promotion placement
// reads still run through their real store and eligibility rules.
export async function connection() {}
