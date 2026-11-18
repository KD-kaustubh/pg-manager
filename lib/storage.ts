/**
 * True when a stored file path sits inside this PG's folder. Checked again just before
 * signing a link with the admin key, so a bad path in the database can never reach
 * another PG's files.
 */
export function isPgPath(path: string, pgId: string) {
  return path.startsWith(`${pgId}/`) && !/\.\.|\/\/|\\/.test(path);
}
