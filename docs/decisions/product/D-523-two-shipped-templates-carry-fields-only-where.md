# D-523. Two shipped templates carry fields, only where their own shape asks for them — amends D-457

**Decided (2026-12-30).** A template can carry fields since D-457, and none of the shipped ones did: a team met fields only by
finding the menu that adds one (#2103). A field a template brings is a column in the List and a row in every item of every project
made from it, so each has to earn its place in projects its team never asked for it in. The rule is that a template carries a field
only where its own statuses or types ask a question that an item has no place to answer.

**What changed.**

| Template        | Field                              | Kind   | The question it answers                                                                                                  |
| --------------- | ---------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------ |
| Software team   | Environment / Ortam                | select | Its type Bug: where was it seen? Production / Canlı (red), Test / Test (amber), Development / Geliştirme (teal)          |
| Staged delivery | Waiting for / Kimden bekleniyor    | text   | Its status Waiting: for whom?                                                                                            |
| Staged delivery | Document link / Belge bağlantısı   | url    | Its type Document: where is it?                                                                                          |

- **Simple list and Blank carry none.** They promise a plain list and four statuses; a field would take that back.
- **Waiting for is words and not a person.** Whom a delivery waits for is most often outside the workspace: a customer, a supplier, an
  office. It is not called _Waiting on_, which the dashboard says of an item that another blocks.
- **They are the project's own from then on**, renamed, hidden or deleted as any other, and count towards its eight. A project made
  before keeps the fields it has: a template is copied, never followed.
- **A template's names are held to what a request's are.** `templateDefinitionProblems` refuses a field's or an option's name that is not
  of the `name` format (a control character, a bidirectional override), in each language, beside its length and its key.

**Rejected.**

- **Severity on Software team.** It doubles the priority every item has, and two answers to "how bad" disagree.
- **Component or area, release, a pull request's link.** Labels, milestones and GitHub's links on an item say them.
- **An approver, a budget on Staged delivery.** Its Approval stage has an assignee; a budget needs a currency, which is not everyone's.
- **Fields on every template, as an example of what fields are.** An example is a column to delete in each new project.
- **Hiding them until one is filled.** The List would hold a column that nobody was told of.

**Cost of reversing.** The fields are taken out of the constants; projects already made keep theirs.
