/**
 * Pages that keep their own data on the device and never need the server to
 * draw them again. Refreshing one without a connection would reload it and
 * lose what is on screen. Kept apart from the catalog, which every page of the
 * app would otherwise load. The same list is OFFLINE_PATHS there.
 */
export const LOCAL_PATHS: readonly string[] = ["/tools/calculator", "/tools/clock", "/tools/settings", "/notebook", "/notebook/personal"];
