const field = (name: string, options: readonly string[]): object => ({
  id: name,
  name,
  options: options.map((option) => ({ id: `${name} ${option}`, name: option })),
});

/** What GitHub says of an issue and the organization's fields; an id is the name, so a test can read it. */
export const fieldsAnswer = (): string =>
  JSON.stringify({
    data: {
      repository: {
        issue: { id: 'I_12' },
        // The empty one is a date: GitHub names nothing of a field that is no single choice.
        issueFields: {
          nodes: [
            field('Priority', ['Urgent', 'High', 'Medium', 'Low']),
            {},
            field('Effort', ['Low', 'Medium', 'High']),
          ],
        },
      },
    },
  });
