### Fixed

- **Company directory** — a directory change that would take away the last owner of a workspace who can sign in is answered `409` with the reason, in SCIM's own error shape, instead of `500`; the other refusals of a user change, such as one that would make a guest a member, carry their own status too, #3186 (D-567)
