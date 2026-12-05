# Architecture decision records

One file per decision that is hard to reverse, surprising without context,
and the result of a real trade-off. A decision missing any of the three gets
no ADR: the code already says what we do.

Files are numbered in order: `0001-<slug>.md`, `0002-<slug>.md`. An ADR is a
title and a few sentences on the context, the decision and why; add
_Considered options_ or _Consequences_ only when they say something the
reader would not guess.

When a decision changes, write a new ADR that names the old approach under
_Considered options_, and delete the old one. Git keeps it.

The `domain-modeling` skill has the full format.
