# Context files

One file per project on the [task board](../../AGENTS.md). Read it before the code; update it in the pull request that changes what it describes.

Write for someone who has never seen this part of the app. Describe how things are now, not how they got there: the task's replies and git already hold the history. Keep it under about 80 lines and link to deeper documents instead of repeating them.

Each file has these sections:

- **What it is:** what it does and for whom, in a few sentences.
- **How it works:** the path through the system, and the decisions behind it with their reasons.
- **Where it lives:** the files and tables that matter.
- **Watch out for:** traps, and things that look wrong but are deliberate.
- **How to check it:** the tests or steps that prove it still works.

When something changes, edit the sentence that is now wrong. Don't add "Update:" notes at the bottom.
