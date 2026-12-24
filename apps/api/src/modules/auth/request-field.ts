/** One field of a body nobody has checked yet, as the library's hooks see it; `undefined` when it holds none. */
export const fieldOf = (body: unknown, field: string): unknown =>
  typeof body === 'object' && body !== null
    ? (body as Readonly<Record<string, unknown>>)[field]
    : undefined;
