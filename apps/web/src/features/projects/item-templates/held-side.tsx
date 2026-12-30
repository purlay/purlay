/** One side of a replacement, for a template (D-516) and for the copy a repeat keeps (D-521): its item's title, and under it what is held. */
export const HeldSide = ({
  heading,
  title,
  holds,
}: {
  readonly heading: string;
  readonly title: string;
  readonly holds: readonly string[];
}): React.JSX.Element => (
  <section className="flex flex-col gap-1 border-t-hairline border-table-divider py-4">
    <h3 className="m-0 text-control font-normal text-ink-tertiary">{heading}</h3>
    <p className="m-0 text-row font-medium text-ink wrap-anywhere">{title}</p>
    <ul role="list" className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
      {holds.map((words) => (
        <li key={words} className="text-control text-ink-secondary wrap-anywhere">
          {words}
        </li>
      ))}
    </ul>
  </section>
);
