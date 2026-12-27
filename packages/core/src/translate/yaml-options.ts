/**
 * For every YAML file a translator reads. By default the library prints a
 * warning, such as one for an unknown tag, with the line it is about: a line of
 * the user's file, which may hold a password. Errors are still thrown.
 */
export const YAML_OPTIONS = { logLevel: "error" } as const;
