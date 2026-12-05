// Commits a run makes name the human who triggered it as co-author, with the
// noreply address the git host derives from their account.

import type { LabelAddedEvent } from "./task.js";

export const coAuthorTrailer = ({
  login,
  id,
}: LabelAddedEvent["sender"]): string =>
  `Co-authored-by: ${login} <${id}+${login}@users.noreply.github.com>`;
